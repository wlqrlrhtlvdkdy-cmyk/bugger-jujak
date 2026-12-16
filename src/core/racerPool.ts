import {
  AVATAR_TO_INDEX,
  AVATAR_TYPES,
  AvatarMode,
  AvatarType,
  EXPR_INDEX,
  RACER_STATE,
} from '../types';
import { generateDistinctColor, rgbFloatToHex, SeededRandom, TAU } from './math';
import type { Track } from './track';

export const RACER_RADIUS = 0.74;

/**
 * SoA (Structure of Arrays) 기반 Zero-GC 참가자 풀
 * 100~1,000명 참가자를 연속 TypedArray에 저장하여 CPU 캐시 효율 극대화 & GC 스파이크 0ms 보장
 */
export class RacerPool {
  readonly count: number;
  readonly names: string[];
  readonly accentHexes: string[];
  readonly avatarTypes: AvatarType[];

  // 트랙 좌표 상태
  readonly s: Float32Array;
  readonly d: Float32Array;
  readonly h: Float32Array;
  readonly vs: Float32Array;
  readonly vd: Float32Array;
  readonly vh: Float32Array;

  // 달리기 AI & 애니메이션 상태
  readonly baseSpeed: Float32Array;
  readonly speedMult: Float32Array;
  readonly multTimer: Float32Array;
  readonly targetD: Float32Array;
  readonly laneTimer: Float32Array;
  readonly runPhase: Float32Array;
  readonly bonkTimer: Float32Array;
  readonly recoverTimer: Float32Array;
  readonly carHitCooldown: Float32Array;
  readonly squash: Float32Array;
  readonly recentEventTimer: Float32Array; // 스마트 이름표 우선순위용

  // 상태 & 플래그
  readonly state: Uint8Array;
  readonly flags: Uint8Array;
  readonly avatarIdx: Uint8Array;

  // 공중 회전 (deg) & 각속도 (deg/s) [x, y, z]
  readonly rot: Float32Array;
  readonly spin: Float32Array;

  // 월드 좌표 및 자유 속도 (실격 시 사용) [x, y, z]
  readonly worldPos: Float32Array;
  readonly worldVel: Float32Array;

  // 참가자 고유 컬러 [r, g, b]
  readonly accentColor: Float32Array;

  // 결과 기록
  readonly finishRank: Int32Array;
  readonly finishTime: Float32Array;
  readonly eliminatedTime: Float32Array;

  constructor(names: string[]) {
    const n = names.length;
    this.count = n;
    this.names = names.slice();
    this.accentHexes = new Array(n);
    this.avatarTypes = new Array(n);

    this.s = new Float32Array(n);
    this.d = new Float32Array(n);
    this.h = new Float32Array(n);
    this.vs = new Float32Array(n);
    this.vd = new Float32Array(n);
    this.vh = new Float32Array(n);

    this.baseSpeed = new Float32Array(n);
    this.speedMult = new Float32Array(n);
    this.multTimer = new Float32Array(n);
    this.targetD = new Float32Array(n);
    this.laneTimer = new Float32Array(n);
    this.runPhase = new Float32Array(n);
    this.bonkTimer = new Float32Array(n);
    this.recoverTimer = new Float32Array(n);
    this.carHitCooldown = new Float32Array(n);
    this.squash = new Float32Array(n);
    this.recentEventTimer = new Float32Array(n);

    this.state = new Uint8Array(n);
    this.flags = new Uint8Array(n);
    this.avatarIdx = new Uint8Array(n);

    this.rot = new Float32Array(n * 3);
    this.spin = new Float32Array(n * 3);
    this.worldPos = new Float32Array(n * 3);
    this.worldVel = new Float32Array(n * 3);
    this.accentColor = new Float32Array(n * 3);

    this.finishRank = new Int32Array(n);
    this.finishTime = new Float32Array(n);
    this.eliminatedTime = new Float32Array(n);
  }

