import * as THREE from 'three/webgpu';
import {
  attribute,
  cross,
  float,
  Fn,
  positionGeometry,
  varying,
  vec3,
} from 'three/tsl';
import { createAvatarMaterial } from '../avatars/avatarShader';
import { createFaceAtlasTexture } from '../avatars/faceAtlas';
import { buildAllAvatarGeometries } from '../avatars/geometries';
import { basisToQuaternion, clamp, multiplyQuatEulerYXZ } from '../core/math';
import { RaceSimulation } from '../core/simulation';
import { ANIM_MODE, AVATAR_TO_INDEX, AVATAR_TYPES, AvatarType, RACER_FLAG, RACER_STATE } from '../types';

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

interface AvatarBatch {
  type: AvatarType;
  mesh: THREE.Mesh;
  geom: THREE.InstancedBufferGeometry;
  material: THREE.MeshLambertNodeMaterial;
  instData: Float32Array; // Interleaved stride=16 (pos4, quat4, anim4, color4) -> 단 1개 WebGPU 버퍼 슬롯!
  instBuf: THREE.InstancedInterleavedBuffer;
  count: number;
}

const rotateByQuatShadow = Fn(([v, q]: [any, any]) => {
  const qv = q.xyz;
  const t = cross(qv, v).mul(2.0);
  return v.add(t.mul(q.w)).add(cross(qv, t));
});

/**
 * 5종 치비 아바타 GPU 인스턴스 렌더러 + 통합 바닥 그림자 렌더러
 * - 참가자가 100명이든 500명이든 총 최대 6 Draw Calls (5 아바타 + 1 그림자)!
 * - Zero-GC 매 프레임 TypedArray 직접 쓰기
 */
export class AvatarRenderer {
  readonly group = new THREE.Group();
  private readonly faceAtlas: THREE.CanvasTexture;
  private readonly baseGeoms: Record<AvatarType, THREE.BufferGeometry>;
  private readonly batches: AvatarBatch[] = [];

  // 바닥 그림자 통합 1 Draw Call
  private shadowMesh!: THREE.Mesh;
  private shadowGeom!: THREE.InstancedBufferGeometry;
  private shadowMat!: THREE.MeshBasicNodeMaterial;
  private shadowPosArr!: Float32Array;   // (x, y, z, alpha)
  private shadowQuatArr!: Float32Array;  // (qx, qy, qz, qw)
  private shadowScaleArr!: Float32Array; // (sx, sz)
  private shadowPosAttr!: THREE.InstancedBufferAttribute;
  private shadowQuatAttr!: THREE.InstancedBufferAttribute;
  private shadowScaleAttr!: THREE.InstancedBufferAttribute;

  private capacity = 0;

  // 스크래치 버퍼 (Zero-GC)
  private readonly tmpP = new Float32Array(3);
  private readonly tmpT = new Float32Array(3);
  private readonly tmpR = new Float32Array(3);
  private readonly tmpU = new Float32Array(3);
  private readonly tmpQ = new Float32Array(4);
  private readonly frustum = new THREE.Frustum();
  private readonly projViewMat = new THREE.Matrix4();
  private readonly cullSphere = new THREE.Sphere(new THREE.Vector3(), 2.8);
  visibleCount = 0;

  constructor() {
    this.faceAtlas = createFaceAtlasTexture();
    this.baseGeoms = buildAllAvatarGeometries();
    this.initShadowMaterial();
  }

