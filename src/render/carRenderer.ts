import * as THREE from 'three/webgpu';
import { RigMeshBuilder } from '../avatars/primitives';
import { DEG2RAD } from '../core/math';
import { RaceSimulation } from '../core/simulation';
import { OncomingCar } from '../types';

function buildCarBodyGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  b.setColor(1, 1, 1);
  // 하단 차체
  b.push(); b.translate(0, 0.92, 0); b.addBox(2.35, 0.92, 4.75); b.pop();
  // 상단 캐빈 (약간 어두운 톤을 정점색으로 곱함)
  b.setColor(0.85, 0.85, 0.85);
  b.push(); b.translate(0, 1.66, -0.25); b.addBox(2.05, 0.78, 2.45); b.pop();
  return b.build();
}

function buildCarTrimGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  // 앞/뒤 & 측면 유리
  b.setColor(0.62, 0.84, 0.96);
  b.push(); b.translate(0, 1.66, -0.25); b.addBox(1.90, 0.62, 2.50); b.addBox(2.10, 0.58, 2.10); b.pop();
  // 앞 범퍼
  b.setColor(0.18, 0.18, 0.22);
  b.push(); b.translate(0, 0.62, 2.40); b.addBox(2.38, 0.34, 0.22); b.pop();
  // 헤드라이트
  b.setColor(1.0, 0.97, 0.72);
  for (const sx of [-0.82, 0.82]) {
    b.push(); b.translate(sx, 0.98, 2.42); b.addBox(0.45, 0.26, 0.10); b.pop();
  }
  // 테일라이트
  b.setColor(1.0, 0.15, 0.15);
  for (const sx of [-0.82, 0.82]) {
    b.push(); b.translate(sx, 0.98, -2.42); b.addBox(0.48, 0.24, 0.10); b.pop();
  }
  return b.build();
}

function buildCarConesAndShadowGeometry(): { coneGeom: THREE.BufferGeometry; shadowGeom: THREE.BufferGeometry } {
  const coneGeom = new THREE.BufferGeometry();
  const verts: number[] = [];
  for (const sx of [-0.82, 0.82]) {
    verts.push(
      sx, 0.98, 2.48,
      sx - 0.85, 0.18, 8.5,
      sx + 0.85, 0.18, 8.5,
    );
  }
  coneGeom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));

  const shadowGeom = new THREE.PlaneGeometry(2.8, 5.0);
  shadowGeom.rotateX(-Math.PI / 2);
  shadowGeom.translate(0, 0.05, 0);
  return { coneGeom, shadowGeom };
}

/**
 * 초고속 InstancedMesh 기반 역주행 자동차 렌더러
 * - 자동차가 몇 대 등장하든 고정 Draw Call (차체 + 트림 + 바퀴 + 경광등 + 그림자/콘)
 * - 모든 GPU 버퍼/instanceColor를 생성자에서 사전 할당 -> 경주 중 파이프라인/버퍼 생성 0건!
 */
export class CarRenderer {
  readonly group = new THREE.Group();
  private readonly maxCars: number;

  private readonly bodyInst: THREE.InstancedMesh;
  private readonly trimInst: THREE.InstancedMesh;
  private readonly wheelInst: THREE.InstancedMesh;
  private readonly sirenInst: THREE.InstancedMesh;
  private readonly shadowInst: THREE.InstancedMesh;
  private readonly coneInst: THREE.InstancedMesh;

  private readonly geoms: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  private readonly tmpP = new Float32Array(3);
  private readonly tmpT = new Float32Array(3);
  private readonly tmpR = new Float32Array(3);
  private readonly tmpU = new Float32Array(3);
  private readonly tmpM = new THREE.Matrix4();
  private readonly subM = new THREE.Matrix4();
  private readonly rotM = new THREE.Matrix4();
  private readonly vX = new THREE.Vector3();
  private readonly vY = new THREE.Vector3();
  private readonly vZ = new THREE.Vector3();
  private readonly tmpCol = new THREE.Color();

