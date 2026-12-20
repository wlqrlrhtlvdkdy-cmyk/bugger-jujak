import {
  CeoGrandeurCar,
  EliminatedRecord,
  EventLogEntry,
  OncomingCar,
  RACER_FLAG,
  RACER_STATE,
  RaceConfig,
  RacePhase,
  WinnerRecord,
} from '../types';
import { clamp, lerp, SeededRandom, smoothstep } from './math';
import { ParticlePool } from './particlePool';
import { RACER_RADIUS, RacerPool } from './racerPool';
import { computeRequiredRunupLength, DEFAULT_TRACK_HALF_WIDTH, Track } from './track';

const CAR_COLORS: ReadonlyArray<[number, number, number]> = [
  [0.92, 0.22, 0.24], // 스포츠 레드
  [0.20, 0.56, 0.94], // 코발트 블루
  [0.96, 0.76, 0.16], // 택시 옐로우
  [0.62, 0.30, 0.88], // 팬텀 퍼플
  [0.18, 0.78, 0.58], // 민트 터보
  [0.95, 0.44, 0.16], // 호박 오렌지
];

export interface SimulationCallbacks {
  onCarHit?: (racerId: number) => void;
  onCarSpawn?: (car: OncomingCar) => void;
  onCountdownTick?: (tickVal: number) => void;
  onWinner?: (record: WinnerRecord) => void;
  onCeoCarSpawn?: () => void;
  onCeoCarAbduct?: (racerId: number, name: string) => void;
  onRaceFinished?: () => void;
}

function getKoreanSubjectParticle(name: string): '이' | '가' {
  const trimmed = name.trim();
  for (let i = trimmed.length - 1; i >= 0; i--) {
    const code = trimmed.charCodeAt(i);
    // 한글 완성형 음절 (가 ~ 힣)
    if (code >= 0xac00 && code <= 0xd7a3) {
      return (code - 0xac00) % 28 !== 0 ? '이' : '가';
    }
    const ch = trimmed[i];
    if (ch >= '0' && ch <= '9') {
      return '013678'.includes(ch) ? '이' : '가';
    }
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      return 'lmnrLMNR'.includes(ch) ? '이' : '가';
    }
  }
  return '가';
}

/**
 * Zero-GC 고성능 경주 시뮬레이션 엔진
 * - SoA RacerPool + 링 버퍼 ParticlePool
 * - 1D Sweep-and-Prune on `s` axis (100~500명+ O(N) 근사 충돌)
 * - 역주행 자동차 이진 탐색 구간 충돌/회피
 */
export class RaceSimulation {
  readonly config: RaceConfig;
  readonly track: Track;
  readonly racers: RacerPool;
  readonly particles: ParticlePool;
  readonly rng: SeededRandom;

  cars: OncomingCar[] = [];
  ceoCar: CeoGrandeurCar | null = null;
  private ceoCarTriggered = false;
  private readonly ceoTouched: Uint8Array;
  ceoAbductBannerText = '';
  ceoAbductBannerTimer = 0.0;

  winners: WinnerRecord[] = [];
  eliminated: EliminatedRecord[] = [];
  eventLog: EventLogEntry[] = [];

  phase: RacePhase = 'COUNTDOWN';
  countdown = 3.05;
  private lastCountdownNum = 4;
  elapsed = 0.0;
  carSpawnTimer = 5.0;
  private nextCarId = 1;
  carWarningTimer = 0.0;
  winnerBannerText = '';
  winnerBannerTimer = 0.0;
  cameraShake = 0.0;

  // 사전 할당된 Zero-GC 작업 버퍼
  readonly sortedActiveAsc: Int32Array;   // s 오름차순 (Sweep-and-Prune / 이진탐색용)
  activeCount = 0;
  readonly standingsBuffer: Int32Array;   // 전체 순위 인덱스 캐시
  private readonly tmpP = new Float32Array(3);
  private readonly tmpT = new Float32Array(3);
  private readonly tmpR = new Float32Array(3);
  private readonly tmpU = new Float32Array(3);

  // 통계용
  aliveCount = 0;
  lastSimCpuMs = 0;

  callbacks: SimulationCallbacks;

  constructor(config: RaceConfig, callbacks: SimulationCallbacks = {}, rngSeed?: number) {
    this.config = config;
    this.callbacks = callbacks;
    this.rng = new SeededRandom(rngSeed);

    const n = config.participants.length;
    const targetLength = Math.max(250.0, config.targetDuration * 10.0);
    const halfWidth = DEFAULT_TRACK_HALF_WIDTH;
    const runupLen = computeRequiredRunupLength(n, halfWidth);

    this.track = new Track(targetLength, halfWidth, runupLen, config.trackSeed);
    this.racers = new RacerPool(config.participants);
    this.particles = new ParticlePool(2048);

    this.sortedActiveAsc = new Int32Array(n);
    this.standingsBuffer = new Int32Array(n);
    this.ceoTouched = new Uint8Array(n);

    this.racers.initGrid(this.track, config.avatarMode, this.rng);
    for (let i = 0; i < n; i++) {
      this.sortedActiveAsc[i] = i;
      this.standingsBuffer[i] = i;
    }
    this.activeCount = n;
    this.aliveCount = n;
  }

  addEvent(text: string, color = '#f5f5fa'): void {
    this.eventLog.push({ text, color, time: this.elapsed });
    if (this.eventLog.length > 10) {
      this.eventLog.shift();
    }
  }

