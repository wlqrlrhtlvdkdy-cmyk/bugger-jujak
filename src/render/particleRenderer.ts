import * as THREE from 'three/webgpu';
import { clamp } from '../core/math';
import { ParticlePool } from '../core/particlePool';

/**
 * 최대 2,048개 파티클을 단 1회 InstancedMesh Draw Call로 렌더링 (Zero-GC)
 */
export class ParticleRenderer {
  readonly mesh: THREE.InstancedMesh;
  private readonly capacity: number;
  private readonly geom: THREE.BoxGeometry;
  private readonly mat: THREE.MeshBasicNodeMaterial;
  private readonly dummyMat = new THREE.Matrix4();
  private readonly dummyCol = new THREE.Color();

  constructor(capacity = 2048) {
    this.capacity = capacity;
    this.geom = new THREE.BoxGeometry(1, 1, 1);
    this.mat = new THREE.MeshBasicNodeMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(this.geom, this.mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // 최초 파이프라인 생성 시점부터 instanceColor 어트리뷰트를 확정시켜
    // 런타임 첫 충돌 시 버퍼 레이아웃 변경으로 인한 WebGPU/WebGL2 오류 방지
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
  }

  /**
   * 레이스 시작 전 1프레임 GPU 파이프라인 사전 워밍업용 더미 배치
   * ★ 반드시 capacity 전체(2048 > 1000)로 최초 컴파일하여 WebGPU InstanceNode가
   * 소형 UBO(크기 1)로 고정되지 않고 전체 2,048 파티클을 정상 렌더링하도록 보장!
   */
  setWarmupDummy(active: boolean): void {
    if (!active) {
      this.mesh.count = 0;
      this.mesh.visible = false;
      return;
    }
    this.dummyMat.makeTranslation(0, -9999, 0);
    this.dummyCol.setRGB(1, 1, 1);
    for (let i = 0; i < this.capacity; i++) {
      this.mesh.setMatrixAt(i, this.dummyMat);
      this.mesh.setColorAt(i, this.dummyCol);
    }
    this.mesh.count = this.capacity;
    this.mesh.visible = true;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(pool: ParticlePool): void {
    const cap = pool.capacity;
    const life = pool.life;
    const maxLife = pool.maxLife;
    const pos = pool.pos;
    const col = pool.color;
    const size = pool.size;
    const mat = this.dummyMat;
    const c = this.dummyCol;

    let count = 0;
    for (let i = 0; i < cap; i++) {
      const lf = life[i];
      if (lf <= 0) continue;
      const alpha = clamp(lf / Math.max(maxLife[i], 1e-4), 0, 1);
      const s = size[i] * (0.45 + 0.55 * alpha);
      const i3 = i * 3;

      mat.makeScale(s, s, s);
      mat.setPosition(pos[i3], pos[i3 + 1], pos[i3 + 2]);
      this.mesh.setMatrixAt(count, mat);

      c.setRGB(col[i3], col[i3 + 1], col[i3 + 2], THREE.SRGBColorSpace);
      this.mesh.setColorAt(count, c);
      count++;
    }

    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    this.geom.dispose();
    this.mat.dispose();
  }
}