  constructor(maxCars = 16) {
    this.maxCars = maxCars;

    const bodyGeom = buildCarBodyGeometry();
    const trimGeom = buildCarTrimGeometry();
    const wheelGeom = new THREE.CylinderGeometry(0.52, 0.52, 0.44, 10);
    wheelGeom.rotateZ(Math.PI / 2);
    const sirenGeom = new THREE.BoxGeometry(0.45, 0.24, 0.32);
    const { coneGeom, shadowGeom } = buildCarConesAndShadowGeometry();

    this.geoms.push(bodyGeom, trimGeom, wheelGeom, sirenGeom, coneGeom, shadowGeom);

    const bodyMat = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
    const trimMat = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
    const wheelMat = new THREE.MeshLambertNodeMaterial({ color: new THREE.Color(0.12, 0.12, 0.14) });
    const sirenMat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
    const shadowMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(0.04, 0.04, 0.08),
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const coneMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(1.0, 0.96, 0.65),
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.mats.push(bodyMat, trimMat, wheelMat, sirenMat, shadowMat, coneMat);

    this.bodyInst = new THREE.InstancedMesh(bodyGeom, bodyMat, maxCars);
    this.trimInst = new THREE.InstancedMesh(trimGeom, trimMat, maxCars);
    this.wheelInst = new THREE.InstancedMesh(wheelGeom, wheelMat, maxCars * 4);
    this.sirenInst = new THREE.InstancedMesh(sirenGeom, sirenMat, maxCars * 2);
    this.shadowInst = new THREE.InstancedMesh(shadowGeom, shadowMat, maxCars);
    this.coneInst = new THREE.InstancedMesh(coneGeom, coneMat, maxCars);

    // 모든 슬롯에 instanceColor 사전 할당 (런타임 파이프라인 재컴파일/버퍼 생성 0건 보장!)
    const initWhite = new THREE.Color(1, 1, 1);
    for (let i = 0; i < maxCars; i++) this.bodyInst.setColorAt(i, initWhite);
    for (let i = 0; i < maxCars * 2; i++) this.sirenInst.setColorAt(i, initWhite);

    const allInst = [
      this.bodyInst,
      this.trimInst,
      this.wheelInst,
      this.sirenInst,
      this.shadowInst,
      this.coneInst,
    ];
    for (const inst of allInst) {
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (inst.instanceColor) inst.instanceColor.setUsage(THREE.DynamicDrawUsage);
      inst.frustumCulled = false;
      inst.count = 0;
      inst.visible = false;
      this.group.add(inst);
    }
    this.shadowInst.renderOrder = 1;
    this.coneInst.renderOrder = 3;
  }

  /**
   * 레이스 시작 전 1프레임 워밍업용 더미 배치 (카메라 시야 밖 아래 y=-9999)
   * ★ 중요: Three.js WebGPU InstanceNode는 최초 컴파일 시점의 inst.count로 UBO 배열 크기를 고정하므로
   * 반드시 최대 용량(maxCars / maxCars*4 / maxCars*2)으로 워밍업해야 2대째 이후 차량과 4바퀴·경광등이 전부 정상 렌더링됨!
   */
  setWarmupDummy(active: boolean): void {
    const entries: Array<[THREE.InstancedMesh, number]> = [
      [this.bodyInst, this.maxCars],
      [this.trimInst, this.maxCars],
      [this.wheelInst, this.maxCars * 4],
      [this.sirenInst, this.maxCars * 2],
      [this.shadowInst, this.maxCars],
      [this.coneInst, this.maxCars],
    ];
    if (!active) {
      for (const [inst] of entries) {
        inst.count = 0;
        inst.visible = false;
      }
      return;
    }
    this.tmpM.makeTranslation(0, -9999, 0);
    for (const [inst, cap] of entries) {
      for (let i = 0; i < cap; i++) {
        inst.setMatrixAt(i, this.tmpM);
      }
      inst.count = cap;
      inst.visible = true;
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    }
  }