  step(rawDt: number): void {
    const tStart = performance.now();
    const dt = Math.min(rawDt, 0.05);

    if (this.carWarningTimer > 0) this.carWarningTimer = Math.max(0, this.carWarningTimer - dt);
    if (this.winnerBannerTimer > 0) this.winnerBannerTimer = Math.max(0, this.winnerBannerTimer - dt);
    if (this.ceoAbductBannerTimer > 0) this.ceoAbductBannerTimer = Math.max(0, this.ceoAbductBannerTimer - dt);
    if (this.cameraShake > 0) this.cameraShake = Math.max(0, this.cameraShake - dt * 2.5);

    this.particles.update(dt);

    const pool = this.racers;
    const n = pool.count;

    if (this.phase === 'COUNTDOWN') {
      this.countdown -= dt;
      for (let i = 0; i < n; i++) {
        pool.runPhase[i] += dt * 4.5;
        this.track.trackToWorldInto(pool.s[i], pool.d[i], pool.h[i], pool.worldPos, i * 3);
      }
      if (this.countdown <= 0) {
        this.phase = 'RACING';
        this.lastCountdownNum = 0;
        this.callbacks.onCountdownTick?.(0);
        this.addEvent('🏁 경주 시작! 참가자들이 달려갑니다!', '#8cf5a5');
      } else {
        const curNum = Math.ceil(this.countdown);
        if (curNum >= 1 && curNum <= 3 && curNum < this.lastCountdownNum) {
          this.lastCountdownNum = curNum;
          this.callbacks.onCountdownTick?.(curNum);
        }
      }
      this.lastSimCpuMs = performance.now() - tStart;
      return;
    }

    if (this.phase === 'FINISHED') {
      for (let i = 0; i < n; i++) {
        const st = pool.state[i];
        if (st === RACER_STATE.FINISHED) {
          pool.runPhase[i] += dt * 6.5;
        } else if (st === RACER_STATE.ELIMINATED) {
          this.updateEliminatedRacer(i, dt);
        }
      }
      this.updateCarsMoveOnly(dt);
      this.updateCeoGrandeurMoveOnly(dt);
      this.lastSimCpuMs = performance.now() - tStart;
      return;
    }

    // ---- RACING ----
    this.elapsed += dt;

    // 1. 역주행 자동차 스폰 & 이동
    this.updateCars(dt);

    // 2. 참가자 이동 / 비행 / 실격 물리 업데이트
    for (let i = 0; i < n; i++) {
      this.updateRacer(i, dt);
    }

    // 3. 활성 주자 s 오름차순 정렬 (Insertion Sort, 거의 O(N))
    this.rebuildSortedActive();

    // 4. 1D Sweep-and-Prune 플레이어 간 충돌
    this.resolvePlayerCollisions();

    // 5. 역주행 자동차 vs 참가자 이진 탐색 충돌
    this.resolveCarCollisions();

    // 5.5. 대표님 각그랜저 중간 도달 트리거 & 추격/납치/유턴 업데이트
    this.updateCeoGrandeur(dt);

    // 6. 완주 및 종료 판정
    this.checkFinishAndEnd();

    this.lastSimCpuMs = performance.now() - tStart;
  }

