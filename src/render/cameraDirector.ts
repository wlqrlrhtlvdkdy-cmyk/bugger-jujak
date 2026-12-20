import * as THREE from 'three/webgpu';
import { clamp } from '../core/math';
import { RaceSimulation } from '../core/simulation';
import { CAMERA_MODES, CameraModeKey } from '../types';

/**
 * 5모드 카메라 + 진척도/골인직전 자동 중계 디렉터 (원본 RaceViewerApp 100% 이식)
 */
export class CameraDirector {
  camModeIdx = 0; // 0: auto
  focusRacerIdx = 0;
  orbitYaw = 0;
  orbitPitch = 0;
  zoomDist = 1.0;

  autoShotLabel = '출발 준비';
  finishFocusRacerId: number | null = null;
  private finishSideSign: number | null = null;
  private autoPhaseTime = 0;

  readonly eye = new THREE.Vector3(-16, 12, 0);
  readonly target = new THREE.Vector3(6, 1.5, 0);

  private readonly desiredEye = new THREE.Vector3();
  private readonly desiredTarget = new THREE.Vector3();
  private readonly tmpP = new Float32Array(3);
  private readonly tmpT = new Float32Array(3);
  private readonly tmpR = new Float32Array(3);
  private readonly tmpU = new Float32Array(3);
  private readonly tmpP2 = new Float32Array(3);
  private readonly tmpT2 = new Float32Array(3);
  private readonly tmpR2 = new Float32Array(3);
  private readonly tmpU2 = new Float32Array(3);
  private readonly leadersBuf = new Int32Array(8);

  get currentMode(): CameraModeKey {
    return CAMERA_MODES[this.camModeIdx].key;
  }

  get currentModeLabel(): string {
    return CAMERA_MODES[this.camModeIdx].label;
  }

  cycleMode(): void {
    this.camModeIdx = (this.camModeIdx + 1) % CAMERA_MODES.length;
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.zoomDist = 1.0;
  }

  focusRacer(idx: number, total: number): void {
    if (total <= 0) return;
    this.focusRacerIdx = ((idx % total) + total) % total;
    this.camModeIdx = 3; // 'racer'
  }

  resetForRace(sim: RaceSimulation): void {
    this.autoPhaseTime = 0;
    this.autoShotLabel = '출발 그리드 인트로';
    this.finishFocusRacerId = null;
    this.finishSideSign = null;
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.zoomDist = 1.0;

    sim.track.sampleInto(3.5, this.tmpP, this.tmpT, this.tmpR, this.tmpU);
    this.eye.set(
      this.tmpP[0] + this.tmpT[0] * 12.5 + this.tmpR[0] * 6.5,
      this.tmpP[1] + 5.2,
      this.tmpP[2] + this.tmpT[2] * 12.5 + this.tmpR[2] * 6.5,
    );
    this.target.set(this.tmpP[0], this.tmpP[1] + 1.1, this.tmpP[2]);
  }

