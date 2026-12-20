import { clamp } from '../core/math';
import { RaceSimulation } from '../core/simulation';
import { CameraDirector } from '../render/cameraDirector';
import { RACER_STATE, RaceConfig } from '../types';

export type RecordingState =
  | 'idle'
  | 'recording'
  | 'finishing'
  | 'saving'
  | 'saved'
  | 'error';

export interface RecordingSnapshot {
  state: RecordingState;
  elapsedSec: number;
  remainingTailSec: number;
  paused: boolean;
  lastFilename: string | null;
  canRedownload: boolean;
  errorMessage: string | null;
}

export function isRecordingSupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof MediaRecorder === 'undefined') return false;
  if (typeof HTMLCanvasElement === 'undefined') return false;
  return typeof HTMLCanvasElement.prototype.captureStream === 'function';
}

const RECORD_WIDTH = 1280;
const RECORD_HEIGHT = 720;
const FONT_FAMILY = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif';

interface CodecChoice {
  mimeType: string;
  ext: 'mp4' | 'webm';
}

function pickSupportedCodec(hasAudio: boolean): CodecChoice | null {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return null;
  }

  const candidates: CodecChoice[] = hasAudio
    ? [
        { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
        { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
        { mimeType: 'video/mp4', ext: 'mp4' },
        { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
        { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
        { mimeType: 'video/webm', ext: 'webm' },
      ]
    : [
        { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
        { mimeType: 'video/mp4', ext: 'mp4' },
        { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
        { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
        { mimeType: 'video/webm', ext: 'webm' },
      ];

  for (const item of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(item.mimeType)) {
        return item;
      }
    } catch {
      // 일부 브라우저의 코덱 문자열 파싱 오류 무시
    }
  }
  return null;
}

function buildFilename(ext: 'mp4' | 'webm'): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `raceraffle_${yyyy}${mm}${dd}_${hh}${mi}${ss}.${ext}`;
}

function drawRoundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + ellipsis).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return text.slice(0, lo) + ellipsis;
}

interface RecorderSession {
  recorder: MediaRecorder;
  videoStream: MediaStream;
  chunks: Blob[];
  mime: string;
  ext: 'mp4' | 'webm';
  shouldSave: boolean;
  stopped: boolean;
}

/**
 * 3D WebGPU/WebGL2 캔버스 + 2D HUD/결과 오버레이 + Web Audio 사운드 합성 녹화기
 * - 별도 브라우저 화면 공유 팝업 없이 추첨 시작 ~ 종료 후 10초까지 자동 녹화 후 로컬 다운로드
 */
export class RaceRecorder {
  private compositeCanvas: HTMLCanvasElement | null = null;
  private compositeCtx: CanvasRenderingContext2D | null = null;
  private overlayCanvas: HTMLCanvasElement | null = null;
  private overlayCtx: CanvasRenderingContext2D | null = null;

  private session: RecorderSession | null = null;

  private state: RecordingState = 'idle';
  private paused = false;
  private startedAtMs = 0;
  private pausedStartedAtMs = 0;
  private pausedAccumMs = 0;
  private finishDeadlineMs = 0;
  private elapsedSec = 0;
  private remainingTailSec = 0;
  private statusTimerId: number | null = null;

  private lastDownloadUrl: string | null = null;
  private lastFilename: string | null = null;
  private errorMessage: string | null = null;

  private readonly onStateChange?: (snapshot: RecordingSnapshot) => void;

  constructor(onStateChange?: (snapshot: RecordingSnapshot) => void) {
    this.onStateChange = onStateChange;
  }

  get isActive(): boolean {
    return this.state === 'recording' || this.state === 'finishing';
  }

  get isFinishing(): boolean {
    return this.state === 'finishing';
  }

  getSnapshot(): RecordingSnapshot {
    return {
      state: this.state,
      elapsedSec: this.elapsedSec,
      remainingTailSec: this.remainingTailSec,
      paused: this.paused,
      lastFilename: this.lastFilename,
      canRedownload: this.lastDownloadUrl !== null && this.lastFilename !== null,
      errorMessage: this.errorMessage,
    };
  }

  private emitState(): void {
    this.onStateChange?.(this.getSnapshot());
  }

  private ensureCanvases(): boolean {
    if (!this.compositeCanvas) {
      const c = document.createElement('canvas');
      c.width = RECORD_WIDTH;
      c.height = RECORD_HEIGHT;
      const ctx = c.getContext('2d', { alpha: false });
      if (!ctx) return false;
      this.compositeCanvas = c;
      this.compositeCtx = ctx;
    }
    if (!this.overlayCanvas) {
      const o = document.createElement('canvas');
      o.width = RECORD_WIDTH;
      o.height = RECORD_HEIGHT;
      const octx = o.getContext('2d');
      if (!octx) return false;
      this.overlayCanvas = o;
      this.overlayCtx = octx;
    }
    return true;
  }

  start(targetFps: number, audioStream: MediaStream | null): boolean {
    if (!isRecordingSupported()) {
      this.state = 'error';
      this.errorMessage = '현재 브라우저에서는 화면 녹화(MediaRecorder)를 지원하지 않습니다.';
      this.emitState();
      return false;
    }

    // 이전 녹화가 살아 있으면 저장하지 않고 정리
    this.stopInternal(false);

    if (!this.ensureCanvases() || !this.compositeCanvas || !this.compositeCtx || !this.overlayCtx) {
      this.state = 'error';
      this.errorMessage = '녹화용 캔버스 초기화에 실패했습니다.';
      this.emitState();
      return false;
    }

    this.compositeCtx.fillStyle = '#141020';
    this.compositeCtx.fillRect(0, 0, RECORD_WIDTH, RECORD_HEIGHT);
    this.overlayCtx.clearRect(0, 0, RECORD_WIDTH, RECORD_HEIGHT);

    try {
      const captureFps = Math.max(24, Math.min(60, targetFps || 30));
      const videoStream = this.compositeCanvas.captureStream(captureFps);
      const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

      let hasAudio = false;
      if (audioStream) {
        const audioTracks = audioStream.getAudioTracks().filter((t) => t.readyState === 'live');
        if (audioTracks.length > 0) {
          tracks.push(...audioTracks);
          hasAudio = true;
        }
      }

      const combinedStream = new MediaStream(tracks);
      const codec = pickSupportedCodec(hasAudio);
      const options: MediaRecorderOptions = {
        videoBitsPerSecond: 5_000_000,
        ...(hasAudio ? { audioBitsPerSecond: 128_000 } : {}),
        ...(codec ? { mimeType: codec.mimeType } : {}),
      };

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(combinedStream, options);
      } catch {
        // 옵션 호환 실패 시 브라우저 기본 옵션으로 폴백
        recorder = new MediaRecorder(combinedStream);
      }

      const resolvedMime = recorder.mimeType || codec?.mimeType || 'video/webm';
      const ext: 'mp4' | 'webm' = resolvedMime.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
      const session: RecorderSession = {
        recorder,
        videoStream,
        chunks: [],
        mime: resolvedMime,
        ext,
        shouldSave: false,
        stopped: false,
      };
      this.session = session;
      this.paused = false;
      this.startedAtMs = performance.now();
      this.pausedStartedAtMs = 0;
      this.pausedAccumMs = 0;
      this.finishDeadlineMs = 0;
      this.elapsedSec = 0;
      this.remainingTailSec = 0;
      this.errorMessage = null;

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          session.chunks.push(ev.data);
        }
      };

      recorder.onerror = () => {
        this.stopSessionTracks(session);
        session.chunks = [];
        session.stopped = true;
        if (this.session === session) {
          this.clearStatusTimer();
          this.session = null;
          this.state = 'error';
          this.errorMessage = '녹화 중 인코딩 오류가 발생했습니다.';
          this.emitState();
        }
      };

      recorder.onstop = () => {
        const isCurrent = this.session === session;
        const shouldSave = session.shouldSave;
        const chunks = session.chunks;
        session.chunks = [];
        session.stopped = true;
        this.stopSessionTracks(session);

        if (isCurrent) {
          this.clearStatusTimer();
          this.session = null;
          this.paused = false;
          this.remainingTailSec = 0;
        }

        if (shouldSave && chunks.length > 0) {
          try {
            const blob = new Blob(chunks, { type: session.mime });
            this.revokeLastUrl();
            const url = URL.createObjectURL(blob);
            const filename = buildFilename(session.ext);
            this.lastDownloadUrl = url;
            this.lastFilename = filename;
            this.triggerDownload(url, filename);
            if (isCurrent || this.state === 'saving') {
              this.state = 'saved';
              this.emitState();
            }
          } catch (err) {
            if (isCurrent || this.state === 'saving') {
              this.state = 'error';
              this.errorMessage = `녹화 파일 저장 실패: ${String(err)}`;
              this.emitState();
            }
          }
        } else if (isCurrent && this.state !== 'error') {
          this.state = 'idle';
          this.emitState();
        }
      };

      recorder.start(500);
      this.state = 'recording';
      this.startStatusTimer();
      this.emitState();
      return true;
    } catch (err) {
      if (this.session) {
        this.stopSessionTracks(this.session);
        this.session = null;
      }
      this.state = 'error';
      this.errorMessage = `녹화 시작 실패: ${String(err)}`;
      this.emitState();
      return false;
    }
  }

  /**
   * 추첨 종료 시점 호출: 지정된 초(기본 10초) 동안 추가 녹화 후 자동 다운로드
   */
  markRaceFinished(tailSeconds = 10): void {
    if (this.state !== 'recording') return;
    if (this.paused) {
      this.setPaused(false);
    }
    this.state = 'finishing';
    this.finishDeadlineMs = performance.now() + tailSeconds * 1000;
    this.remainingTailSec = tailSeconds;
    this.emitState();
  }

  setPaused(paused: boolean): void {
    const rec = this.session?.recorder;
    if (this.state !== 'recording' || !rec) return;
    if (this.paused === paused) return;

    try {
      if (paused && rec.state === 'recording') {
        rec.pause();
        this.paused = true;
        this.pausedStartedAtMs = performance.now();
      } else if (!paused && rec.state === 'paused') {
        rec.resume();
        this.paused = false;
        if (this.pausedStartedAtMs > 0) {
          this.pausedAccumMs += performance.now() - this.pausedStartedAtMs;
          this.pausedStartedAtMs = 0;
        }
      }
      this.emitState();
    } catch {
      // 일부 브라우저의 pause/resume 미지원 시 무시하고 계속 녹화
    }
  }

  /**
   * 즉시 녹화를 종료하고 현재까지 녹화된 영상을 로컬 기기에 다운로드
   */
  stopAndDownload(): void {
    if (!this.isActive) return;
    this.state = 'saving';
    this.emitState();
    this.stopInternal(true);
  }

  /**
   * 저장 없이 녹화 중단 (경주 도중 취소/설정 이동 시)
   */
  cancel(): void {
    if (this.isActive) {
      this.stopInternal(false);
    } else if (this.state === 'saved' || this.state === 'error') {
      this.state = 'idle';
      this.errorMessage = null;
      this.emitState();
    }
  }

  redownloadLast(): void {
    if (this.lastDownloadUrl && this.lastFilename) {
      this.triggerDownload(this.lastDownloadUrl, this.lastFilename);
    }
  }

  /**
   * 매 렌더 프레임 직후 호출: 3D 캔버스 + 2D 오버레이를 합성 캔버스에 복사
   */
  captureFrame(sceneCanvas: HTMLCanvasElement): void {
    if (!this.isActive || this.paused) return;
    if (!this.compositeCtx || !this.overlayCanvas) return;
    if (sceneCanvas.width === 0 || sceneCanvas.height === 0) return;

    try {
      const sw = sceneCanvas.width;
      const sh = sceneCanvas.height;
      const srcAspect = sw / sh;
      const dstAspect = RECORD_WIDTH / RECORD_HEIGHT;

      if (Math.abs(srcAspect - dstAspect) < 0.02) {
        this.compositeCtx.drawImage(sceneCanvas, 0, 0, RECORD_WIDTH, RECORD_HEIGHT);
      } else if (srcAspect > dstAspect) {
        // 더 넓은 원본: 좌우 중앙 크롭
        const cropW = sh * dstAspect;
        const sx = (sw - cropW) * 0.5;
        this.compositeCtx.drawImage(sceneCanvas, sx, 0, cropW, sh, 0, 0, RECORD_WIDTH, RECORD_HEIGHT);
      } else {
        // 세로(모바일) 원본: 상하 중앙 크롭으로 왜곡 없이 16:9 채움
        const cropH = sw / dstAspect;
        const sy = (sh - cropH) * 0.5;
        this.compositeCtx.drawImage(sceneCanvas, 0, sy, sw, cropH, 0, 0, RECORD_WIDTH, RECORD_HEIGHT);
      }
      this.compositeCtx.drawImage(this.overlayCanvas, 0, 0);
    } catch {
      // 일시적 WebGPU/WebGL 컨텍스트 프레임 누락 방어
    }
  }

  /**
   * 15Hz HUD 주기에 맞춰 녹화용 2D 오버레이(HUD + 종료 결과 카드) 갱신
   */
  updateOverlay(
    sim: RaceSimulation,
    config: RaceConfig,
    cam: CameraDirector,
    showHud: boolean,
    finishModalOpen: boolean,
    paused: boolean,
    speedScale: number,
  ): void {
    if (!this.isActive || !this.overlayCtx) return;

    const ctx = this.overlayCtx;
    ctx.clearRect(0, 0, RECORD_WIDTH, RECORD_HEIGHT);

    if (showHud) {
      this.drawHudStatus(ctx, sim, config, cam, paused, speedScale);
      this.drawHudLeaderboard(ctx, sim, config);
      this.drawHudCenterAlerts(ctx, sim, cam);
      this.drawHudEventLog(ctx, sim);
    }

    if (finishModalOpen) {
      this.drawFinishModalOverlay(ctx, sim, config);
    }
  }

  private drawHudStatus(
    ctx: CanvasRenderingContext2D,
    sim: RaceSimulation,
    config: RaceConfig,
    cam: CameraDirector,
    paused: boolean,
    speedScale: number,
  ): void {
    const x = 14;
    const y = 14;
    const w = 380;
    const h = 118;

    drawRoundRectPath(ctx, x, y, w, h, 14);
    ctx.fillStyle = 'rgba(18, 16, 30, 0.88)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(245, 165, 65, 0.85)';
    ctx.stroke();

    // 타이틀 & 경과 시간
    ctx.textBaseline = 'top';
    ctx.font = `800 17px ${FONT_FAMILY}`;
    ctx.fillStyle = '#ffe887';
    ctx.textAlign = 'left';
    ctx.fillText('🏁 스피키 3D 경주 추첨', x + 14, y + 12);

    const mins = Math.floor(sim.elapsed / 60);
    const secs = sim.elapsed % 60;
    const timerStr = `${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
    ctx.font = `800 16px ${FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.fillText(timerStr, x + w - 14, y + 13);

    // 통계 라인
    ctx.textAlign = 'left';
    ctx.font = `700 14px ${FONT_FAMILY}`;
    ctx.fillStyle = '#f0f5ff';
    ctx.fillText(
      `당첨: ${sim.winners.length} / ${config.winnerCount}명   생존: ${sim.aliveCount}   실격: ${sim.eliminated.length}`,
      x + 14,
      y + 39,
    );

    // 카메라 & 배속 라인
    const camDesc = cam.currentMode === 'auto' ? `🎬 ${cam.autoShotLabel}` : `카메라: ${cam.currentModeLabel}`;
    const camText = `${camDesc}  |  ${speedScale}x${paused ? ' [일시정지]' : ''}`;
    ctx.font = `${cam.finishFocusRacerId !== null ? 700 : 500} 12.5px ${FONT_FAMILY}`;
    ctx.fillStyle = cam.finishFocusRacerId !== null ? '#ffd278' : '#b4d7fa';
    ctx.fillText(truncateText(ctx, camText, w - 28), x + 14, y + 62);

    // 미니 트랙 진행 바
    const px = x + 14;
    const py = y + 86;
    const pw = w - 28;
    const ph = 18;

    drawRoundRectPath(ctx, px, py, pw, ph, 8);
    ctx.fillStyle = 'rgba(50, 48, 68, 0.92)';
    ctx.fill();

    drawRoundRectPath(ctx, px + pw - 7, py, 7, ph, 3);
    ctx.fillStyle = 'rgba(255, 215, 80, 0.9)';
    ctx.fill();

    const totalLen = Math.max(sim.track.totalLength, 1.0);
    const pool = sim.racers;
    const n = pool.count;
    const dotR = n > 120 ? 3.0 : n > 40 ? 4.0 : 5.0;
    const cy = py + ph * 0.5;

    for (let i = 0; i < n; i++) {
      if (pool.state[i] === RACER_STATE.ELIMINATED) continue;
      const frac = clamp(pool.s[i] / totalLen, 0, 1);
      const dx = px + 4 + frac * (pw - 10);
      ctx.fillStyle = pool.accentHexes[i];
      ctx.beginPath();
      ctx.arc(dx, cy, dotR, 0, Math.PI * 2);
      ctx.fill();
      if (n <= 80) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    ctx.fillStyle = '#ff4141';
    for (let i = 0; i < sim.cars.length; i++) {
      const cs = sim.cars[i].s;
      if (cs >= 0 && cs <= totalLen) {
        const cx = px + 4 + (cs / totalLen) * (pw - 10);
        ctx.fillRect(cx - 4, py + 2, 8, ph - 4);
      }
    }

    if (sim.ceoCar && sim.ceoCar.phase !== 'IDLE' && sim.ceoCar.phase !== 'DONE') {
      const frac = clamp(sim.ceoCar.s / totalLen, 0, 1);
      const cx = px + 4 + frac * (pw - 10);
      ctx.fillStyle = '#141418';
      ctx.fillRect(cx - 5, py + 1, 10, ph - 2);
      ctx.strokeStyle = '#ffe052';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 5, py + 1, 10, ph - 2);
    }
  }

  private drawHudLeaderboard(
    ctx: CanvasRenderingContext2D,
    sim: RaceSimulation,
    config: RaceConfig,
  ): void {
    const standings = sim.computeStandings();
    const showN = Math.min(10, sim.racers.count);
    const rowH = 23;
    const w = 264;
    const x = RECORD_WIDTH - 14 - w;
    const y = 14;
    const h = 42 + showN * rowH + 8;

    drawRoundRectPath(ctx, x, y, w, h, 14);
    ctx.fillStyle = 'rgba(18, 16, 30, 0.88)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(140, 200, 255, 0.72)';
    ctx.stroke();

    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.font = `800 13.5px ${FONT_FAMILY}`;
    ctx.fillStyle = '#ffe282';
    ctx.fillText(
      truncateText(ctx, `📊 실시간 순위 (선착순 ${config.winnerCount}명 · 총 ${sim.racers.count}명)`, w - 24),
      x + 12,
      y + 11,
    );

    const pool = sim.racers;
    const totalLen = Math.max(sim.track.totalLength, 1.0);

    for (let idx = 0; idx < showN; idx++) {
      const id = standings[idx];
      const st = pool.state[id];
      const shortName = pool.names[id].slice(0, 14);
      let col = idx < config.winnerCount ? '#f2f4fc' : '#b9c0d0';
      let badge = `${idx + 1}. ${shortName}`;
      let right = `${Math.floor(clamp(pool.s[id] / totalLen, 0, 1) * 100)}%`;

      if (st === RACER_STATE.FINISHED) {
        col = '#ffe05a';
        badge = `🏆 ${pool.finishRank[id]}등 ${shortName}`;
        right = `${pool.finishTime[id].toFixed(1)}s`;
      } else if (st === RACER_STATE.ELIMINATED) {
        col = '#e6696e';
        badge = `✖ ${shortName}`;
        right = '실격';
      }

      const ry = y + 38 + idx * rowH;

      // 컬러 점
      ctx.beginPath();
      ctx.arc(x + 20, ry + 8, 5, 0, Math.PI * 2);
      ctx.fillStyle = pool.accentHexes[id];
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.stroke();

      // 우측 기록
      ctx.font = `700 12.5px ${FONT_FAMILY}`;
      ctx.fillStyle = col;
      ctx.textAlign = 'right';
      ctx.fillText(right, x + w - 16, ry + 1);

      // 좌측 이름
      ctx.font = `600 12.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'left';
      ctx.fillText(truncateText(ctx, badge, w - 92), x + 31, ry + 1);
    }
  }

  private drawHudCenterAlerts(
    ctx: CanvasRenderingContext2D,
    sim: RaceSimulation,
    cam: CameraDirector,
  ): void {
    let stackY = 16;

    if (sim.isCeoSearching) {
      stackY = this.drawBanner(
        ctx,
        '대표님이 버터로 납치해갈 대상을 탐색 중...',
        stackY,
        'rgba(145, 20, 30, 0.94)',
        '#ffe05a',
        '#ffe875',
      );
    }

    if (sim.ceoAbductBannerTimer > 0 && sim.ceoAbductBannerText) {
      stackY = this.drawBanner(
        ctx,
        sim.ceoAbductBannerText,
        stackY,
        'rgba(54, 38, 8, 0.95)',
        '#ffe45e',
        '#fff6b0',
      );
    }

    if (sim.carWarningTimer > 0) {
      stackY = this.drawBanner(
        ctx,
        '⚠ 전방 역주행 자동차 출현! 조심하세요! ⚠',
        stackY,
        'rgba(225, 46, 46, 0.92)',
        '#fff08c',
        '#ffffff',
      );
    }

    if (sim.winnerBannerTimer > 0 && sim.winnerBannerText) {
      this.drawBanner(
        ctx,
        sim.winnerBannerText,
        stackY,
        'rgba(32, 24, 52, 0.92)',
        '#ffd746',
        '#ffec78',
      );
    } else if (cam.finishFocusRacerId !== null && sim.phase === 'RACING') {
      const fid = cam.finishFocusRacerId;
      const rem = Math.max(0, sim.track.totalLength - sim.racers.s[fid]);
      this.drawBanner(
        ctx,
        `🔥 골인 직전 포커스! ${sim.racers.names[fid]} (남은 ${rem.toFixed(0)}m)`,
        stackY,
        'rgba(44, 20, 48, 0.9)',
        '#ff9141',
        '#ffea96',
      );
    }

    if (sim.phase === 'COUNTDOWN') {
      const cdNum = Math.max(1, Math.ceil(sim.countdown));
      const isGo = sim.countdown <= 0.35;
      const text = isGo ? 'GO!!' : String(cdNum);
      ctx.save();
      ctx.font = `900 74px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(20, 15, 30, 0.92)';
      ctx.fillText(text, RECORD_WIDTH * 0.5, RECORD_HEIGHT * 0.22 + 5);
      ctx.fillStyle = isGo ? '#78ff96' : '#ffe15a';
      ctx.fillText(text, RECORD_WIDTH * 0.5, RECORD_HEIGHT * 0.22);
      ctx.restore();
    }
  }

  private drawBanner(
    ctx: CanvasRenderingContext2D,
    text: string,
    y: number,
    bg: string,
    border: string,
    fg: string,
  ): number {
    ctx.font = `800 16px ${FONT_FAMILY}`;
    const textW = Math.min(ctx.measureText(text).width, 520);
    const w = textW + 44;
    const h = 38;
    const x = (RECORD_WIDTH - w) * 0.5;

    drawRoundRectPath(ctx, x, y, w, h, 12);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = border;
    ctx.stroke();

    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(truncateText(ctx, text, w - 24), RECORD_WIDTH * 0.5, y + h * 0.5 + 1);

    return y + h + 8;
  }

  private drawHudEventLog(ctx: CanvasRenderingContext2D, sim: RaceSimulation): void {
    const logLen = sim.eventLog.length;
    if (logLen === 0) return;

    const start = Math.max(0, logLen - 5);
    const count = logLen - start;
    const lineH = 20;
    const w = 376;
    const h = count * lineH + 18;
    const x = RECORD_WIDTH - 14 - w;
    const y = RECORD_HEIGHT - 16 - h;

    drawRoundRectPath(ctx, x, y, w, h, 14);
    ctx.fillStyle = 'rgba(16, 14, 26, 0.78)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.stroke();

    ctx.font = `600 12.5px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (let i = 0; i < count; i++) {
      const entry = sim.eventLog[start + i];
      ctx.fillStyle = entry.color;
      ctx.fillText(truncateText(ctx, entry.text, w - 24), x + 12, y + 10 + i * lineH);
    }
  }

  private drawFinishModalOverlay(
    ctx: CanvasRenderingContext2D,
    sim: RaceSimulation,
    config: RaceConfig,
  ): void {
    // 반투명 딤 배경 (뒤쪽 우승 세리머니가 보이도록 적절히 투명도 유지)
    ctx.fillStyle = 'rgba(10, 8, 20, 0.62)';
    ctx.fillRect(0, 0, RECORD_WIDTH, RECORD_HEIGHT);

    const winCnt = sim.winners.length;
    const elimCnt = sim.eliminated.length;
    const useTwoCols = winCnt > 10;
    const maxVisible = useTwoCols ? 16 : 10;
    const displayWinners = sim.winners.slice(0, maxVisible);
    const extraWinners = Math.max(0, winCnt - maxVisible);

    const cardW = useTwoCols ? 680 : 580;
    const rowH = 38;
    const rowsCount = useTwoCols ? Math.ceil(displayWinners.length / 2) : Math.max(1, displayWinners.length);
    const listH = rowsCount * rowH + (extraWinners > 0 ? 24 : 0);
    const elimH = elimCnt > 0 ? 30 : 0;
    const cardH = Math.min(RECORD_HEIGHT - 44, 114 + listH + elimH + 20);
    const cardX = (RECORD_WIDTH - cardW) * 0.5;
    const cardY = (RECORD_HEIGHT - cardH) * 0.5;

    // 결과 카드 박스
    drawRoundRectPath(ctx, cardX, cardY, cardW, cardH, 20);
    ctx.fillStyle = 'rgba(24, 20, 40, 0.95)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffcd46';
    ctx.stroke();

    // 타이틀
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `900 24px ${FONT_FAMILY}`;
    ctx.fillStyle = '#ffe873';
    ctx.fillText('🎊 스피키 달리기 추첨 결과 🎊', RECORD_WIDTH * 0.5, cardY + 20);

    // 서브 요약
    ctx.font = `600 13.5px ${FONT_FAMILY}`;
    ctx.fillStyle = '#cdd7eb';
    ctx.fillText(
      `참가 ${sim.racers.count}명 · 선착순 ${config.winnerCount}명 추첨 · 당첨 ${winCnt}명 · 트랙 이탈 실격 ${elimCnt}명`,
      RECORD_WIDTH * 0.5,
      cardY + 54,
    );

    const listStartY = cardY + 86;
    const padX = 22;

    if (winCnt === 0) {
      ctx.font = `800 15px ${FONT_FAMILY}`;
      ctx.fillStyle = '#ff8282';
      ctx.fillText('전원 트랙 밖 실격으로 당첨자가 없습니다!', RECORD_WIDTH * 0.5, listStartY + 12);
    } else if (useTwoCols) {
      const colGap = 10;
      const colW = (cardW - padX * 2 - colGap) * 0.5;
      for (let i = 0; i < displayWinners.length; i++) {
        const w = displayWinners[i];
        const col = i % 2;
        const row = Math.floor(i / 2);
        const rx = cardX + padX + col * (colW + colGap);
        const ry = listStartY + row * rowH;
        this.drawWinnerRow(ctx, rx, ry, colW, rowH - 6, w.rank, w.name, w.finishTime, w.accentHex, 14);
      }
    } else {
      const rowW = cardW - padX * 2;
      for (let i = 0; i < displayWinners.length; i++) {
        const w = displayWinners[i];
        const ry = listStartY + i * rowH;
        this.drawWinnerRow(ctx, cardX + padX, ry, rowW, rowH - 6, w.rank, w.name, w.finishTime, w.accentHex, 15.5);
      }
    }

    let cursorY = listStartY + rowsCount * rowH + 2;
    if (extraWinners > 0) {
      ctx.textAlign = 'center';
      ctx.font = `700 13px ${FONT_FAMILY}`;
      ctx.fillStyle = '#b4c2e0';
      ctx.fillText(`… 외 당첨자 ${extraWinners}명`, RECORD_WIDTH * 0.5, cursorY);
      cursorY += 22;
    }

    if (elimCnt > 0) {
      const sampleNames = sim.eliminated.slice(0, 8).map((e) => e.name).join(', ');
      const extra = elimCnt > 8 ? ` 외 ${elimCnt - 8}명` : '';
      ctx.textAlign = 'center';
      ctx.font = `600 12.5px ${FONT_FAMILY}`;
      ctx.fillStyle = '#ff9191';
      ctx.fillText(
        truncateText(ctx, `💥 실격자 (${elimCnt}명): ${sampleNames}${extra}`, cardW - 44),
        RECORD_WIDTH * 0.5,
        cursorY + 6,
      );
    }
  }

  private drawWinnerRow(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    rank: number,
    name: string,
    finishTime: number,
    accentHex: string,
    fontSize: number,
  ): void {
    drawRoundRectPath(ctx, x, y, w, h, 10);
    ctx.fillStyle = 'rgba(46, 38, 72, 0.92)';
    ctx.fill();

    const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : '🏅';
    const cy = y + h * 0.5;

    ctx.beginPath();
    ctx.arc(x + 18, cy, 5, 0, Math.PI * 2);
    ctx.fillStyle = accentHex;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.stroke();

    ctx.textBaseline = 'middle';
    ctx.font = `700 13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#a5f0be';
    ctx.textAlign = 'right';
    const timeText = `${finishTime.toFixed(2)}초`;
    ctx.fillText(timeText, x + w - 12, cy);

    ctx.font = `800 ${fontSize}px ${FONT_FAMILY}`;
    ctx.fillStyle = '#fff2b4';
    ctx.textAlign = 'left';
    const label = `${medal} ${rank}등  ${name}`;
    ctx.fillText(truncateText(ctx, label, w - 102), x + 31, cy);
  }

  private startStatusTimer(): void {
    this.clearStatusTimer();
    this.statusTimerId = window.setInterval(() => {
      if (!this.isActive) return;
      const now = performance.now();
      const pausedExtra = this.paused && this.pausedStartedAtMs > 0 ? now - this.pausedStartedAtMs : 0;
      this.elapsedSec = Math.max(0, (now - this.startedAtMs - this.pausedAccumMs - pausedExtra) / 1000);

      if (this.state === 'finishing') {
        const rem = (this.finishDeadlineMs - now) / 1000;
        this.remainingTailSec = Math.max(0, rem);
        if (rem <= 0) {
          this.stopAndDownload();
          return;
        }
      }
      this.emitState();
    }, 100);
  }

  private clearStatusTimer(): void {
    if (this.statusTimerId !== null) {
      window.clearInterval(this.statusTimerId);
      this.statusTimerId = null;
    }
  }

  private stopInternal(save: boolean): void {
    this.clearStatusTimer();
    const session = this.session;
    this.session = null;
    this.paused = false;
    this.remainingTailSec = 0;

    if (session && !session.stopped) {
      session.shouldSave = save;
      if (session.recorder.state !== 'inactive') {
        try {
          session.recorder.stop();
          return;
        } catch {
          // stop 예외 시 아래 수동 정리
        }
      }
      this.stopSessionTracks(session);
      session.chunks = [];
      session.stopped = true;
    }

    if (!save && this.state !== 'error') {
      this.state = 'idle';
      this.emitState();
    }
  }

  private stopSessionTracks(session: RecorderSession): void {
    for (const track of session.videoStream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore
      }
    }
  }

  private triggerDownload(url: string, filename: string): void {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  private revokeLastUrl(): void {
    if (this.lastDownloadUrl) {
      URL.revokeObjectURL(this.lastDownloadUrl);
      this.lastDownloadUrl = null;
    }
  }

  dispose(): void {
    this.stopInternal(false);
    this.revokeLastUrl();
    this.compositeCanvas = null;
    this.compositeCtx = null;
    this.overlayCanvas = null;
    this.overlayCtx = null;
  }
}
