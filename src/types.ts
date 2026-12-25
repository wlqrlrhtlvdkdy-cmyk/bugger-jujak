export type AvatarType = 'speaki' | 'komi' | 'butter' | 'erpin' | 'kidian' | 'doro';
export type AvatarMode = 'mix' | AvatarType;
export type CarFrequency = 'low' | 'normal' | 'high';
export type NameplateMode = 'smart' | 'all' | 'hidden';
export type QualityPreset = 'high' | 'balanced' | 'performance';
export type TargetFps = 30 | 60;
export type RacePhase = 'COUNTDOWN' | 'RACING' | 'FINISHED';
export type CameraModeKey = 'auto' | 'follow' | 'broadcast' | 'racer' | 'overview';

export const AVATAR_TYPES: readonly AvatarType[] = [
  'speaki',
  'komi',
  'butter',
  'erpin',
  'kidian',
  'doro',
] as const;

export const AVATAR_TO_INDEX: Record<AvatarType, number> = {
  speaki: 0,
  komi: 1,
  butter: 2,
  erpin: 3,
  kidian: 4,
  doro: 5,
};

export const RACER_STATE = {
  RUNNING: 0,
  FLYING: 1,
  RECOVERING: 2,
  FINISHED: 3,
  ELIMINATED: 4,
} as const;

export const ANIM_MODE = {
  COUNTDOWN: 0,
  RUNNING: 1,
  BONK: 2,
  FLYING: 3,
  RECOVERING: 4,
  WINNER: 5,
} as const;

export const EXPR_INDEX = {
  NORMAL: 0,
  BONK: 1,
  FLYING: 2,
  WINNER: 3,
} as const;

export const RACER_FLAG = {
  LAUNCHED_BY_CAR: 1 << 0,
  BOUNDARY_CHECKED: 1 << 1,
  ABDUCTED_BY_CEO: 1 << 2,
} as const;

export interface RaceConfig {
  participants: string[];
  winnerCount: number;
  targetDuration: number; // 30 ~ 120 sec
  carFrequency: CarFrequency;
  avatarMode: AvatarMode;
  nameplateMode: NameplateMode;
  qualityPreset: QualityPreset;
  targetFps: TargetFps;
  recordVideo: boolean;
  trackSeed?: number;
}

export interface CameraModeInfo {
  key: CameraModeKey;
  label: string;
}

export const CAMERA_MODES: readonly CameraModeInfo[] = [
  { key: 'auto', label: '자동 중계' },
  { key: 'follow', label: '선두 추적' },
  { key: 'broadcast', label: '중계 사선' },
  { key: 'racer', label: '참가자 집중' },
  { key: 'overview', label: '전체 조감도' },
] as const;

export interface EventLogEntry {
  text: string;
  color: string;
  time: number;
}

export interface OncomingCar {
  carId: number;
  s: number;
  d: number;
  speed: number;
  color: [number, number, number];
  halfLen: number;
  halfWid: number;
  wheelAngle: number;
  alive: boolean;
  sirenPhase: number;
}

export type CeoCarPhase = 'IDLE' | 'CHASING' | 'UTURN' | 'RETURNING' | 'DONE';

export interface CeoGrandeurCar {
  phase: CeoCarPhase;
  s: number;
  d: number;
  speed: number;
  vs: number;
  vd: number;
  yawOffset: number;
  uturnStartYaw: number;
  uturnTargetYaw: number;
  uturnProgress: number;
  zigzagPhase: number;
  wheelAngle: number;
  posePhase: number;
  halfLen: number;
  halfWid: number;
  elimProbPerTouch: number;
  victimRacerId: number | null;
  victimName: string;
  spawnElapsed: number;
  abductElapsed: number;
}

export interface WinnerRecord {
  racerId: number;
  name: string;
  rank: number;
  finishTime: number;
  avatarType: AvatarType;
  accentHex: string;
}

export interface EliminatedRecord {
  racerId: number;
  name: string;
  eliminatedTime: number;
  s: number;
  reason?: 'out_of_track' | 'abducted';
}

export type DrawHistoryStatus = 'in_progress' | 'completed' | 'aborted';

export interface DrawHistorySummary {
  id: string;
  startedAt: number;
  completedAt: number | null;
  status: DrawHistoryStatus;
  winnerCount: number;
  targetDuration: number;
  participantCount: number;
  winners: string[];
  eliminatedCount: number;
}

export interface DrawHistoryDetail extends DrawHistorySummary {
  participants: string[];
  eliminated: string[];
}

export interface ActiveDrawSession {
  id: string;
  token: string;
  startedAt: number;
}

export const DEFAULT_PARTICIPANTS: string[] = [
  '스피키1호',
  '네르따라쟁이',
  '호박유령',
  '볼따구마스터',
  '교주님',
  '세계수사제',
  '크레페메이드',
  '에르핀',
  '버터',
  '코미',
  '시온',
  '우이',
];