  updateFromSimulation(sim: RaceSimulation): void {
    const cars: OncomingCar[] = sim.cars;
    const track = sim.track;
    const n = Math.min(cars.length, this.maxCars);

    if (n === 0) {
      if (this.bodyInst.visible) {
        this.bodyInst.visible = false;
        this.trimInst.visible = false;
        this.wheelInst.visible = false;
        this.sirenInst.visible = false;
        this.shadowInst.visible = false;
        this.coneInst.visible = false;
        this.bodyInst.count = 0;
        this.trimInst.count = 0;
        this.wheelInst.count = 0;
        this.sirenInst.count = 0;
        this.shadowInst.count = 0;
        this.coneInst.count = 0;
      }
      return;
    }

    let wheelSlot = 0;
    let sirenSlot = 0;

    for (let i = 0; i < n; i++) {
      const car = cars[i];
      track.sampleInto(car.s, this.tmpP, this.tmpT, this.tmpR, this.tmpU);
      const px = this.tmpP[0] + this.tmpR[0] * car.d;
      const py = this.tmpP[1] + this.tmpR[1] * car.d;
      const pz = this.tmpP[2] + this.tmpR[2] * car.d;

      this.vX.set(-this.tmpR[0], -this.tmpR[1], -this.tmpR[2]);
      this.vY.set(this.tmpU[0], this.tmpU[1], this.tmpU[2]);
      this.vZ.set(-this.tmpT[0], -this.tmpT[1], -this.tmpT[2]);
      this.tmpM.makeBasis(this.vX, this.vY, this.vZ);
      this.tmpM.setPosition(px, py, pz);

      this.bodyInst.setMatrixAt(i, this.tmpM);
      this.trimInst.setMatrixAt(i, this.tmpM);
      this.shadowInst.setMatrixAt(i, this.tmpM);
      this.coneInst.setMatrixAt(i, this.tmpM);

      const [cr, cg, cb] = car.color;
      this.tmpCol.setRGB(cr, cg, cb, THREE.SRGBColorSpace);
      this.bodyInst.setColorAt(i, this.tmpCol);

      // 회전하는 4바퀴
      const wRad = car.wheelAngle * DEG2RAD;
      this.rotM.makeRotationX(wRad);
      for (const sx of [-1.18, 1.18]) {
        for (const sz of [-1.45, 1.45]) {
          this.subM.makeTranslation(sx, 0.52, sz).multiply(this.rotM);
          this.subM.premultiply(this.tmpM);
          this.wheelInst.setMatrixAt(wheelSlot++, this.subM);
        }
      }

      // 빨강/파랑 교차 경광등 2개
      const flash = Math.sin(car.sirenPhase) > 0;
      this.subM.makeTranslation(-0.32, 2.15, -0.15).premultiply(this.tmpM);
      this.sirenInst.setMatrixAt(sirenSlot, this.subM);
      this.tmpCol.setRGB(flash ? 1.0 : 0.25, flash ? 0.18 : 0.12, flash ? 0.18 : 0.12, THREE.SRGBColorSpace);
      this.sirenInst.setColorAt(sirenSlot++, this.tmpCol);

      this.subM.makeTranslation(0.32, 2.15, -0.15).premultiply(this.tmpM);
      this.sirenInst.setMatrixAt(sirenSlot, this.subM);
      this.tmpCol.setRGB(!flash ? 0.20 : 0.12, !flash ? 0.55 : 0.18, !flash ? 1.0 : 0.28, THREE.SRGBColorSpace);
      this.sirenInst.setColorAt(sirenSlot++, this.tmpCol);
    }

    this.bodyInst.count = n;
    this.trimInst.count = n;
    this.shadowInst.count = n;
    this.coneInst.count = n;
    this.wheelInst.count = wheelSlot;
    this.sirenInst.count = sirenSlot;

    this.bodyInst.visible = true;
    this.trimInst.visible = true;
    this.shadowInst.visible = true;
    this.coneInst.visible = true;
    this.wheelInst.visible = true;
    this.sirenInst.visible = true;

    this.bodyInst.instanceMatrix.needsUpdate = true;
    if (this.bodyInst.instanceColor) this.bodyInst.instanceColor.needsUpdate = true;
    this.trimInst.instanceMatrix.needsUpdate = true;
    this.shadowInst.instanceMatrix.needsUpdate = true;
    this.coneInst.instanceMatrix.needsUpdate = true;
    this.wheelInst.instanceMatrix.needsUpdate = true;
    this.sirenInst.instanceMatrix.needsUpdate = true;
    if (this.sirenInst.instanceColor) this.sirenInst.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    for (const g of this.geoms) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
