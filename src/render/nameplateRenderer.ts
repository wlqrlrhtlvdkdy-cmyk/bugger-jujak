import * as THREE from 'three/webgpu';
import {
  attribute,
  positionGeometry,
  texture,
  uniform,
  uv,
  varying,
  vec2,
} from 'three/tsl';
import { clamp } from '../core/math';
import { RaceSimulation } from '../core/simulation';
import { AVATAR_TO_INDEX, CameraModeKey, NameplateMode, RACER_FLAG, RACER_STATE } from '../types';

interface AtlasEntry {
  u0: number;
  v0: number;
  du: number;
  dv: number;
  pxW: number;
  pxH: number;
}

/**
 * 100~500명 한글 이름표를 단일 2048x2048 텍스처 아틀라스에 패킹하여
 * 단 1회의 Draw Call로 렌더링하는 GPU 빌보드 렌더러 + 스마트 LOD
 */
export class NameplateRenderer {
  readonly mesh: THREE.Mesh;
  private readonly geom: THREE.InstancedBufferGeometry;
  private readonly mat: THREE.MeshBasicNodeMaterial;
  private atlasTex: THREE.CanvasTexture | null = null;
  private entries: AtlasEntry[] = [];

  private readonly uCamRight = uniform(new THREE.Vector3(1, 0, 0));
  private readonly uCamUp = uniform(new THREE.Vector3(0, 1, 0));
  private atlasTextureNode: any = null;

  private centerArr!: Float32Array;    // (x, y, z)
  private sizeAlphaArr!: Float32Array; // (halfW*2, halfH*2, alpha)
  private uvRectArr!: Float32Array;    // (u0, v0, du, dv)
  private centerAttr!: THREE.InstancedBufferAttribute;
  private sizeAlphaAttr!: THREE.InstancedBufferAttribute;
  private uvRectAttr!: THREE.InstancedBufferAttribute;
  private capacity = 0;

  // 스마트 LOD용 사전 할당 버퍼
  private scoreArr = new Float32Array(0);
  private rankIdxArr = new Int32Array(0);
  private topFlagArr = new Uint8Array(0);
  private readonly camRightTmp = new THREE.Vector3();
  private readonly camUpTmp = new THREE.Vector3();
  private readonly camForwardTmp = new THREE.Vector3();