  /**
   * 100명+ 참가자도 겹침 없이 배치하는 동적 출발 그리드 초기화
   */
  initGrid(track: Track, avatarMode: AvatarMode, rng: SeededRandom): void {
    const n = this.count;
    const indices = new Array<number>(n);
    for (let i = 0; i < n; i++) indices[i] = i;
    rng.shuffle(indices);

    // 트랙 폭에 따라 겹침 없는 열 수 계산
    const usableHalfW = Math.max(2.0, track.halfWidth - 1.25);
    const maxColsByWidth = Math.max(4, Math.floor((usableHalfW * 2) / 1.85) + 1);
    const cols = Math.min(Math.max(4, Math.ceil(Math.sqrt(n * 1.4))), maxColsByWidth);
    const rowSpacing = 1.9;

    // 아바타 배정
    const assignedAvatars: AvatarType[] = new Array(n);
    if (avatarMode !== 'mix') {
      assignedAvatars.fill(avatarMode);
    } else if (n >= AVATAR_TYPES.length) {
      for (let i = 0; i < AVATAR_TYPES.length; i++) assignedAvatars[i] = AVATAR_TYPES[i];
      for (let i = AVATAR_TYPES.length; i < n; i++) assignedAvatars[i] = rng.choice(AVATAR_TYPES);
      rng.shuffle(assignedAvatars);
    } else {
      const poolCopy = [...AVATAR_TYPES];
      rng.shuffle(poolCopy);
      for (let i = 0; i < n; i++) assignedAvatars[i] = poolCopy[i];
    }

    const scratchPos = new Float32Array(3);

    for (let gridIdx = 0; gridIdx < n; gridIdx++) {
      const id = indices[gridIdx];
      const row = Math.floor(gridIdx / cols);
      const col = gridIdx % cols;
      const rowCount = Math.min(cols, n - row * cols);
      const d = rowCount === 1 ? 0 : -usableHalfW + (2 * usableHalfW) * (col / (rowCount - 1));

      // 출발선(s=0) 앞쪽 4.5m에서 시작해 뒤쪽 런업 구간(-runupLength)까지 겹침 없이 배치
      const rawS = 4.5 - row * rowSpacing + rng.uniform(-0.18, 0.18);
      const s = Math.max(-track.runupLength + 1.5, rawS);

      const av = assignedAvatars[gridIdx];
      this.avatarTypes[id] = av;
      this.avatarIdx[id] = AVATAR_TO_INDEX[av];

      const [cr, cg, cb] = generateDistinctColor(id, n);
      this.accentColor[id * 3] = cr;
      this.accentColor[id * 3 + 1] = cg;
      this.accentColor[id * 3 + 2] = cb;
      this.accentHexes[id] = rgbFloatToHex(cr, cg, cb);

      this.s[id] = s;
      this.d[id] = d;
      this.h[id] = 0;
      this.vs[id] = 0;
      this.vd[id] = 0;
      this.vh[id] = 0;

      this.baseSpeed[id] = rng.uniform(10.1, 10.8);
      this.speedMult[id] = rng.uniform(0.94, 1.08);
      this.multTimer[id] = rng.uniform(1.0, 2.5);
      this.targetD[id] = d;
      this.laneTimer[id] = rng.uniform(1.0, 3.0);
      this.runPhase[id] = rng.uniform(0, TAU);
      this.bonkTimer[id] = 0;
      this.recoverTimer[id] = 0;
      this.carHitCooldown[id] = 0;
      this.squash[id] = 1.0;
      this.recentEventTimer[id] = 0;

      this.state[id] = RACER_STATE.RUNNING;
      this.flags[id] = 0;
      this.finishRank[id] = 0;
      this.finishTime[id] = 0;
      this.eliminatedTime[id] = 0;

      const i3 = id * 3;
      this.rot[i3] = 0;
      this.rot[i3 + 1] = 0;
      this.rot[i3 + 2] = 0;
      this.spin[i3] = 0;
      this.spin[i3 + 1] = 0;
      this.spin[i3 + 2] = 0;
      this.worldVel[i3] = 0;
      this.worldVel[i3 + 1] = 0;
      this.worldVel[i3 + 2] = 0;

      track.trackToWorldInto(s, d, 0, scratchPos, 0);
      this.worldPos[i3] = scratchPos[0];
      this.worldPos[i3 + 1] = scratchPos[1];
      this.worldPos[i3 + 2] = scratchPos[2];
    }
  }

  getExpressionIndex(id: number): number {
    const st = this.state[id];
    if (st === RACER_STATE.FINISHED) return EXPR_INDEX.WINNER;
    if (st === RACER_STATE.FLYING || st === RACER_STATE.ELIMINATED) return EXPR_INDEX.FLYING;
    if (this.bonkTimer[id] > 0 || st === RACER_STATE.RECOVERING) return EXPR_INDEX.BONK;
    return EXPR_INDEX.NORMAL;
  }
}