  update(sim: RaceSimulation, dt: number, camera: THREE.PerspectiveCamera): void {
    const mode = this.currentMode;
    const track = sim.track;
    let smoothSpeed = 5.5;

    if (mode === 'auto') {
      smoothSpeed = this.computeAutoDirector(sim, dt);
    } else if (mode === 'overview') {
      this.finishFocusRacerId = null;
      const cx = track.centerPoint[0], cy = track.centerPoint[1], cz = track.centerPoint[2];
      const span = Math.hypot(
        track.maxBound[0] - track.minBound[0],
        track.maxBound[1] - track.minBound[1],
        track.maxBound[2] - track.minBound[2],
      );
      const dist = span * 0.56 * this.zoomDist;
      const ang = 0.35 + this.orbitYaw;
      const elev = clamp(0.92 + this.orbitPitch, 0.35, 1.42);
      this.desiredTarget.set(cx, cy, cz);
      this.desiredEye.set(
        cx - Math.cos(ang) * Math.cos(elev) * dist,
        cy + Math.sin(elev) * dist,
        cz + Math.sin(ang) * Math.cos(elev) * dist,
      );
    } else {
      this.finishFocusRacerId = null;
      const focusId = this.pickFocusRacerId(sim);
      if (focusId >= 0) {
        const pool = sim.racers;
        const f3 = focusId * 3;
        const posX = pool.worldPos[f3], posY = pool.worldPos[f3 + 1], posZ = pool.worldPos[f3 + 2];
        track.sampleInto(pool.s[focusId], this.tmpP, this.tmpT, this.tmpR, this.tmpU);

        if (mode === 'follow') {
          const baseDist = 15.5 * this.zoomDist;
          const baseH = 8.8 * this.zoomDist;
          const cy = Math.cos(this.orbitYaw), sy = Math.sin(this.orbitYaw);
          const bx = -this.tmpT[0] * cy + this.tmpR[0] * sy;
          const by = -this.tmpT[1] * cy + this.tmpR[1] * sy;
          const bz = -this.tmpT[2] * cy + this.tmpR[2] * sy;
          this.desiredTarget.set(
            this.tmpP[0] * 0.55 + posX * 0.45 + this.tmpT[0] * 5.0,
            this.tmpP[1] * 0.55 + posY * 0.45 + this.tmpT[1] * 5.0 + 1.6,
            this.tmpP[2] * 0.55 + posZ * 0.45 + this.tmpT[2] * 5.0,
          );
          this.desiredEye.set(
            this.desiredTarget.x + bx * baseDist,
            this.desiredTarget.y + by * baseDist + baseH + this.orbitPitch * 12.0,
            this.desiredTarget.z + bz * baseDist,
          );
        } else if (mode === 'broadcast') {
          const baseDist = 16.5 * this.zoomDist;
          const yaw = 0.55 + this.orbitYaw;
          const cy = Math.cos(yaw), sy = Math.sin(yaw);
          const fx = this.tmpT[0] * cy + this.tmpR[0] * sy;
          const fy = this.tmpT[1] * cy + this.tmpR[1] * sy;
          const fz = this.tmpT[2] * cy + this.tmpR[2] * sy;
          this.desiredTarget.set(
            this.tmpP[0] * 0.6 + posX * 0.4,
            this.tmpP[1] * 0.6 + posY * 0.4 + 1.5,
            this.tmpP[2] * 0.6 + posZ * 0.4,
          );
          this.desiredEye.set(
            this.desiredTarget.x + fx * baseDist,
            this.desiredTarget.y + fy * baseDist + 7.2 * this.zoomDist + this.orbitPitch * 10.0,
            this.desiredTarget.z + fz * baseDist,
          );
        } else {
          // racer
          const baseDist = 9.8 * this.zoomDist;
          const cy = Math.cos(this.orbitYaw), sy = Math.sin(this.orbitYaw);
          const bx = -this.tmpT[0] * cy + this.tmpR[0] * sy;
          const by = -this.tmpT[1] * cy + this.tmpR[1] * sy;
          const bz = -this.tmpT[2] * cy + this.tmpR[2] * sy;
          this.desiredTarget.set(posX, posY + 1.4, posZ);
          this.desiredEye.set(
            this.desiredTarget.x + bx * baseDist,
            this.desiredTarget.y + by * baseDist + 4.6 * this.zoomDist + this.orbitPitch * 8.0,
            this.desiredTarget.z + bz * baseDist,
          );
        }
      }
    }

    const smooth = Math.min(1.0, dt * smoothSpeed);
    this.eye.lerp(this.desiredEye, smooth);
    this.target.lerp(this.desiredTarget, smooth);

    camera.position.copy(this.eye);
    if (sim.cameraShake > 0) {
      const s = sim.cameraShake * 0.20;
      camera.position.x += (Math.random() * 2 - 1) * s;
      camera.position.y += (Math.random() * 2 - 1) * s;
      camera.position.z += (Math.random() * 2 - 1) * s;
    }
    camera.lookAt(this.target);
  }