  constructor() {
    const plane = new THREE.PlaneGeometry(1, 1);
    this.geom = new THREE.InstancedBufferGeometry();
    this.geom.index = plane.index;
    this.geom.attributes.position = plane.attributes.position;
    this.geom.attributes.uv = plane.attributes.uv;
    plane.dispose();

    // 더미 1x1 텍스처로 초기 머티리얼 구성 후 rebuildAtlas에서 교체
    const dummyCanvas = document.createElement('canvas');
    dummyCanvas.width = 4;
    dummyCanvas.height = 4;
    this.atlasTex = new THREE.CanvasTexture(dummyCanvas);
    this.atlasTex.colorSpace = THREE.SRGBColorSpace;
    this.atlasTex.flipY = false;

    const aCenter = attribute('aCenter', 'vec3');
    const aSizeAlpha = attribute('aSizeAlpha', 'vec3');
    const aUvRect = attribute('aUvRect', 'vec4');

    const worldPos = aCenter
      .add(this.uCamRight.mul(positionGeometry.x.mul(aSizeAlpha.x)))
      .add(this.uCamUp.mul(positionGeometry.y.mul(aSizeAlpha.y)));

    // PlaneGeometry uv.y=1은 위쪽, flipY=false 캔버스는 v=0이 위쪽이므로 (1 - uv.y) 사용
    const localU = uv().x;
    const localV = uv().y.oneMinus();
    const vAtlasUv = varying(
      vec2(
        aUvRect.x.add(localU.mul(aUvRect.z)),
        aUvRect.y.add(localV.mul(aUvRect.w)),
      ),
      'vNameplateUv',
    );
    const vAlpha = varying(aSizeAlpha.z, 'vNameplateAlpha');

    this.atlasTextureNode = texture(this.atlasTex, vAtlasUv);

    this.mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.mat.positionNode = worldPos;
    this.mat.colorNode = this.atlasTextureNode.rgb;
    this.mat.opacityNode = this.atlasTextureNode.a.mul(vAlpha);

    this.allocateBuffers(64);
    this.mesh = new THREE.Mesh(this.geom, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  private allocateBuffers(cap: number): void {
    const needed = Math.max(16, cap);
    if (needed <= this.capacity) return;
    this.capacity = needed;

    this.centerArr = new Float32Array(needed * 3);
    this.sizeAlphaArr = new Float32Array(needed * 3);
    this.uvRectArr = new Float32Array(needed * 4);

    this.centerAttr = new THREE.InstancedBufferAttribute(this.centerArr, 3);
    this.sizeAlphaAttr = new THREE.InstancedBufferAttribute(this.sizeAlphaArr, 3);
    this.uvRectAttr = new THREE.InstancedBufferAttribute(this.uvRectArr, 4);

    this.centerAttr.setUsage(THREE.DynamicDrawUsage);
    this.sizeAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.uvRectAttr.setUsage(THREE.DynamicDrawUsage);

    this.geom.setAttribute('aCenter', this.centerAttr);
    this.geom.setAttribute('aSizeAlpha', this.sizeAlphaAttr);
    this.geom.setAttribute('aUvRect', this.uvRectAttr);
    this.geom.instanceCount = 0;

    this.scoreArr = new Float32Array(needed);
    this.rankIdxArr = new Int32Array(needed);
    this.topFlagArr = new Uint8Array(needed);
  }

  /**
   * 레이스 시작 시 전체 참가자 이름표를 단일 아틀라스(최대 2048x2048 또는 4096x4096)에 패킹
   */
  rebuildAtlas(names: string[], accentHexes: string[]): void {
    const n = names.length;
    this.allocateBuffers(n);

    // 인원수에 따라 아틀라스 크기 및 폰트 크기 자동 조절 (500명+도 1장 수용!)
    const atlasSize = n > 260 ? 4096 : 2048;
    const fontSize = n > 400 ? 18 : 22;
    const padX = 14;
    const padY = 6;
    const boxH = fontSize + padY * 2 + 4;
    const gap = 4;

    const canvas = document.createElement('canvas');
    canvas.width = atlasSize;
    canvas.height = atlasSize;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, atlasSize, atlasSize);

    const fontStr = `700 ${fontSize}px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
    ctx.font = fontStr;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    this.entries = new Array(n);
    let curX = gap;
    let curY = gap;

    for (let i = 0; i < n; i++) {
      const displayName = names[i].length > 16 ? names[i].slice(0, 15) + '…' : names[i];
      const textW = Math.ceil(ctx.measureText(displayName).width);
      const boxW = Math.min(360, textW + padX * 2);

      if (curX + boxW + gap > atlasSize) {
        curX = gap;
        curY += boxH + gap;
      }
      if (curY + boxH + gap > atlasSize) {
        // 매우 극단적인 인원(1500명+)일 때 마지막 셀 재사용 방지용 안전 클램프
        this.entries[i] = { u0: 0, v0: 0, du: 0, dv: 0, pxW: 0, pxH: 0 };
        continue;
      }

      // 둥근 배경 박스 + 테두리
      const r = 10;
      ctx.beginPath();
      ctx.roundRect(curX + 1.5, curY + 1.5, boxW - 3, boxH - 3, r);
      ctx.fillStyle = 'rgba(24, 20, 34, 0.82)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = accentHexes[i];
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.fillText(displayName, curX + padX, curY + boxH * 0.5 + 1);

      this.entries[i] = {
        u0: curX / atlasSize,
        v0: curY / atlasSize,
        du: boxW / atlasSize,
        dv: boxH / atlasSize,
        pxW: boxW,
        pxH: boxH,
      };

      curX += boxW + gap;
    }

    if (this.atlasTex) {
      this.atlasTex.dispose();
    }
    const newTex = new THREE.CanvasTexture(canvas);
    newTex.colorSpace = THREE.SRGBColorSpace;
    newTex.flipY = false;
    newTex.minFilter = THREE.LinearMipmapLinearFilter;
    newTex.magFilter = THREE.LinearFilter;
    newTex.generateMipmaps = true;
    newTex.needsUpdate = true;

    this.atlasTex = newTex;
    this.atlasTextureNode.value = newTex;
  }

  /**
   * 매 프레임 카메라 기준 빌보드 및 스마트 LOD 갱신 (Zero-GC)
   */
  update(
    sim: RaceSimulation,
    camera: THREE.PerspectiveCamera,
    camMode: CameraModeKey,
    focusRacerIdx: number,
    nameplateMode: NameplateMode,
  ): void {
    if (nameplateMode === 'hidden') {
      this.mesh.visible = false;
      this.geom.instanceCount = 0;
      return;
    }

    const pool = sim.racers;
    const n = pool.count;
    if (n === 0 || this.entries.length !== n) {
      this.mesh.visible = false;
      return;
    }

    // 카메라 Right / Up / Forward 추출
    camera.matrixWorld.extractBasis(this.camRightTmp, this.camUpTmp, this.camForwardTmp);
    // extractBasis의 z축은 카메라 뒤쪽이므로 forward는 -z
    this.uCamRight.value.copy(this.camRightTmp);
    this.uCamUp.value.copy(this.camUpTmp);

    const camX = camera.position.x;
    const camY = camera.position.y;
    const camZ = camera.position.z;
    const fwdX = -this.camForwardTmp.x;
    const fwdY = -this.camForwardTmp.y;
    const fwdZ = -this.camForwardTmp.z;

    const isOverview = camMode === 'overview';
    const scaleFactor = isOverview ? 0.026 : 0.0155;
    const useSmartLod = nameplateMode === 'smart' && n > 28;
    const maxSmartLabels = isOverview ? 24 : 36;

    // 상위권 마킹 (스마트 LOD용)
    const topFlag = this.topFlagArr;
    if (useSmartLod) {
      topFlag.fill(0, 0, n);
      const topLimit = Math.min(n, Math.max(12, sim.config.winnerCount + 6));
      for (let w = 0; w < sim.winners.length && w < topLimit; w++) {
        topFlag[sim.winners[w].racerId] = 1;
      }
      const ac = sim.activeCount;
      for (let k = 0; k < topLimit && k < ac; k++) {
        topFlag[sim.sortedActiveAsc[ac - 1 - k]] = 1;
      }
    }

    // 1차 필터링 + 스코어링
    const scores = this.scoreArr;
    const indices = this.rankIdxArr;
    let candCount = 0;

    for (let i = 0; i < n; i++) {
      if ((pool.flags[i] & RACER_FLAG.ABDUCTED_BY_CEO) !== 0) continue;
      if (this.entries[i].pxW <= 0) continue;
      const i3 = i * 3;
      const avIdx = pool.avatarIdx[i];
      const isQuad = avIdx === AVATAR_TO_INDEX.speaki || avIdx === AVATAR_TO_INDEX.doro;
      const hOff = isQuad ? 2.25 : (avIdx >= 3 ? 2.75 : 2.65);
      const px = pool.worldPos[i3];
      const py = pool.worldPos[i3 + 1] + hOff;
      const pz = pool.worldPos[i3 + 2];

      const dx = px - camX;
      const dy = py - camY;
      const dz = pz - camZ;
      const dotFwd = dx * fwdX + dy * fwdY + dz * fwdZ;
      if (dotFwd <= 0.5) continue; // 카메라 뒤쪽 컬링

      const dist = Math.hypot(dx, dy, dz);
      if (dist > 260.0 && !isOverview) continue;

      if (!useSmartLod) {
        indices[candCount++] = i;
      } else {
        // 스마트 우선순위 스코어 (높을수록 우선 표시)
        let sc = 120.0 / (dist + 6.0);
        if (i === focusRacerIdx && camMode === 'racer') sc += 1000.0;
        if (topFlag[i]) sc += 45.0;
        if (pool.recentEventTimer[i] > 0) sc += 30.0;
        if (pool.state[i] === RACER_STATE.FINISHED) sc += 25.0;
        if (pool.state[i] === RACER_STATE.ELIMINATED) sc -= 12.0;
        scores[i] = sc;
        indices[candCount++] = i;
      }
    }

    // 스마트 LOD 시 상위 maxSmartLabels만 부분 선택 (Partial selection sort — 36개만 뽑으므로 매우 빠름!)
    let drawCount = candCount;
    if (useSmartLod && candCount > maxSmartLabels) {
      drawCount = maxSmartLabels;
      for (let i = 0; i < drawCount; i++) {
        let best = i;
        let bestSc = scores[indices[i]];
        for (let j = i + 1; j < candCount; j++) {
          const s = scores[indices[j]];
          if (s > bestSc) {
            bestSc = s;
            best = j;
          }
        }
        if (best !== i) {
          const tmp = indices[i];
          indices[i] = indices[best];
          indices[best] = tmp;
        }
      }
    }

    for (let slot = 0; slot < drawCount; slot++) {
      const i = indices[slot];
      const entry = this.entries[i];
      const i3 = i * 3;
      const avIdx = pool.avatarIdx[i];
      const isQuad = avIdx === AVATAR_TO_INDEX.speaki || avIdx === AVATAR_TO_INDEX.doro;
      const hOff = isQuad ? 2.25 : (avIdx >= 3 ? 2.75 : 2.65);

      const px = pool.worldPos[i3];
      const py = pool.worldPos[i3 + 1] + hOff;
      const pz = pool.worldPos[i3 + 2];
      const dist = Math.hypot(px - camX, py - camY, pz - camZ);
      const s = scaleFactor * clamp(dist / 22.0, 0.72, 2.5);

      const s3 = slot * 3;
      const s4 = slot * 4;
      this.centerArr[s3] = px;
      this.centerArr[s3 + 1] = py;
      this.centerArr[s3 + 2] = pz;

      const distFade = isOverview ? 0.92 : clamp(1.0 - (dist - 120.0) / 140.0, 0.25, 1.0);
      const baseAlpha = pool.state[i] === RACER_STATE.ELIMINATED ? 0.45 : 0.96;
      this.sizeAlphaArr[s3] = entry.pxW * s;
      this.sizeAlphaArr[s3 + 1] = entry.pxH * s;
      this.sizeAlphaArr[s3 + 2] = baseAlpha * distFade;

      this.uvRectArr[s4] = entry.u0;
      this.uvRectArr[s4 + 1] = entry.v0;
      this.uvRectArr[s4 + 2] = entry.du;
      this.uvRectArr[s4 + 3] = entry.dv;
    }

    this.geom.instanceCount = drawCount;
    this.mesh.visible = drawCount > 0;
    if (drawCount > 0) {
      this.centerAttr.needsUpdate = true;
      this.sizeAlphaAttr.needsUpdate = true;
      this.uvRectAttr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.geom.dispose();
    this.mat.dispose();
    if (this.atlasTex) this.atlasTex.dispose();
  }
}