  private updateCarsMoveOnly(dt: number): void {
    let write = 0;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      c.s -= c.speed * dt;
      c.wheelAngle += c.speed * dt * 110.0;
      c.sirenPhase += dt * 12.0;
      if (c.s >= -this.track.runupLength - 18.0) {
        this.cars[write++] = c;
      } else {
        c.alive = false;
      }
    }
    this.cars.length = write;
  }

  private updateCars(dt: number): void {
    this.carSpawnTimer -= dt;
    if (this.carSpawnTimer <= 0) {
      this.spawnOncomingCar();
      if (this.config.carFrequency === 'low') {
        this.carSpawnTimer = this.rng.uniform(11.0, 16.0);
      } else if (this.config.carFrequency === 'high') {
        this.carSpawnTimer = this.rng.uniform(4.0, 6.5);
      } else {
        this.carSpawnTimer = this.rng.uniform(7.2, 11.2);
      }
    }
    this.updateCarsMoveOnly(dt);
  }

  private spawnOncomingCar(): void {
    // 현재 달리는 중인 참가자 s 기준 선두/중위권 선택
    const pool = this.racers;
    const ac = this.activeCount;
    if (ac === 0) return;

    // sortedActiveAsc는 오름차순이므로 마지막이 선두!
    const leaderId = this.sortedActiveAsc[ac - 1];
    const midId = this.sortedActiveAsc[ac >> 1];
    const focusId = this.rng.next() < 0.72 ? leaderId : midId;
    const focusS = pool.s[focusId];

    const spawnS = Math.min(this.track.totalLength - 6.0, focusS + this.rng.uniform(78.0, 108.0));
    if (spawnS - focusS < 28.0) return;

    const hw = this.track.halfWidth - 1.85;
    let spawnD: number;
    if (this.rng.next() < 0.25) {
      const topK = Math.min(6, ac);
      const pickIdx = ac - 1 - this.rng.randInt(0, topK);
      const targetId = this.sortedActiveAsc[pickIdx];
      spawnD = clamp(pool.d[targetId] + this.rng.uniform(-2.6, 2.6), -hw, hw);
    } else {
      spawnD = this.rng.uniform(-hw, hw);
    }

    const car: OncomingCar = {
      carId: this.nextCarId++,
      s: spawnS,
      d: spawnD,
      speed: this.rng.uniform(28.0, 38.0),
      color: this.rng.choice(CAR_COLORS),
      halfLen: 2.45,
      halfWid: 1.25,
      wheelAngle: 0,
      alive: true,
      sirenPhase: 0,
    };
    this.cars.push(car);
    this.carWarningTimer = 2.2;
    this.callbacks.onCarSpawn?.(car);
    this.addEvent('🚗 빵빵! 트랙 전방에 역주행 자동차 출현!', '#ffc35a');
  }

  private updateRacer(i: number, dt: number): void {
    const pool = this.racers;
    if (pool.bonkTimer[i] > 0) pool.bonkTimer[i] = Math.max(0, pool.bonkTimer[i] - dt);
    if (pool.carHitCooldown[i] > 0) pool.carHitCooldown[i] = Math.max(0, pool.carHitCooldown[i] - dt);
    if (pool.recentEventTimer[i] > 0) pool.recentEventTimer[i] = Math.max(0, pool.recentEventTimer[i] - dt);
    pool.squash[i] = lerp(pool.squash[i], 1.0, Math.min(1.0, dt * 10.0));

    const st = pool.state[i];
    const i3 = i * 3;
    const minS = -this.track.runupLength + 0.5;

    if (st === RACER_STATE.FINISHED) {
      pool.runPhase[i] += dt * 6.5;
      this.track.trackToWorldInto(pool.s[i], pool.d[i], pool.h[i], pool.worldPos, i3);
      return;
    }

    if (st === RACER_STATE.ELIMINATED) {
      this.updateEliminatedRacer(i, dt);
      return;
    }

    if (st === RACER_STATE.FLYING) {
      pool.s[i] += pool.vs[i] * dt;
      pool.d[i] += pool.vd[i] * dt;
      pool.h[i] += pool.vh[i] * dt;
      pool.vh[i] -= 28.0 * dt;

      pool.rot[i3] += pool.spin[i3] * dt;
      pool.rot[i3 + 1] += pool.spin[i3 + 1] * dt;
      pool.rot[i3 + 2] += pool.spin[i3 + 2] * dt;
      pool.runPhase[i] += dt * 14.0;

      // ★ 자동차에 맞아 날아가 트랙 경계 도달 시 50% 실격 / 50% 복귀! ★
      const limitD = this.track.halfWidth - 0.15;
      if (Math.abs(pool.d[i]) >= limitD) {
        const flags = pool.flags[i];
        const launched = (flags & RACER_FLAG.LAUNCHED_BY_CAR) !== 0;
        const checked = (flags & RACER_FLAG.BOUNDARY_CHECKED) !== 0;

        if (launched && !checked) {
          pool.flags[i] = flags | RACER_FLAG.BOUNDARY_CHECKED;
          if (this.rng.next() < 0.5) {
            this.eliminateRacerOutOfTrack(i);
            return;
          } else {
            const sign = pool.d[i] > 0 ? 1.0 : -1.0;
            pool.d[i] = sign * (this.track.halfWidth - RACER_RADIUS);
            pool.vd[i] = -sign * Math.max(5.5, Math.abs(pool.vd[i]) * 0.45);
            pool.vh[i] = Math.max(pool.vh[i], 4.8);
            pool.flags[i] &= ~RACER_FLAG.LAUNCHED_BY_CAR;
            pool.squash[i] = 0.72;
            pool.recentEventTimer[i] = 2.4;
            this.track.trackToWorldInto(pool.s[i], pool.d[i], pool.h[i] + 0.6, this.tmpP, 0);
            this.particles.spawn(this.tmpP[0], this.tmpP[1], this.tmpP[2], 0.35, 0.85, 1.0, 14, 7.5, this.rng);
            this.addEvent(`🛡️ ${pool.names[i]} 아슬아슬 트랙 안으로 고정 복귀!`, '#78e1ff');
          }
        } else {
          const sign = pool.d[i] > 0 ? 1.0 : -1.0;
          pool.d[i] = sign * (this.track.halfWidth - RACER_RADIUS);
          pool.vd[i] = -pool.vd[i] * 0.48;
        }
      }

      if (pool.s[i] < minS) {
        pool.s[i] = minS;
        pool.vs[i] = Math.abs(pool.vs[i]) * 0.4;
      }

      if (pool.h[i] <= 0) {
        pool.h[i] = 0;
        if (Math.abs(pool.vh[i]) > 5.0) {
          pool.vh[i] = -pool.vh[i] * 0.34;
          pool.vs[i] *= 0.65;
          pool.vd[i] *= 0.72;
          pool.squash[i] = 0.70;
        } else {
          pool.vh[i] = 0;
          pool.rot[i3] = 0; pool.rot[i3 + 1] = 0; pool.rot[i3 + 2] = 0;
          pool.flags[i] = 0;
          pool.state[i] = RACER_STATE.RECOVERING;
          pool.recoverTimer[i] = 0.55;
        }
      }

      this.track.trackToWorldInto(pool.s[i], pool.d[i], pool.h[i], pool.worldPos, i3);
      return;
    }

    if (st === RACER_STATE.RECOVERING) {
      pool.recoverTimer[i] -= dt;
      const damp = Math.max(0, 1.0 - dt * 5.0);
      pool.vs[i] *= damp;
      pool.vd[i] *= damp;
      pool.s[i] = Math.max(minS, pool.s[i] + pool.vs[i] * dt);
      const maxD = this.track.halfWidth - RACER_RADIUS;
      pool.d[i] = clamp(pool.d[i] + pool.vd[i] * dt, -maxD, maxD);
      pool.runPhase[i] += dt * 4.0;
      if (pool.recoverTimer[i] <= 0) {
        pool.state[i] = RACER_STATE.RUNNING;
      }
      this.track.trackToWorldInto(pool.s[i], pool.d[i], pool.h[i], pool.worldPos, i3);
      return;
    }

    // ---- RUNNING ----
    pool.multTimer[i] -= dt;
    if (pool.multTimer[i] <= 0) {
      pool.speedMult[i] = this.rng.uniform(0.80, 1.26);
      pool.multTimer[i] = this.rng.uniform(1.4, 3.2);
    }

    pool.laneTimer[i] -= dt;
    if (pool.laneTimer[i] <= 0) {
      const hw = this.track.halfWidth - 1.4;
      pool.targetD[i] = clamp(pool.d[i] + this.rng.uniform(-4.5, 4.5), -hw, hw);
      pool.laneTimer[i] = this.rng.uniform(1.2, 3.2);
    }

    // 역주행 차 어설픈 회피 반응
    let dodgeSteer = 0.0;
    const rs = pool.s[i];
    const rd = pool.d[i];
    const cars = this.cars;
    for (let c = 0; c < cars.length; c++) {
      const car = cars[c];
      const ahead = car.s - rs;
      if (ahead > 2.0 && ahead < 16.0 && Math.abs(car.d - rd) < 2.2) {
        let dodgeDir = rd >= car.d ? 1.0 : -1.0;
        if (Math.abs(rd + dodgeDir * 2.5) > this.track.halfWidth - 1.0) {
          dodgeDir = -dodgeDir;
        }
        dodgeSteer = dodgeDir * 2.4;
        break;
      }
    }

    const desiredVs = pool.baseSpeed[i] * pool.speedMult[i];
    pool.vs[i] = lerp(pool.vs[i], desiredVs, Math.min(1.0, dt * 3.8));

    const steer = clamp((pool.targetD[i] - rd) * 1.4 + dodgeSteer, -4.2, 4.2);
    if (pool.bonkTimer[i] > 0) {
      pool.vd[i] *= Math.max(0, 1.0 - dt * 2.4);
    } else {
      pool.vd[i] = lerp(pool.vd[i], steer, Math.min(1.0, dt * 3.5));
    }

    pool.s[i] += pool.vs[i] * dt;
    pool.d[i] += pool.vd[i] * dt;

    if (pool.h[i] > 0 || pool.vh[i] > 0) {
      pool.h[i] += pool.vh[i] * dt;
      pool.vh[i] -= 28.0 * dt;
      if (pool.h[i] <= 0) {
        pool.h[i] = 0;
        pool.vh[i] = 0;
        pool.squash[i] = 0.82;
      }
    }

    const maxD = this.track.halfWidth - RACER_RADIUS;
    if (Math.abs(pool.d[i]) > maxD) {
      const sign = pool.d[i] > 0 ? 1.0 : -1.0;
      pool.d[i] = sign * maxD;
      pool.vd[i] = -sign * Math.abs(pool.vd[i]) * 0.55;
    }

    pool.runPhase[i] += dt * Math.max(3.5, pool.vs[i] * 1.25);
    this.track.trackToWorldInto(pool.s[i], pool.d[i], pool.h[i], pool.worldPos, i3);
  }

  private eliminateRacerOutOfTrack(i: number): void {
    const pool = this.racers;
    const i3 = i * 3;
    pool.state[i] = RACER_STATE.ELIMINATED;
    pool.eliminatedTime[i] = this.elapsed;
    pool.recentEventTimer[i] = 3.0;
    this.eliminated.push({
      racerId: i,
      name: pool.names[i],
      eliminatedTime: this.elapsed,
      s: pool.s[i],
    });

    this.track.sampleInto(pool.s[i], this.tmpP, this.tmpT, this.tmpR, this.tmpU);
    const rd = pool.d[i];
    const rh = pool.h[i];
    const wx = this.tmpP[0] + this.tmpR[0] * rd + this.tmpU[0] * rh;
    const wy = this.tmpP[1] + this.tmpR[1] * rd + this.tmpU[1] * rh;
    const wz = this.tmpP[2] + this.tmpR[2] * rd + this.tmpU[2] * rh;
    pool.worldPos[i3] = wx;
    pool.worldPos[i3 + 1] = wy;
    pool.worldPos[i3 + 2] = wz;

    const outSign = rd >= 0 ? 1.0 : -1.0;
    const outVd = outSign * Math.max(16.0, Math.abs(pool.vd[i]) * 1.20);
    const vsScaled = pool.vs[i] * 0.85;
    const vhOut = Math.max(8.5, pool.vh[i] + 4.5);

    pool.worldVel[i3] = this.tmpT[0] * vsScaled + this.tmpR[0] * outVd + this.tmpU[0] * vhOut;
    pool.worldVel[i3 + 1] = this.tmpT[1] * vsScaled + this.tmpR[1] * outVd + this.tmpU[1] * vhOut;
    pool.worldVel[i3 + 2] = this.tmpT[2] * vsScaled + this.tmpR[2] * outVd + this.tmpU[2] * vhOut;

    pool.spin[i3] = this.rng.uniform(360, 620);
    pool.spin[i3 + 1] = this.rng.uniform(-480, 480);
    pool.spin[i3 + 2] = this.rng.uniform(320, 560);

    this.particles.spawn(wx, wy + 0.8, wz, 1.0, 0.24, 0.24, 22, 11.0, this.rng);
    this.cameraShake = Math.min(0.65, Math.max(this.cameraShake, 0.45));
    this.addEvent(`💥 ${pool.names[i]} 트랙 밖으로 튕겨나가 실격!`, '#ff6e73');
  }

  private updateEliminatedRacer(i: number, dt: number): void {
    const pool = this.racers;
    if ((pool.flags[i] & RACER_FLAG.ABDUCTED_BY_CEO) !== 0) {
      return;
    }
    const i3 = i * 3;
    pool.worldPos[i3] += pool.worldVel[i3] * dt;
    pool.worldPos[i3 + 1] += pool.worldVel[i3 + 1] * dt;
    pool.worldPos[i3 + 2] += pool.worldVel[i3 + 2] * dt;
    pool.worldVel[i3 + 1] -= 26.0 * dt;

    pool.rot[i3] += pool.spin[i3] * dt;
    pool.rot[i3 + 1] += pool.spin[i3 + 1] * dt;
    pool.rot[i3 + 2] += pool.spin[i3 + 2] * dt;
    pool.runPhase[i] += dt * 10.0;

    const groundY = this.track.getGroundHeight(pool.worldPos[i3], pool.worldPos[i3 + 2]) + 0.18;
    if (pool.worldPos[i3 + 1] < groundY) {
      pool.worldPos[i3 + 1] = groundY;
      if (Math.abs(pool.worldVel[i3 + 1]) > 2.5) {
        pool.worldVel[i3 + 1] = -pool.worldVel[i3 + 1] * 0.42;
        pool.worldVel[i3] *= 0.72;
        pool.worldVel[i3 + 2] *= 0.72;
        pool.spin[i3] *= 0.7;
        pool.spin[i3 + 2] *= 0.7;
      } else {
        const damp = Math.max(0, 1.0 - dt * 4.0);
        pool.worldVel[i3] *= damp;
        pool.worldVel[i3 + 1] *= damp;
        pool.worldVel[i3 + 2] *= damp;
        pool.spin[i3] *= damp;
        pool.spin[i3 + 1] *= damp;
        pool.spin[i3 + 2] *= damp;
      }
    }
  }

  /**
   * 활성 주자를 s 오름차순으로 정렬 (Insertion Sort: 이전 순서 활용 시 거의 O(N))
   */
  private rebuildSortedActive(): void {
    const pool = this.racers;
    const arr = this.sortedActiveAsc;
    const state = pool.state;
    const sArr = pool.s;
    const n = pool.count;

    // 기존 순서를 유지하며 비활성 제거 + 신규 활성 확인
    let count = 0;
    for (let i = 0; i < n; i++) {
      const st = state[i];
      if (st === RACER_STATE.RUNNING || st === RACER_STATE.RECOVERING || st === RACER_STATE.FLYING) {
        arr[count++] = i;
      }
    }
    this.activeCount = count;
    this.aliveCount = count;

    // Insertion sort ascending by s
    for (let i = 1; i < count; i++) {
      const key = arr[i];
      const keyS = sArr[key];
      let j = i - 1;
      while (j >= 0 && sArr[arr[j]] > keyS) {
        arr[j + 1] = arr[j];
        j--;
      }
      arr[j + 1] = key;
    }
  }

  /**
   * 1D Sweep-and-Prune 플레이어 간 충돌 (100~500명 O(N) 근사)
   */
  private resolvePlayerCollisions(): void {
    const pool = this.racers;
    const arr = this.sortedActiveAsc;
    const count = this.activeCount;
    const state = pool.state;
    const sArr = pool.s;
    const dArr = pool.d;
    const hArr = pool.h;
    const minDist = RACER_RADIUS * 2.0;
    const minDistSq = minDist * minDist;
    const minS = -this.track.runupLength + 0.5;
    let particleBudget = 18; // 대규모 군집 동시 충돌 시 파티클 스팸 캡핑

    for (let i = 0; i < count; i++) {
      const a = arr[i];
      const stA = state[a];
      if (stA !== RACER_STATE.RUNNING && stA !== RACER_STATE.RECOVERING) continue;
      const sa = sArr[a];
      const da = dArr[a];
      const ha = hArr[a];

      for (let j = i + 1; j < count; j++) {
        const b = arr[j];
        const ds = sArr[b] - sa;
        if (ds >= minDist) break; // s축 정렬 조기 탈출!

        const stB = state[b];
        if (stB !== RACER_STATE.RUNNING && stB !== RACER_STATE.RECOVERING) continue;
        if (Math.abs(ha - hArr[b]) > 1.3) continue;

        const dd = dArr[b] - da;
        const distSq = ds * ds + dd * dd;
        if (distSq < minDistSq) {
          const dist = Math.sqrt(distSq);
          let ns: number, nd: number;
          if (dist < 1e-4) {
            ns = 0.0; nd = 1.0;
          } else {
            ns = ds / dist; nd = dd / dist;
          }

          const overlap = (minDist - dist) * 0.55;
          sArr[a] = Math.max(minS, sArr[a] - ns * overlap);
          sArr[b] = Math.max(minS, sArr[b] + ns * overlap);
          dArr[a] -= nd * overlap;
          dArr[b] += nd * overlap;

          let sideSign = nd >= 0 ? 1.0 : -1.0;
          if (Math.abs(nd) < 0.25) {
            sideSign = (a + b) % 2 === 0 ? 1.0 : -1.0;
          }
          const lateralImpulse = this.rng.uniform(5.8, 8.2);
          pool.vd[a] = -sideSign * lateralImpulse;
          pool.vd[b] = sideSign * lateralImpulse;

          pool.vs[a] -= ns * 1.6;
          pool.vs[b] += ns * 1.6;
          pool.vh[a] = Math.max(pool.vh[a], 2.8);
          pool.vh[b] = Math.max(pool.vh[b], 2.8);
          pool.bonkTimer[a] = 0.42;
          pool.bonkTimer[b] = 0.42;
          pool.squash[a] = 0.78;
          pool.squash[b] = 0.78;

          if (particleBudget > 0) {
            particleBudget--;
            const a3 = a * 3;
            const b3 = b * 3;
            const mx = (pool.worldPos[a3] + pool.worldPos[b3]) * 0.5;
            const my = (pool.worldPos[a3 + 1] + pool.worldPos[b3 + 1]) * 0.5 + 0.9;
            const mz = (pool.worldPos[a3 + 2] + pool.worldPos[b3 + 2]) * 0.5;
            this.particles.spawn(mx, my, mz, 1.0, 0.92, 0.42, 4, 4.2, this.rng);
          }
        }
      }
    }
  }

  /**
   * 이진 탐색으로 자동차 주변 s 범위만 검사하여 역주행 충돌 해소
   */
  private resolveCarCollisions(): void {
    const pool = this.racers;
    const arr = this.sortedActiveAsc;
    const count = this.activeCount;
    if (count === 0 || this.cars.length === 0) return;

    const sArr = pool.s;
    const state = pool.state;

    for (let c = 0; c < this.cars.length; c++) {
      const car = this.cars[c];
      const rangeS = car.halfLen + RACER_RADIUS;
      const rangeD = car.halfWid + RACER_RADIUS;
      const lowS = car.s - rangeS;
      const highS = car.s + rangeS;

      // Binary search lower bound for lowS
      let lo = 0, hi = count;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (sArr[arr[mid]] < lowS) lo = mid + 1;
        else hi = mid;
      }

      for (let k = lo; k < count; k++) {
        const i = arr[k];
        const rs = sArr[i];
        if (rs > highS) break;

        const st = state[i];
        if (st !== RACER_STATE.RUNNING && st !== RACER_STATE.RECOVERING) continue;
        if (pool.carHitCooldown[i] > 0 || pool.h[i] > 2.3) continue;

        const ds = rs - car.s;
        const dd = pool.d[i] - car.d;
        if (Math.abs(ds) < rangeS && Math.abs(dd) < rangeD) {
          let dirD: number, dirS: number;
          if (Math.abs(dd) < 0.35) {
            const sideSign = dd > 0 || (Math.abs(dd) < 0.05 && this.rng.next() < 0.5) ? 1.0 : -1.0;
            dirD = sideSign * 0.92;
            dirS = -0.39;
          } else {
            const inv = 1.0 / Math.hypot(ds * 0.55, dd);
            dirD = dd * inv;
            dirS = ds * 0.55 * inv;
            if (Math.abs(dirD) < 0.65) {
              dirD = dd >= 0 ? 0.78 : -0.78;
            }
          }

          const launchLat = this.rng.uniform(21.0, 30.0);
          pool.vd[i] = dirD >= 0 ? launchLat : -launchLat;
          pool.vs[i] = -this.rng.uniform(11.0, 17.5) + dirS * 6.0;
          pool.vh[i] = this.rng.uniform(11.5, 16.0);

          pool.state[i] = RACER_STATE.FLYING;
          pool.flags[i] = RACER_FLAG.LAUNCHED_BY_CAR;
          pool.carHitCooldown[i] = 1.6;
          pool.bonkTimer[i] = 1.5;
          pool.squash[i] = 0.66;
          pool.recentEventTimer[i] = 2.8;

          const i3 = i * 3;
          pool.spin[i3] = this.rng.uniform(380, 680);
          pool.spin[i3 + 1] = this.rng.uniform(-540, 540);
          const spinZMag = this.rng.uniform(420, 660);
          pool.spin[i3 + 2] = dirD >= 0 ? -spinZMag : spinZMag;

          this.track.trackToWorldInto(rs, pool.d[i], pool.h[i] + 1.0, this.tmpP, 0);
          this.particles.spawn(this.tmpP[0], this.tmpP[1], this.tmpP[2], 1.0, 0.58, 0.16, 18, 11.0, this.rng);
          this.cameraShake = Math.min(0.65, Math.max(this.cameraShake, 0.35));
          this.callbacks.onCarHit?.(i);
          this.addEvent(`💨 ${pool.names[i]} 뿅! 역주행 차에 치여 날아갑니다!`, '#ffb266');
        }
      }
    }
  }

  private checkFinishAndEnd(): void {
    const pool = this.racers;
    const totalLen = this.track.totalLength;

    // 선두 쪽(sortedActiveAsc 끝부분)부터 체크하면 더 빠름
    for (let k = this.activeCount - 1; k >= 0; k--) {
      const i = this.sortedActiveAsc[k];
      if (pool.s[i] < totalLen) break;

      const st = pool.state[i];
      if (st !== RACER_STATE.RUNNING && st !== RACER_STATE.RECOVERING && st !== RACER_STATE.FLYING) continue;

      pool.s[i] = totalLen + 1.5 + this.winners.length * 0.35;
      pool.h[i] = 0;
      pool.vs[i] = 0; pool.vd[i] = 0; pool.vh[i] = 0;
      pool.rot[i * 3] = 0; pool.rot[i * 3 + 1] = 0; pool.rot[i * 3 + 2] = 0;
      pool.state[i] = RACER_STATE.FINISHED;
      const rank = this.winners.length + 1;
      pool.finishRank[i] = rank;
      pool.finishTime[i] = this.elapsed;
      pool.recentEventTimer[i] = 4.0;

      const rec: WinnerRecord = {
        racerId: i,
        name: pool.names[i],
        rank,
        finishTime: this.elapsed,
        avatarType: pool.avatarTypes[i],
        accentHex: pool.accentHexes[i],
      };
      this.winners.push(rec);
      this.callbacks.onWinner?.(rec);

      this.track.trackToWorldInto(pool.s[i], pool.d[i], 1.5, this.tmpP, 0);
      this.particles.spawn(this.tmpP[0], this.tmpP[1], this.tmpP[2], 1.0, 0.86, 0.22, 30, 10.5, this.rng);
      this.winnerBannerText = `🎉 ${rank}등 당첨! ${rec.name} (${rec.finishTime.toFixed(2)}초)`;
      this.winnerBannerTimer = 3.2;
      this.addEvent(`🏆 ${rank}등 당첨: ${rec.name} (${rec.finishTime.toFixed(2)}초)`, '#ffe45f');
    }

    // 남은 주자 카운트 재계산
    let remaining = 0;
    for (let i = 0; i < pool.count; i++) {
      const st = pool.state[i];
      if (st === RACER_STATE.RUNNING || st === RACER_STATE.RECOVERING || st === RACER_STATE.FLYING) {
        remaining++;
      }
    }
    this.aliveCount = remaining;

    if (this.winners.length >= this.config.winnerCount || remaining === 0) {
      this.phase = 'FINISHED';
      if (this.ceoCar && this.ceoCar.phase === 'CHASING') {
        this.beginCeoUturn(this.ceoCar);
      }
      this.callbacks.onRaceFinished?.();
      if (this.winners.length >= this.config.winnerCount) {
        this.addEvent(`🎊 추첨 완료! 선착순 ${this.winners.length}명 당첨 확정!`, '#96ffaf');
      } else {
        this.addEvent(`⚠️ 생존 주자 없음! 당첨자 ${this.winners.length}명으로 종료`, '#ffa078');
      }
    }
  }

  get isCeoSearching(): boolean {
    return this.ceoCar !== null && this.ceoCar.phase === 'CHASING';
  }

  private spawnCeoGrandeur(): void {
    const n = Math.max(1, this.activeCount);
    // 참가자 n명(비-1등 n-1명 + 1등 1명) 모두 닿았을 때 1등에게 도달할 확률이 정확히 20%가 되는 확률 p
    // (1 - p)^(n - 1) = 0.20 => p = 1 - 0.20^(1 / (n - 1))
    const elimProbPerTouch = n <= 1 ? 1.0 : 1.0 - Math.pow(0.20, 1.0 / (n - 1));
    const speed = clamp(this.track.totalLength / 14.5 + 11.5, 38.0, 68.0);

    this.ceoTouched.fill(0);
    this.ceoCar = {
      phase: 'CHASING',
      s: -2.0,
      d: 0.0,
      speed,
      vs: speed,
      vd: 0.0,
      yawOffset: 0.0,
      uturnStartYaw: 0.0,
      uturnTargetYaw: Math.PI,
      uturnProgress: 0.0,
      zigzagPhase: this.rng.uniform(0, Math.PI * 2),
      wheelAngle: 0.0,
      posePhase: 0.0,
      halfLen: 2.85,
      halfWid: 1.32,
      elimProbPerTouch,
      victimRacerId: null,
      victimName: '',
      spawnElapsed: 0.0,
      abductElapsed: 0.0,
    };

    this.callbacks.onCeoCarSpawn?.();
    this.addEvent('🚘 각그랜저 출격! 대표님이 버터로 납치해갈 대상을 탐색 중...', '#ffe066');
  }

  private beginCeoUturn(car: CeoGrandeurCar): void {
    car.phase = 'UTURN';
    car.abductElapsed = 0.0;
    car.uturnStartYaw = car.yawOffset;
    car.uturnTargetYaw = car.yawOffset >= 0 ? Math.PI : -Math.PI;
    car.uturnProgress = 0.0;
  }

  private abductRacerByCeo(racerId: number): void {
    const car = this.ceoCar;
    if (!car) return;

    const pool = this.racers;
    const i3 = racerId * 3;
    const wx = pool.worldPos[i3];
    const wy = pool.worldPos[i3 + 1];
    const wz = pool.worldPos[i3 + 2];

    pool.state[racerId] = RACER_STATE.ELIMINATED;
    pool.flags[racerId] |= RACER_FLAG.ABDUCTED_BY_CEO;
    pool.eliminatedTime[racerId] = this.elapsed;
    pool.recentEventTimer[racerId] = 0;
    pool.vs[racerId] = 0;
    pool.vd[racerId] = 0;
    pool.vh[racerId] = 0;

    const victimName = pool.names[racerId];
    this.eliminated.push({
      racerId,
      name: victimName,
      eliminatedTime: this.elapsed,
      s: pool.s[racerId],
      reason: 'abducted',
    });

    // 버터 색 파티클 폭발
    this.particles.spawn(wx, wy + 1.0, wz, 1.0, 0.88, 0.28, 32, 12.0, this.rng);
    this.particles.spawn(wx, wy + 1.2, wz, 1.0, 0.98, 0.72, 16, 8.5, this.rng);
    this.cameraShake = Math.min(0.70, Math.max(this.cameraShake, 0.52));

    const particle = getKoreanSubjectParticle(victimName);
    const msg = `${victimName}${particle} 납치되어 버터가 되었습니다!`;
    this.ceoAbductBannerText = msg;
    this.ceoAbductBannerTimer = 5.0;
    this.addEvent(`🧈 ${msg}`, '#ffe45e');

    car.victimRacerId = racerId;
    car.victimName = victimName;
    this.beginCeoUturn(car);
    this.callbacks.onCeoCarAbduct?.(racerId, victimName);
  }

  private updateCeoGrandeurMoveOnly(dt: number): void {
    const car = this.ceoCar;
    if (!car || car.phase === 'IDLE' || car.phase === 'DONE') return;

    car.posePhase += dt * 7.5;

    if (car.phase === 'UTURN') {
      car.abductElapsed += dt;
      car.uturnProgress = Math.min(1.0, car.uturnProgress + dt / 0.65);
      const t = smoothstep(car.uturnProgress);
      car.yawOffset = lerp(car.uturnStartYaw, car.uturnTargetYaw, t);
      // 유턴 감속 + 짧은 호 궤적
      const turnDir = car.uturnTargetYaw >= 0 ? -1.0 : 1.0;
      const maxD = this.track.halfWidth - 1.5;
      car.d = clamp(car.d + turnDir * Math.sin(t * Math.PI) * 5.2 * dt, -maxD, maxD);
      car.s += Math.cos(car.yawOffset) * 10.0 * dt;
      car.wheelAngle += 18.0 * dt * 110.0;

      if (this.rng.next() < 0.65) {
        this.track.trackToWorldInto(car.s, car.d, 0.25, this.tmpP, 0);
        this.particles.spawn(this.tmpP[0], this.tmpP[1], this.tmpP[2], 0.88, 0.88, 0.90, 2, 4.0, this.rng);
      }

      if (car.uturnProgress >= 1.0) {
        car.phase = 'RETURNING';
        car.yawOffset = Math.PI;
      }
      return;
    }

    if (car.phase === 'RETURNING') {
      car.abductElapsed += dt;
      const retSpeed = car.speed * 1.12;
      car.vs = -retSpeed;
      const targetD = 0.0;
      car.vd = clamp((targetD - car.d) * 3.0, -8.0, 8.0);
      car.s += car.vs * dt;
      car.d += car.vd * dt;
      const desiredYaw = Math.PI + Math.atan2(car.vd, retSpeed);
      car.yawOffset = lerp(car.yawOffset, desiredYaw, Math.min(1.0, dt * 8.0));
      car.wheelAngle += Math.hypot(car.vs, car.vd) * dt * 110.0;

      const despawnS = -this.track.runupLength - 18.0;
      if (car.s <= despawnS) {
        car.phase = 'DONE';
      }
    }
  }

  private updateCeoGrandeur(dt: number): void {
    // 1. 누군가 처음으로 트랙 중간(50%) 도달 시 각그랜저 출발!
    if (!this.ceoCarTriggered && this.activeCount > 0) {
      const leaderId = this.sortedActiveAsc[this.activeCount - 1];
      if (this.racers.s[leaderId] >= this.track.totalLength * 0.5) {
        this.ceoCarTriggered = true;
        this.spawnCeoGrandeur();
      }
    }

    const car = this.ceoCar;
    if (!car || car.phase === 'IDLE' || car.phase === 'DONE') return;

    if (car.phase !== 'CHASING') {
      this.updateCeoGrandeurMoveOnly(dt);
      return;
    }

    // ---- CHASING ----
    car.spawnElapsed += dt;
    car.posePhase += dt * 9.5;

    const ac = this.activeCount;
    if (ac === 0) {
      this.beginCeoUturn(car);
      return;
    }

    const pool = this.racers;
    const leaderId = this.sortedActiveAsc[ac - 1];
    const leaderS = pool.s[leaderId];
    const leaderD = pool.d[leaderId];
    const prevS = car.s;
    const prevD = car.d;

    const distS = leaderS - car.s;
    let curSpeed = car.speed;
    if (leaderS > this.track.totalLength * 0.78 && distS > 8.0) {
      curSpeed = car.speed * 1.45;
    }
    const maxStepS = Math.max(0.0, leaderS - car.s + 0.5);
    const stepS = Math.min(curSpeed * dt, maxStepS);
    car.vs = dt > 1e-5 ? stepS / dt : curSpeed;
    car.s += stepS;

    // 실시간 1등을 향해 지그재그로 와리가리!
    car.zigzagPhase += dt * 7.2;
    const maxD = this.track.halfWidth - 1.45;
    const homeWindow = 28.0;
    const tHome = clamp((leaderS - car.s) / homeWindow, 0.0, 1.0);
    const amp = maxD * 0.92 * tHome;
    const centerD = lerp(leaderD, leaderD * 0.25, tHome);
    const targetD = clamp(centerD + Math.sin(car.zigzagPhase) * amp, -maxD, maxD);

    car.vd = clamp((targetD - car.d) * 14.0, -34.0, 34.0);
    car.d = clamp(car.d + car.vd * dt, -maxD, maxD);

    const desiredYaw = Math.atan2(-car.vd, Math.max(car.vs, 10.0));
    car.yawOffset = lerp(car.yawOffset, desiredYaw, Math.min(1.0, dt * 12.0));
    car.wheelAngle += Math.hypot(car.vs, car.vd) * dt * 110.0;

    // 지그재그 드리프트 연기 효과
    if (Math.abs(car.vd) > 16.0 && this.rng.next() < 0.35) {
      this.track.trackToWorldInto(car.s - 1.8, car.d, 0.22, this.tmpP, 0);
      this.particles.spawn(this.tmpP[0], this.tmpP[1], this.tmpP[2], 0.92, 0.90, 0.85, 1, 3.2, this.rng);
    }

    // ---- 충돌 및 확률 분포 실격 판정 ----
    const rangeS = car.halfLen + RACER_RADIUS + 0.35;
    const rangeD = car.halfWid + RACER_RADIUS + 0.35;
    const minS = Math.min(prevS, car.s) - rangeS;
    const maxS = Math.max(prevS, car.s) + rangeS;
    const minD = Math.min(prevD, car.d) - rangeD;
    const maxDCheck = Math.max(prevD, car.d) + rangeD;

    const arr = this.sortedActiveAsc;
    const sArr = pool.s;
    const state = pool.state;

    // Binary search lower bound for minS
    let lo = 0;
    let hi = ac;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (sArr[arr[mid]] < minS) lo = mid + 1;
      else hi = mid;
    }

    // 1) 1등 외의 참가자 충돌 검사 (뒤->앞 순으로 1회씩 확률 추첨)
    for (let k = lo; k < ac; k++) {
      const id = arr[k];
      const rs = sArr[id];
      if (rs > maxS) break;
      if (id === leaderId) continue;
      if (this.ceoTouched[id] !== 0) continue;

      const st = state[id];
      if (st !== RACER_STATE.RUNNING && st !== RACER_STATE.RECOVERING && st !== RACER_STATE.FLYING) continue;

      const rd = pool.d[id];
      if (rd >= minD && rd <= maxDCheck) {
        this.ceoTouched[id] = 1;
        if (this.rng.next() < car.elimProbPerTouch) {
          this.abductRacerByCeo(id);
          return;
        } else {
          // 실격하지 않은 참가자는 각그랜저 옆으로 살짝 밀림 (트랙 밖 낙하/실격 방지)
          const safeMaxD = this.track.halfWidth - RACER_RADIUS - 0.15;
          const dd = rd - car.d;
          let sideSign: number;
          if (Math.abs(dd) >= 0.25) {
            sideSign = dd >= 0 ? 1.0 : -1.0;
          } else {
            sideSign = car.d >= 0 ? -1.0 : 1.0;
          }
          const sideClearance = car.halfWid + RACER_RADIUS + 0.25;
          const candidateD = car.d + sideSign * sideClearance;
          if (Math.abs(candidateD) > safeMaxD && Math.abs(car.d - sideSign * sideClearance) < Math.abs(candidateD)) {
            sideSign = -sideSign;
          }

          if (st === RACER_STATE.RUNNING || st === RACER_STATE.RECOVERING) {
            const targetSideD = clamp(car.d + sideSign * sideClearance, -safeMaxD, safeMaxD);
            pool.d[id] = clamp(lerp(rd, targetSideD, 0.55), -safeMaxD, safeMaxD);
            pool.vd[id] = sideSign * this.rng.uniform(7.5, 10.5);
            pool.vh[id] = Math.max(pool.vh[id], 3.2);
            pool.bonkTimer[id] = Math.max(pool.bonkTimer[id], 0.52);
            pool.squash[id] = 0.78;
            this.track.trackToWorldInto(rs, pool.d[id], pool.h[id], pool.worldPos, id * 3);
          } else {
            // 이미 공중에 떠 있는 경우 트랙 밖으로 떨어지지 않도록 안쪽 안전 범위로만 가볍게 유도
            const inwardSign = rd >= 0 ? -1.0 : 1.0;
            pool.d[id] = clamp(rd + inwardSign * 0.45, -safeMaxD, safeMaxD);
            pool.vd[id] = inwardSign * Math.min(Math.abs(pool.vd[id]), 6.0);
          }

          pool.recentEventTimer[id] = 1.6;
          this.track.trackToWorldInto(rs, pool.d[id], pool.h[id] + 1.0, this.tmpP, 0);
          this.particles.spawn(this.tmpP[0], this.tmpP[1], this.tmpP[2], 1.0, 0.96, 0.65, 6, 6.0, this.rng);
        }
      }
    }

    // 2) 1등 도달 검사: 1등에게 도달할 때까지 아무도 실격하지 않았다면 1등은 반드시 실격!
    const reachedLeaderByBox =
      car.s + rangeS >= leaderS &&
      leaderD >= minD - 0.5 &&
      leaderD <= maxDCheck + 0.5;
    const reachedLeaderByS = car.s >= leaderS - 0.4;

    if (reachedLeaderByBox || reachedLeaderByS) {
      car.d = lerp(car.d, leaderD, 0.5);
      this.abductRacerByCeo(leaderId);
    }
  }

  /**
   * 순위 정렬 버퍼 갱신: 1) 완주자(순위순) 2) 활성 주자(s 내림차순) 3) 실격자(s 내림차순)
   */
  computeStandings(): Int32Array {
    const out = this.standingsBuffer;
    let w = 0;
    // 1) 완주자 (이미 순위순)
    for (let i = 0; i < this.winners.length; i++) {
      out[w++] = this.winners[i].racerId;
    }
    // 2) 활성 주자 (sortedActiveAsc 역순)
    const state = this.racers.state;
    for (let i = this.activeCount - 1; i >= 0; i--) {
      const id = this.sortedActiveAsc[i];
      const st = state[id];
      if (st === RACER_STATE.RUNNING || st === RACER_STATE.RECOVERING || st === RACER_STATE.FLYING) {
        out[w++] = id;
      }
    }
    // 3) 실격자 (s 내림차순)
    const elimStart = w;
    for (let i = 0; i < this.eliminated.length; i++) {
      out[w++] = this.eliminated[i].racerId;
    }
    const sArr = this.racers.s;
    for (let i = elimStart + 1; i < w; i++) {
      const key = out[i];
      const ks = sArr[key];
      let j = i - 1;
      while (j >= elimStart && sArr[out[j]] < ks) {
        out[j + 1] = out[j];
        j--;
      }
      out[j + 1] = key;
    }
    return out;
  }

  /**
   * 선두권 활성 주자 ID들(내림차순, 최대 maxCount) 반환
   */
  getActiveLeadersDesc(out: Int32Array, maxCount: number): number {
    const state = this.racers.state;
    let n = 0;
    for (let i = this.activeCount - 1; i >= 0 && n < maxCount; i--) {
      const id = this.sortedActiveAsc[i];
      const st = state[id];
      if (st === RACER_STATE.RUNNING || st === RACER_STATE.RECOVERING || st === RACER_STATE.FLYING) {
        out[n++] = id;
      }
    }
    return n;
  }
}