  private pickFocusRacerId(sim: RaceSimulation): number {
    if (this.currentMode === 'racer') {
      return sim.racers.count > 0 ? this.focusRacerIdx % sim.racers.count : -1;
    }
    const leadCount = sim.getActiveLeadersDesc(this.leadersBuf, 1);
    if (leadCount > 0) return this.leadersBuf[0];
    if (sim.winners.length > 0) return sim.winners[0].racerId;
    return sim.racers.count > 0 ? 0 : -1;
  }

  private computeAutoDirector(sim: RaceSimulation, dt: number): number {
    this.autoPhaseTime += dt;
    const track = sim.track;
    const pool = sim.racers;
    const totalLen = Math.max(track.totalLength, 1.0);
    this.finishFocusRacerId = null;

    // 1) 출발 카운트다운 인트로
    if (sim.phase === 'COUNTDOWN') {
      this.autoShotLabel = '출발 그리드 인트로';
      const centerS = track.runupLength > 0 ? -track.runupLength * 0.25 : 2.6;
      const extraDist = Math.min(14.0, track.runupLength * 0.45);
      track.sampleInto(centerS, this.tmpP, this.tmpT, this.tmpR, this.tmpU);
      const sway = Math.sin(this.autoPhaseTime * 0.9) * 5.5;
      const dist = (13.5 + extraDist) * this.zoomDist;
      this.desiredEye.set(
        this.tmpP[0] + this.tmpT[0] * dist + this.tmpR[0] * (5.5 + sway),
        this.tmpP[1] + (5.4 + extraDist * 0.35) * this.zoomDist,
        this.tmpP[2] + this.tmpT[2] * dist + this.tmpR[2] * (5.5 + sway),
      );
      this.desiredTarget.set(this.tmpP[0], this.tmpP[1] + 1.0, this.tmpP[2]);
      return 4.2;
    }

    // 2) 경주 종료 우승 세리머니
    if (sim.phase === 'FINISHED') {
      this.autoShotLabel = '우승 세리머니';
      if (sim.winners.length > 0) {
        const cnt = Math.min(3, sim.winners.length);
        let cx = 0, cy = 0, cz = 0;
        for (let k = 0; k < cnt; k++) {
          const i3 = sim.winners[k].racerId * 3;
          cx += pool.worldPos[i3];
          cy += pool.worldPos[i3 + 1];
          cz += pool.worldPos[i3 + 2];
        }
        cx /= cnt; cy /= cnt; cz /= cnt;

        track.sampleInto(totalLen, this.tmpP, this.tmpT, this.tmpR, this.tmpU);
        const ang = 0.45 * Math.sin(this.autoPhaseTime * 0.65) + this.orbitYaw;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const fdx = -this.tmpT[0] * ca + this.tmpR[0] * sa;
        const fdy = -this.tmpT[1] * ca + this.tmpR[1] * sa;
        const fdz = -this.tmpT[2] * ca + this.tmpR[2] * sa;
        const d = 10.5 * this.zoomDist;
        this.desiredEye.set(
          cx + fdx * d,
          cy + fdy * d + 4.4 * this.zoomDist + this.orbitPitch * 6.0,
          cz + fdz * d,
        );
        this.desiredTarget.set(cx, cy + 1.2, cz);
        return 4.0;
      }
      return 3.0;
    }

    const leadCount = sim.getActiveLeadersDesc(this.leadersBuf, 6);
    if (leadCount === 0) {
      track.sampleInto(totalLen, this.tmpP, this.tmpT, this.tmpR, this.tmpU);
      this.desiredEye.set(this.tmpP[0] - this.tmpT[0] * 18, this.tmpP[1] + 10, this.tmpP[2] - this.tmpT[2] * 18);
      this.desiredTarget.set(this.tmpP[0], this.tmpP[1], this.tmpP[2]);
      return 4.0;
    }

    const leaderId = this.leadersBuf[0];
    const l3 = leaderId * 3;
    const leaderS = pool.s[leaderId];
    track.sampleInto(leaderS, this.tmpP, this.tmpT, this.tmpR, this.tmpU);
    // 100명+ 군집에서 1등이 좌우 끝으로 매 프레임 바뀔 때 카메라 떨림 방지:
    // 트랙 중심선 70% + 실제 1등 위치 30% 블렌딩으로 부드럽게 추적!
    const lx = this.tmpP[0] * 0.70 + pool.worldPos[l3] * 0.30;
    const ly = this.tmpP[1] * 0.70 + pool.worldPos[l3 + 1] * 0.30;
    const lz = this.tmpP[2] * 0.70 + pool.worldPos[l3 + 2] * 0.30;

    const remaining = totalLen - leaderS;
    const progress = clamp(leaderS / totalLen, 0, 1);

    // 추격자 그룹 중심 계산 (40m 이내 최대 5명)
    let chaserCnt = 0;
    let chX = 0, chY = 0, chZ = 0;
    let lastChaserS = leaderS;
    let firstChaserId = -1;
    for (let k = 1; k < leadCount; k++) {
      const cid = this.leadersBuf[k];
      if (leaderS - pool.s[cid] <= 40.0) {
        if (firstChaserId < 0) firstChaserId = cid;
        const c3 = cid * 3;
        chX += pool.worldPos[c3];
        chY += pool.worldPos[c3 + 1];
        chZ += pool.worldPos[c3 + 2];
        lastChaserS = pool.s[cid];
        chaserCnt++;
      }
    }

    const gcX = chaserCnt > 0 ? lx * 0.55 + (chX / chaserCnt) * 0.45 : lx;
    const gcY = chaserCnt > 0 ? ly * 0.55 + (chY / chaserCnt) * 0.45 : ly;
    const gcZ = chaserCnt > 0 ? lz * 0.55 + (chZ / chaserCnt) * 0.45 : lz;
    const spread = chaserCnt > 0 ? leaderS - lastChaserS : 0;

    // 3) 골인 직전 포커스 (남은 거리 <= 48m)
    if (remaining <= 48.0) {
      this.finishFocusRacerId = leaderId;
      track.sampleInto(totalLen, this.tmpP2, this.tmpT2, this.tmpR2, this.tmpU2);
      if (this.finishSideSign === null) {
        this.finishSideSign = pool.d[leaderId] >= 0 ? 1.0 : -1.0;
      }
      const sideSign = this.finishSideSign;
      const hasCloseChaser = firstChaserId >= 0 && leaderS - pool.s[firstChaserId] <= 26.0;

      let fx = lx, fy = ly, fz = lz;
      if (hasCloseChaser) {
        this.autoShotLabel = `🔥 골인 직전 접전: ${pool.names[leaderId]} vs ${pool.names[firstChaserId]}`;
        const c3 = firstChaserId * 3;
        fx = lx * 0.72 + pool.worldPos[c3] * 0.28;
        fy = ly * 0.72 + pool.worldPos[c3 + 1] * 0.28;
        fz = lz * 0.72 + pool.worldPos[c3 + 2] * 0.28;
      } else {
        this.autoShotLabel = `🔥 골인 직전 포커스: ${pool.names[leaderId]}`;
      }

      if (remaining <= 20.0) {
        const extra = hasCloseChaser ? clamp(spread * 0.14, 0, 4.5) : 0;
        const td = (10.5 + extra) * this.zoomDist;
        const rd = sideSign * (7.2 + extra * 0.5) * this.zoomDist;
        this.desiredEye.set(
          this.tmpP2[0] + this.tmpT2[0] * td + this.tmpR2[0] * rd,
          this.tmpP2[1] + this.tmpT2[1] * td + this.tmpR2[1] * rd + (4.4 + extra * 0.35) * this.zoomDist,
          this.tmpP2[2] + this.tmpT2[2] * td + this.tmpR2[2] * rd,
        );
        this.desiredTarget.set(
          fx * 0.80 + this.tmpP2[0] * 0.20,
          fy * 0.80 + this.tmpP2[1] * 0.20 + 1.1,
          fz * 0.80 + this.tmpP2[2] * 0.20,
        );
        return 6.8;
      } else {
        const yaw = sideSign * 0.68 + this.orbitYaw;
        const cy = Math.cos(yaw), sy = Math.sin(yaw);
        const cdx = this.tmpT[0] * cy + this.tmpR[0] * sy;
        const cdy = this.tmpT[1] * cy + this.tmpR[1] * sy;
        const cdz = this.tmpT[2] * cy + this.tmpR[2] * sy;
        const extra = hasCloseChaser ? clamp(spread * 0.18, 0, 5.5) : 0;
        const d = (11.5 + extra) * this.zoomDist;
        this.desiredEye.set(
          fx + cdx * d,
          fy + cdy * d + (5.2 + extra * 0.3) * this.zoomDist + this.orbitPitch * 6.0,
          fz + cdz * d,
        );
        this.desiredTarget.set(
          fx * 0.86 + this.tmpP2[0] * 0.14,
          fy * 0.86 + this.tmpP2[1] * 0.14 + 1.15,
          fz * 0.86 + this.tmpP2[2] * 0.14,
        );
        return 6.2;
      }
    }

    // 3.5) 대표님 각그랜저 추격 / 납치 유턴 액션 샷!
    const ceoCar = sim.ceoCar;
    if (
      ceoCar &&
      remaining > 36.0 &&
      (ceoCar.phase === 'CHASING' || (ceoCar.phase === 'UTURN' || (ceoCar.phase === 'RETURNING' && ceoCar.abductElapsed < 1.35)))
    ) {
      track.sampleInto(ceoCar.s, this.tmpP2, this.tmpT2, this.tmpR2, this.tmpU2);
      const carX = this.tmpP2[0] + this.tmpR2[0] * ceoCar.d;
      const carY = this.tmpP2[1] + this.tmpR2[1] * ceoCar.d;
      const carZ = this.tmpP2[2] + this.tmpR2[2] * ceoCar.d;

      if (ceoCar.phase === 'CHASING') {
        this.autoShotLabel = '🚘 대표님 각그랜저 추격 중!';
        // 운전석(+X = -R2) 전방 사선에서 촬영하여 각그랜저 전면 + 창문 밖 따봉 대표님이 가장 잘 보이도록 연출!
        const gapToLeader = Math.max(0, leaderS - ceoCar.s);
        const blendLeader = gapToLeader < 34.0 ? (1.0 - gapToLeader / 34.0) * 0.42 : 0.0;
        const tx = carX * (1.0 - blendLeader) + lx * blendLeader;
        const ty = carY * (1.0 - blendLeader) + ly * blendLeader + 1.4;
        const tz = carZ * (1.0 - blendLeader) + lz * blendLeader;

        const yaw = -0.68 + this.orbitYaw; // -R2(운전석 좌측) & +T2(전방) 쪽 카메라
        const cy = Math.cos(yaw);
        const sy = Math.sin(yaw);
        const cdx = this.tmpT2[0] * cy + this.tmpR2[0] * sy;
        const cdy = this.tmpT2[1] * cy + this.tmpR2[1] * sy;
        const cdz = this.tmpT2[2] * cy + this.tmpR2[2] * sy;
        const d = (14.5 + blendLeader * 5.0) * this.zoomDist;

        this.desiredTarget.set(tx, ty, tz);
        this.desiredEye.set(
          tx + cdx * d,
          ty + cdy * d + 5.6 * this.zoomDist + this.orbitPitch * 8.0,
          tz + cdz * d,
        );
        return 6.4;
      } else {
        this.autoShotLabel = '🧈 대표님 납치 완료 · 유턴!';
        const d = 15.0 * this.zoomDist;
        const yaw = -0.55 + this.orbitYaw;
        const cy = Math.cos(yaw);
        const sy = Math.sin(yaw);
        const cdx = this.tmpT2[0] * cy + this.tmpR2[0] * sy;
        const cdy = this.tmpT2[1] * cy + this.tmpR2[1] * sy;
        const cdz = this.tmpT2[2] * cy + this.tmpR2[2] * sy;
        this.desiredTarget.set(carX, carY + 1.3, carZ);
        this.desiredEye.set(
          carX + cdx * d,
          carY + cdy * d + 6.4 * this.zoomDist + this.orbitPitch * 8.0,
          carZ + cdz * d,
        );
        return 5.5;
      }
    }

    // 4) 역주행 자동차 선두권 근접 대치 액션 샷
    let nearCarIdx = -1;
    let bestGap = 999.0;
    for (let i = 0; i < sim.cars.length; i++) {
      const gap = sim.cars[i].s - leaderS;
      if (gap > 2.0 && gap < 44.0 && gap < bestGap) {
        bestGap = gap;
        nearCarIdx = i;
      }
    }
    if (nearCarIdx >= 0) {
      this.autoShotLabel = '🚗 역주행 차량 대치!';
      const car = sim.cars[nearCarIdx];
      track.trackToWorldInto(car.s, car.d, 0.8, this.tmpP2, 0);
      const mx = gcX * 0.62 + this.tmpP2[0] * 0.38;
      const my = gcY * 0.62 + this.tmpP2[1] * 0.38;
      const mz = gcZ * 0.62 + this.tmpP2[2] * 0.38;
      const yaw = 0.78 + this.orbitYaw;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const sdx = -this.tmpT[0] * cy + this.tmpR[0] * sy;
      const sdy = -this.tmpT[1] * cy + this.tmpR[1] * sy;
      const sdz = -this.tmpT[2] * cy + this.tmpR[2] * sy;
      const d = 20.5 * this.zoomDist;
      this.desiredEye.set(mx + sdx * d, my + sdy * d + 10.8 * this.zoomDist + this.orbitPitch * 8.0, mz + sdz * d);
      this.desiredTarget.set(mx, my + 1.2, mz);
      return 5.0;
    }

    // 5) 진척도 + 5.5초 주기 교차 샷
    const shotCycle = Math.floor(this.autoPhaseTime / 5.5) % 3;
    const pct = Math.floor(progress * 100);

    if (progress < 0.13) {
      this.autoShotLabel = `스타트 대열 추격 (${pct}%)`;
      const rearS = Math.max(-track.runupLength, leaderS - clamp(spread * 0.85, 4.0, 14.0));
      track.sampleInto(rearS, this.tmpP2, this.tmpT2, this.tmpR2, this.tmpU2);
      const yaw = Math.sin(this.autoPhaseTime * 0.45) * 0.22 + this.orbitYaw;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const bdx = -this.tmpT2[0] * cy + this.tmpR2[0] * sy;
      const bdy = -this.tmpT2[1] * cy + this.tmpR2[1] * sy;
      const bdz = -this.tmpT2[2] * cy + this.tmpR2[2] * sy;
      const d = (15.5 + spread * 0.25) * this.zoomDist;
      this.desiredTarget.set(gcX * 0.65 + lx * 0.35, gcY * 0.65 + ly * 0.35 + 1.2, gcZ * 0.65 + lz * 0.35);
      this.desiredEye.set(
        this.tmpP2[0] + bdx * d,
        this.tmpP2[1] + bdy * d + 9.5 * this.zoomDist + this.orbitPitch * 10.0,
        this.tmpP2[2] + bdz * d,
      );
      return 4.4;
    }

    if (progress >= 0.38 && progress < 0.54) {
      this.autoShotLabel = `중반 커브 추격 행렬 (${pct}%)`;
      const yaw = -0.62 + Math.sin(this.autoPhaseTime * 0.25) * 0.18 + this.orbitYaw;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const hdx = -this.tmpT[0] * cy + this.tmpR[0] * sy;
      const hdy = -this.tmpT[1] * cy + this.tmpR[1] * sy;
      const hdz = -this.tmpT[2] * cy + this.tmpR[2] * sy;
      const dist = (22.0 + clamp(spread * 0.35, 0, 10.0)) * this.zoomDist;
      this.desiredTarget.set(gcX, gcY + 1.0, gcZ);
      this.desiredEye.set(
        gcX + hdx * dist,
        gcY + 1.0 + hdy * dist + (16.5 + spread * 0.15) * this.zoomDist + this.orbitPitch * 12.0,
        gcZ + hdz * dist,
      );
      return 3.6;
    }

    const phaseTag = progress >= 0.72 ? '막판 스퍼트' : (progress >= 0.54 ? '후반 접전' : '선두권 추격전');

    if (shotCycle === 0) {
      this.autoShotLabel = `${phaseTag} · 추격자 시점 (${pct}%)`;
      const rearS = Math.max(0, leaderS - clamp(spread * 0.80, 5.0, 22.0));
      track.sampleInto(rearS, this.tmpP2, this.tmpT2, this.tmpR2, this.tmpU2);
      const yaw = Math.sin(this.autoPhaseTime * 0.4) * 0.26 + this.orbitYaw;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const bdx = -this.tmpT2[0] * cy + this.tmpR2[0] * sy;
      const bdy = -this.tmpT2[1] * cy + this.tmpR2[1] * sy;
      const bdz = -this.tmpT2[2] * cy + this.tmpR2[2] * sy;
      const d = 14.5 * this.zoomDist;
      this.desiredTarget.set(gcX * 0.55 + lx * 0.45, gcY * 0.55 + ly * 0.45 + 1.25, gcZ * 0.55 + lz * 0.45);
      this.desiredEye.set(
        this.tmpP2[0] + bdx * d,
        this.tmpP2[1] + bdy * d + (7.8 + spread * 0.12) * this.zoomDist + this.orbitPitch * 9.0,
        this.tmpP2[2] + bdz * d,
      );
      return 4.4;
    } else if (shotCycle === 1) {
      this.autoShotLabel = `${phaseTag} · 전면 무리 중계 (${pct}%)`;
      const yaw = 0.48 + Math.sin(this.autoPhaseTime * 0.35) * 0.16 + this.orbitYaw;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const fsx = this.tmpT[0] * cy + this.tmpR[0] * sy;
      const fsy = this.tmpT[1] * cy + this.tmpR[1] * sy;
      const fsz = this.tmpT[2] * cy + this.tmpR[2] * sy;
      const extra = clamp(spread * 0.25, 0, 7.5);
      const d = (14.5 + extra) * this.zoomDist;
      this.desiredTarget.set(gcX, gcY + 1.2, gcZ);
      this.desiredEye.set(
        lx + fsx * d,
        ly + fsy * d + (7.6 + extra * 0.45) * this.zoomDist + this.orbitPitch * 8.0,
        lz + fsz * d,
      );
      return 4.0;
    } else {
      this.autoShotLabel = `${phaseTag} · 측면 접전 샷 (${pct}%)`;
      const sideSign = Math.floor(this.autoPhaseTime / 16.5) % 2 === 0 ? 1.0 : -1.0;
      const yaw = sideSign * 1.18 + this.orbitYaw;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const sdx = -this.tmpT[0] * cy + this.tmpR[0] * sy;
      const sdy = -this.tmpT[1] * cy + this.tmpR[1] * sy;
      const sdz = -this.tmpT[2] * cy + this.tmpR[2] * sy;
      const dist = (16.5 + clamp(spread * 0.40, 0, 10.0)) * this.zoomDist;
      this.desiredTarget.set(gcX, gcY + 1.2, gcZ);
      this.desiredEye.set(
        gcX + sdx * dist,
        gcY + 1.2 + sdy * dist + (8.2 + spread * 0.14) * this.zoomDist + this.orbitPitch * 9.0,
        gcZ + sdz * dist,
      );
      return 4.2;
    }
  }
}