  private initShadowMaterial(): void {
    const aSPos = attribute('aSPos', 'vec4');
    const aSQuat = attribute('aSQuat', 'vec4');
    const aSScale = attribute('aSScale', 'vec2');

    const scaled = vec3(
      positionGeometry.x.mul(aSScale.x),
      float(0.04),
      positionGeometry.z.mul(aSScale.y),
    );
    const worldPos = rotateByQuatShadow(scaled, aSQuat).add(aSPos.xyz);
    const vAlpha = varying(aSPos.w, 'vShadowAlpha');

    this.shadowMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(0.05, 0.05, 0.10),
      transparent: true,
      depthWrite: false,
    });
    this.shadowMat.positionNode = worldPos;
    this.shadowMat.opacityNode = vAlpha;
  }

  /**
   * 참가자 수에 맞춰 인스턴스 버퍼 할당 (재추첨 시 용량이 충분하면 재사용!)
   */
  ensureCapacity(maxRacers: number): void {
    const needed = Math.max(16, maxRacers);
    if (needed <= this.capacity && this.batches.length === AVATAR_TYPES.length) {
      return;
    }

    this.disposeBatchesOnly();
    this.capacity = needed;

    // 5종 아바타 InstancedBufferGeometry (정점 Interleaved 1슬롯 + 인스턴스 Interleaved 1슬롯 = 총 2슬롯!)
    for (const type of AVATAR_TYPES) {
      const base = this.baseGeoms[type];
      const geom = new THREE.InstancedBufferGeometry();
      geom.index = base.index;
      geom.attributes.position = base.attributes.position;
      geom.attributes.normal = base.attributes.normal;
      geom.attributes.uv = base.attributes.uv;
      geom.attributes.color = base.attributes.color;
      geom.attributes.aPivotPart = base.attributes.aPivotPart;
      geom.attributes.aMeta = base.attributes.aMeta;

      const stride = 16;
      const instData = new Float32Array(needed * stride);
      const instBuf = new THREE.InstancedInterleavedBuffer(instData, stride, 1);
      instBuf.setUsage(THREE.DynamicDrawUsage);

      geom.setAttribute('aInstPos', new THREE.InterleavedBufferAttribute(instBuf, 4, 0));
      geom.setAttribute('aInstQuat', new THREE.InterleavedBufferAttribute(instBuf, 4, 4));
      geom.setAttribute('aInstAnim', new THREE.InterleavedBufferAttribute(instBuf, 4, 8));
      geom.setAttribute('aInstColor', new THREE.InterleavedBufferAttribute(instBuf, 4, 12));
      geom.instanceCount = 0;

      const material = createAvatarMaterial(type, this.faceAtlas);
      const mesh = new THREE.Mesh(geom, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);

      this.batches.push({
        type,
        mesh,
        geom,
        material,
        instData,
        instBuf,
        count: 0,
      });
    }

    // 바닥 그림자 원형 디스크 InstancedBufferGeometry
    const disk = new THREE.CircleGeometry(1.0, 18);
    disk.rotateX(-Math.PI / 2);
    this.shadowGeom = new THREE.InstancedBufferGeometry();
    this.shadowGeom.index = disk.index;
    this.shadowGeom.attributes.position = disk.attributes.position;
    this.shadowGeom.attributes.normal = disk.attributes.normal;
    disk.dispose();

    this.shadowPosArr = new Float32Array(needed * 4);
    this.shadowQuatArr = new Float32Array(needed * 4);
    this.shadowScaleArr = new Float32Array(needed * 2);

    this.shadowPosAttr = new THREE.InstancedBufferAttribute(this.shadowPosArr, 4);
    this.shadowQuatAttr = new THREE.InstancedBufferAttribute(this.shadowQuatArr, 4);
    this.shadowScaleAttr = new THREE.InstancedBufferAttribute(this.shadowScaleArr, 2);

    this.shadowPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.shadowQuatAttr.setUsage(THREE.DynamicDrawUsage);
    this.shadowScaleAttr.setUsage(THREE.DynamicDrawUsage);

    this.shadowGeom.setAttribute('aSPos', this.shadowPosAttr);
    this.shadowGeom.setAttribute('aSQuat', this.shadowQuatAttr);
    this.shadowGeom.setAttribute('aSScale', this.shadowScaleAttr);
    this.shadowGeom.instanceCount = 0;

    this.shadowMesh = new THREE.Mesh(this.shadowGeom, this.shadowMat);
    this.shadowMesh.frustumCulled = false;
    this.shadowMesh.renderOrder = 1;
    this.group.add(this.shadowMesh);
  }

  /**
   * 매 프레임 시뮬레이션 상태 -> 카메라 Frustum Culling -> GPU 인스턴스 버퍼 패킹 (Zero-GC)
   */
  updateFromSimulation(sim: RaceSimulation, camera?: THREE.PerspectiveCamera): void {
    const pool = sim.racers;
    const track = sim.track;
    const n = pool.count;
    this.ensureCapacity(n);

    let useCulling = false;
    if (camera) {
      camera.updateMatrixWorld();
      this.projViewMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.projViewMat);
      useCulling = true;
    }

    for (let b = 0; b < this.batches.length; b++) {
      this.batches[b].count = 0;
    }

    let shadowCount = 0;
    let visCount = 0;
    const isCountdown = sim.phase === 'COUNTDOWN';
    const tmpP = this.tmpP;
    const tmpT = this.tmpT;
    const tmpR = this.tmpR;
    const tmpU = this.tmpU;
    const tmpQ = this.tmpQ;
    const sphere = this.cullSphere;

    for (let i = 0; i < n; i++) {
      // 대표님 각그랜저에 납치되어 실격한 참가자는 맵상에서 아바타 및 그림자 완전 삭제
      if ((pool.flags[i] & RACER_FLAG.ABDUCTED_BY_CEO) !== 0) {
        continue;
      }

      const i3 = i * 3;
      const wx = pool.worldPos[i3];
      const wy = pool.worldPos[i3 + 1];
      const wz = pool.worldPos[i3 + 2];

      // 시야 밖 참가자는 GPU 인스턴스 버퍼에서 제외 (500명 중 화면 내 40~120명만 렌더링!)
      if (useCulling) {
        sphere.center.set(wx, wy + 1.0, wz);
        if (!this.frustum.intersectsSphere(sphere)) {
          continue;
        }
      }

      visCount++;
      const avIdx = pool.avatarIdx[i];
      const batch = this.batches[avIdx];
      const slot = batch.count++;
      const o = slot * 16; // [0..3]=pos, [4..7]=quat, [8..11]=anim, [12..15]=color
      const dBuf = batch.instData;
      const st = pool.state[i];

      dBuf[o + 0] = wx;
      dBuf[o + 1] = wy;
      dBuf[o + 2] = wz;
      dBuf[o + 3] = pool.squash[i];

      let animMode: number;
      let speedRatio = pool.vs[i] / Math.max(pool.baseSpeed[i], 1.0);

      if (st === RACER_STATE.ELIMINATED) {
        multiplyQuatEulerYXZ(
          0, 0, 0, 1,
          pool.rot[i3 + 1], pool.rot[i3], pool.rot[i3 + 2],
          dBuf, o + 4,
        );
        animMode = ANIM_MODE.FLYING;
        speedRatio = 1.0;
      } else {
        track.sampleInto(pool.s[i], tmpP, tmpT, tmpR, tmpU);
        basisToQuaternion(
          -tmpR[0], -tmpR[1], -tmpR[2],
          tmpU[0], tmpU[1], tmpU[2],
          tmpT[0], tmpT[1], tmpT[2],
          tmpQ, 0,
        );

        const shSlot = shadowCount++;
        const so4 = shSlot * 4;
        const so2 = shSlot * 2;
        const d = pool.d[i];
        const h = pool.h[i];
        this.shadowPosArr[so4] = tmpP[0] + tmpR[0] * d;
        this.shadowPosArr[so4 + 1] = tmpP[1] + tmpR[1] * d;
        this.shadowPosArr[so4 + 2] = tmpP[2] + tmpR[2] * d;
        this.shadowPosArr[so4 + 3] = clamp(0.42 - h * 0.04, 0.06, 0.42);
        this.shadowQuatArr[so4] = tmpQ[0];
        this.shadowQuatArr[so4 + 1] = tmpQ[1];
        this.shadowQuatArr[so4 + 2] = tmpQ[2];
        this.shadowQuatArr[so4 + 3] = tmpQ[3];
        const sc = clamp(1.0 - h * 0.05, 0.35, 1.0);
        if (avIdx === AVATAR_TO_INDEX.speaki || avIdx === AVATAR_TO_INDEX.doro) {
          this.shadowScaleArr[so2] = 0.82 * 0.92 * sc;
          this.shadowScaleArr[so2 + 1] = 0.82 * 1.28 * sc;
        } else {
          this.shadowScaleArr[so2] = 0.74 * sc;
          this.shadowScaleArr[so2 + 1] = 0.74 * sc;
        }

        if (st === RACER_STATE.FLYING) {
          multiplyQuatEulerYXZ(
            tmpQ[0], tmpQ[1], tmpQ[2], tmpQ[3],
            pool.rot[i3 + 1], pool.rot[i3], pool.rot[i3 + 2],
            dBuf, o + 4,
          );
          animMode = ANIM_MODE.FLYING;
        } else if (st === RACER_STATE.FINISHED) {
          multiplyQuatEulerYXZ(tmpQ[0], tmpQ[1], tmpQ[2], tmpQ[3], 180, 0, 0, dBuf, o + 4);
          animMode = ANIM_MODE.WINNER;
        } else if (isCountdown) {
          dBuf[o + 4] = tmpQ[0];
          dBuf[o + 5] = tmpQ[1];
          dBuf[o + 6] = tmpQ[2];
          dBuf[o + 7] = tmpQ[3];
          animMode = ANIM_MODE.COUNTDOWN;
        } else if (st === RACER_STATE.RECOVERING) {
          dBuf[o + 4] = tmpQ[0];
          dBuf[o + 5] = tmpQ[1];
          dBuf[o + 6] = tmpQ[2];
          dBuf[o + 7] = tmpQ[3];
          animMode = ANIM_MODE.RECOVERING;
        } else if (pool.bonkTimer[i] > 0) {
          const yawDeg = clamp(-pool.vd[i] * 4.2, -38, 38);
          multiplyQuatEulerYXZ(tmpQ[0], tmpQ[1], tmpQ[2], tmpQ[3], yawDeg, 0, 0, dBuf, o + 4);
          animMode = ANIM_MODE.BONK;
        } else {
          const yawDeg = clamp(-pool.vd[i] * 3.8, -32, 32);
          multiplyQuatEulerYXZ(tmpQ[0], tmpQ[1], tmpQ[2], tmpQ[3], yawDeg, 0, 0, dBuf, o + 4);
          animMode = ANIM_MODE.RUNNING;
        }
      }

      dBuf[o + 8] = pool.runPhase[i];
      dBuf[o + 9] = speedRatio;
      dBuf[o + 10] = animMode;
      dBuf[o + 11] = pool.getExpressionIndex(i);

      dBuf[o + 12] = srgbToLinear(pool.accentColor[i3]);
      dBuf[o + 13] = srgbToLinear(pool.accentColor[i3 + 1]);
      dBuf[o + 14] = srgbToLinear(pool.accentColor[i3 + 2]);
      dBuf[o + 15] = 1.0;
    }

    for (let b = 0; b < this.batches.length; b++) {
      const batch = this.batches[b];
      batch.geom.instanceCount = batch.count;
      batch.mesh.visible = batch.count > 0;
      if (batch.count > 0) {
        batch.instBuf.needsUpdate = true;
      }
    }

    this.visibleCount = visCount;
    this.shadowGeom.instanceCount = shadowCount;
    this.shadowMesh.visible = shadowCount > 0;
    if (shadowCount > 0) {
      this.shadowPosAttr.needsUpdate = true;
      this.shadowQuatAttr.needsUpdate = true;
      this.shadowScaleAttr.needsUpdate = true;
    }
  }

  private disposeBatchesOnly(): void {
    for (const b of this.batches) {
      this.group.remove(b.mesh);
      b.geom.dispose();
      b.material.dispose();
    }
    this.batches.length = 0;
    if (this.shadowMesh) {
      this.group.remove(this.shadowMesh);
      this.shadowGeom.dispose();
    }
  }

  dispose(): void {
    this.disposeBatchesOnly();
    for (const type of AVATAR_TYPES) {
      this.baseGeoms[type].dispose();
    }
    this.faceAtlas.dispose();
    this.shadowMat.dispose();
  }
}
