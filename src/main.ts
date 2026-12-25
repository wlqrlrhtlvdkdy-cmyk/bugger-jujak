import './ui/styles.css';
import { SoundManager } from './audio/soundManager';
import { clamp } from './core/math';
import { RaceSimulation } from './core/simulation';
import { RaceRecorder } from './recording/raceRecorder';
import { RaceWebGPUApp } from './render/webgpuApp';
import { ActiveDrawSession, NameplateMode, RaceConfig } from './types';
import { FinishModal } from './ui/FinishModal';
import { HistoryModal } from './ui/HistoryModal';
import { HudOverlay } from './ui/HudOverlay';
import { SetupModal } from './ui/SetupModal';
import {
  decodeArcaHashPayload,
  filterArcaAuthors,
  payloadToAuthors,
} from './utils/arcaCommentParser';
import {
  abortDrawHistory,
  abortDrawHistoryBeacon,
  completeDrawHistory,
  flushStalePendingDraw,
  startDrawHistory,
} from './utils/historyApi';

const FIXED_DT = 1 / 60;
const HUD_INTERVAL_SEC = 0.065; // ~15Hz DOM 갱신
const FINISH_RECORD_TAIL_SEC = 10; // 추첨 종료 후 추가 녹화 시간(초)

class RaceRaffleController {
  private readonly canvas: HTMLCanvasElement;
  private readonly app: RaceWebGPUApp;
  private readonly sound = new SoundManager();
  private readonly recorder: RaceRecorder;
  private readonly setupModal: SetupModal;
  private readonly finishModal: FinishModal;
  private readonly historyModal: HistoryModal;
  private readonly hud: HudOverlay;

  private sim: RaceSimulation | null = null;
  private config: RaceConfig | null = null;
  private pendingImportNotice: string | null = null;
  private inSetup = true;
  private isLoadingRace = false;
  private paused = false;
  private speedScale = 1;
  private showHud = true;

  // 서버 추첨 히스토리 세션 관리
  private drawRunSeq = 0;
  private activeDrawSession: ActiveDrawSession | null = null;
  private activeDrawStartPromise: Promise<ActiveDrawSession | null> | null = null;
  private activeDrawFinalized = true;
  private pendingHistorySync: Promise<unknown> | null = null;

  private simAccumulator = 0;
  private hudAccumulator = 0;
  private nextFrameMs = 0;
  private lastRenderMs = 0;
  private rafId = 0;

  // 마우스/터치 오빗 & 핀치 줌 제어
  private dragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private activeTouchMode: 'none' | 'orbit' | 'pinch' = 'none';
  private lastTouchX = 0;
  private lastTouchY = 0;
  private lastPinchDist = 0;

  constructor() {
    this.canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
    const hudRoot = document.getElementById('hud-root') as HTMLElement;
    const modalRoot = document.getElementById('modal-root') as HTMLElement;

    this.app = new RaceWebGPUApp(this.canvas);
    this.setupModal = new SetupModal(modalRoot);
    this.finishModal = new FinishModal(modalRoot);
    this.historyModal = new HistoryModal(modalRoot);
    this.hud = new HudOverlay(hudRoot, {
      onCycleCamera: () => this.app.cameraDirector.cycleMode(),
      onFocusRacer: (id) => {
        if (this.sim) this.app.cameraDirector.focusRacer(id, this.sim.racers.count);
      },
      onTogglePause: () => this.togglePause(),
      onSetSpeed: (s) => { this.speedScale = s; },
      onCycleNameplates: () => this.cycleNameplates(),
      onToggleMute: () => this.toggleMute(),
      onStopAndSaveRecording: () => this.recorder.stopAndDownload(),
      onRestart: () => { void this.restartRace(); },
      onOpenSetup: () => this.openSetup(),
    });
    this.hud.setVisible(false);

    this.recorder = new RaceRecorder((snap) => {
      this.hud.updateRecording(snap);
      if (this.finishModal.isOpen) {
        this.finishModal.updateRecording(snap);
      }
    });

    this.bindInputs();
  }

  async boot(): Promise<void> {
    void flushStalePendingDraw();
    await this.app.init();
    this.consumeArcaHashImport();
    window.addEventListener('hashchange', () => {
      if (this.consumeArcaHashImport() && this.inSetup) {
        this.openSetup();
      }
    });
    this.openSetup();
    this.nextFrameMs = 0;
    this.lastRenderMs = 0;
    this.rafId = requestAnimationFrame(this.loop);
  }

  private consumeArcaHashImport(): boolean {
    const payload = decodeArcaHashPayload(window.location.hash);
    if (!payload) return false;

    const site = payload.site === 'dc' ? 'dc' : 'arca';
    const rawAuthors = payloadToAuthors(payload);
    let parsed = filterArcaAuthors(
      rawAuthors,
      payload.articleAuthor ?? null,
      payload.title ?? null,
      { dedupe: true, excludeArticleAuthor: true, excludeGuests: false },
      site,
      payload.articleAuthorKey ?? null,
    );
    if (parsed.names.length === 0 && rawAuthors.length > 0) {
      parsed = filterArcaAuthors(
        rawAuthors,
        payload.articleAuthor ?? null,
        payload.title ?? null,
        { dedupe: true, excludeArticleAuthor: false, excludeGuests: false },
        site,
        payload.articleAuthorKey ?? null,
      );
    }

    // URL 해시 정리 (새로고침 시 중복 적용 방지)
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      // ignore
    }

    if (parsed.names.length === 0) return false;

    this.config = {
      participants: parsed.names,
      winnerCount: this.config ? Math.min(this.config.winnerCount, parsed.names.length) : Math.min(3, parsed.names.length),
      targetDuration: this.config ? this.config.targetDuration : 60,
      carFrequency: this.config ? this.config.carFrequency : 'normal',
      avatarMode: this.config ? this.config.avatarMode : 'mix',
      nameplateMode: this.config ? this.config.nameplateMode : 'all',
      qualityPreset: this.config ? this.config.qualityPreset : 'high',
      targetFps: this.config ? this.config.targetFps : 60,
      recordVideo: this.config ? this.config.recordVideo : false,
    };
    this.pendingImportNotice =
      site === 'dc'
        ? `디시 댓글 ${parsed.names.length}명 불러옴 (식별코드 중복제거)`
        : `아카 댓글 ${parsed.names.length}명 불러옴 (고정 ${parsed.fixedCount} · 반고 ${parsed.semiCount})`;
    return true;
  }

  private openSetup(): void {
    this.abortActiveDraw();
    if (this.recorder.isFinishing) {
      this.recorder.stopAndDownload();
    } else {
      this.recorder.cancel();
    }
    this.inSetup = true;
    this.paused = false;
    this.finishModal.hide();
    this.historyModal.hide();
    this.hud.setVisible(false);
    this.sound.stopBgm();
    const notice = this.pendingImportNotice;
    this.pendingImportNotice = null;
    this.setupModal.show(
      this.config,
      this.app.backendName,
      (cfg) => {
        void this.startRace(cfg);
      },
      notice,
      () => { void this.openHistoryModal(); },
    );
  }

  private async openHistoryModal(): Promise<void> {
    if (this.pendingHistorySync) {
      await Promise.race([
        this.pendingHistorySync.catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    }
    this.historyModal.show();
  }

  private beginDrawHistory(cfg: RaceConfig): void {
    const seq = ++this.drawRunSeq;
    this.activeDrawSession = null;
    this.activeDrawFinalized = false;

    const startPromise = startDrawHistory(
      cfg.participants,
      cfg.winnerCount,
      cfg.targetDuration,
    ).then((session) => {
      if (seq === this.drawRunSeq) {
        this.activeDrawSession = session;
      }
      return session;
    });
    this.activeDrawStartPromise = startPromise;
  }

  private completeActiveDraw(sim: RaceSimulation): void {
    if (this.activeDrawFinalized) return;
    this.activeDrawFinalized = true;

    const promise = this.activeDrawStartPromise;
    const immediateSession = this.activeDrawSession;
    const winners = sim.winners.map((w) => w.name);
    const eliminated = sim.eliminated.map((e) => e.name);

    this.activeDrawSession = null;
    this.activeDrawStartPromise = null;

    if (immediateSession) {
      this.pendingHistorySync = completeDrawHistory(immediateSession, winners, eliminated);
    } else if (promise) {
      this.pendingHistorySync = promise.then((session) => {
        if (session) {
          return completeDrawHistory(session, winners, eliminated);
        }
        return false;
      });
    }
  }

  private abortActiveDraw(): void {
    if (this.activeDrawFinalized) return;
    this.activeDrawFinalized = true;

    const promise = this.activeDrawStartPromise;
    const immediateSession = this.activeDrawSession;

    this.activeDrawSession = null;
    this.activeDrawStartPromise = null;

    if (immediateSession) {
      this.pendingHistorySync = abortDrawHistory(immediateSession);
    } else if (promise) {
      this.pendingHistorySync = promise.then((session) => {
        if (session) {
          return abortDrawHistory(session);
        }
        return false;
      });
    }
  }

  private abortActiveDrawOnUnload(): void {
    if (this.activeDrawFinalized) return;
    const session = this.activeDrawSession;
    if (!session) return;
    this.activeDrawFinalized = true;
    this.activeDrawSession = null;
    this.activeDrawStartPromise = null;
    abortDrawHistoryBeacon(session);
  }

  private async startRace(cfg: RaceConfig): Promise<void> {
    if (this.isLoadingRace) return;
    this.isLoadingRace = true;
    this.abortActiveDraw();
    try {
      if (this.recorder.isFinishing) {
        this.recorder.stopAndDownload();
      } else {
        this.recorder.cancel();
      }

      const nextConfig: RaceConfig = { ...cfg };
      await this.sound.unlockAndInit();
      this.sound.stopCeoSiren();

      const nextSim = new RaceSimulation(nextConfig, {
        onCarHit: () => this.sound.playPpyong(),
        onCarSpawn: () => this.sound.playHonk(),
        onCountdownTick: (tick) => this.sound.playCountdown(tick),
        onCeoCarSpawn: () => this.sound.startCeoSiren(),
        onCeoCarAbduct: () => {
          this.sound.stopCeoSiren();
          this.sound.playCeoAbduct();
        },
        onRaceFinished: () => this.sound.stopCeoSiren(),
      });

      await this.app.loadRace(nextSim, nextConfig);

      this.config = nextConfig;
      this.sim = nextSim;
      this.beginDrawHistory(nextConfig);
      this.setupModal.hide();
      this.finishModal.hide();
      this.historyModal.hide();
      this.inSetup = false;
      this.paused = false;
      this.sound.setPaused(false);
      this.speedScale = 1;
      this.simAccumulator = 0;
      this.hudAccumulator = 0;
      this.showHud = true;
      this.hud.setVisible(true);
      this.sound.startBgm();
      this.nextFrameMs = 0;
      this.lastRenderMs = 0;

      if (nextConfig.recordVideo) {
        const audioStream = await this.sound.getRecordingAudioStream();
        const started = this.recorder.start(nextConfig.targetFps, audioStream);
        if (started) {
          this.recorder.updateOverlay(
            nextSim,
            nextConfig,
            this.app.cameraDirector,
            this.showHud,
            false,
            this.paused,
            this.speedScale,
          );
          this.recorder.captureFrame(this.canvas);
        }
      }
    } catch (err) {
      console.error('경주 시작 오류:', err);
      alert(`경주 시작 중 오류가 발생했습니다:\n${String(err)}`);
      this.openSetup();
    } finally {
      this.isLoadingRace = false;
    }
  }

  private async restartRace(): Promise<void> {
    if (!this.config) return;
    const nextCfg: RaceConfig = {
      ...this.config,
      trackSeed: undefined,
    };
    await this.startRace(nextCfg);
  }

  private togglePause(): void {
    if (this.inSetup) return;
    this.paused = !this.paused;
    this.sound.setPaused(this.paused);
    this.recorder.setPaused(this.paused);
  }

  private toggleMute(): void {
    const muted = this.sound.toggleMute();
    this.sim?.addEvent(muted ? '🔇 사운드 음소거' : '🔊 사운드 켜짐', '#b4dcff');
  }

  private cycleNameplates(): void {
    if (!this.config) return;
    const order: NameplateMode[] = ['smart', 'all', 'hidden'];
    const next = order[(order.indexOf(this.config.nameplateMode) + 1) % order.length];
    this.config.nameplateMode = next;
    const label = next === 'smart' ? '스마트 LOD' : next === 'all' ? '전체 표시' : '숨김';
    this.sim?.addEvent(`🏷️ 3D 이름표 모드: ${label}`, '#b4dcff');
  }

  private bindInputs(): void {
    const syncViewport = () => {
      const vv = window.visualViewport;
      const w = Math.round(vv ? vv.width : window.innerWidth);
      const h = Math.round(vv ? vv.height : window.innerHeight);
      const isPortrait = h > w;
      const isCoarsePointer = window.matchMedia?.('(pointer: coarse) and (hover: none)').matches ?? false;
      const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      const isMobile = isCoarsePointer || isMobileUa;

      const root = document.documentElement;
      root.style.setProperty('--app-width', `${w}px`);
      root.style.setProperty('--app-height', `${h}px`);
      root.classList.toggle('is-portrait', isMobile && isPortrait);
      root.classList.toggle('is-mobile', isMobile);
      this.app.resize();
    };

    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.visualViewport?.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', () => {
      setTimeout(syncViewport, 120);
      setTimeout(syncViewport, 320);
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.simAccumulator = 0;
      } else {
        this.nextFrameMs = 0;
        this.lastRenderMs = 0;
      }
    });

    // 추첨 도중 탭 닫기 / 새로고침 / 페이지 이탈 시 '추첨 중단됨'으로 기록
    window.addEventListener('pagehide', () => {
      this.abortActiveDrawOnUnload();
    });
    window.addEventListener('beforeunload', () => {
      this.abortActiveDrawOnUnload();
    });

    // 마우스 드래그 오빗 + 휠 줌
    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0 && !this.inSetup) {
        this.dragging = true;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.canvas.classList.add('dragging');
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0 && this.dragging) {
        this.dragging = false;
        this.canvas.classList.remove('dragging');
      }
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.app.cameraDirector.orbitYaw -= dx * 0.006;
      this.app.cameraDirector.orbitPitch = clamp(
        this.app.cameraDirector.orbitPitch + dy * 0.005,
        -0.45,
        0.75,
      );
    });
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.inSetup) return;
        e.preventDefault();
        const factor = e.deltaY < 0 ? 0.90 : 1.11;
        this.app.cameraDirector.zoomDist = clamp(this.app.cameraDirector.zoomDist * factor, 0.45, 2.4);
      },
      { passive: false },
    );

    // 모바일 터치: 1손가락 드래그 오빗 + 2손가락 핀치 줌
    const getPinchDist = (t0: Touch, t1: Touch): number =>
      Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);

    this.canvas.addEventListener(
      'touchstart',
      (e) => {
        if (this.inSetup) return;
        if (e.touches.length === 1) {
          this.activeTouchMode = 'orbit';
          this.lastTouchX = e.touches[0].clientX;
          this.lastTouchY = e.touches[0].clientY;
        } else if (e.touches.length >= 2) {
          this.activeTouchMode = 'pinch';
          this.lastPinchDist = Math.max(1, getPinchDist(e.touches[0], e.touches[1]));
        }
      },
      { passive: true },
    );

    this.canvas.addEventListener(
      'touchmove',
      (e) => {
        if (this.inSetup || this.activeTouchMode === 'none') return;
        e.preventDefault();
        if (e.touches.length === 1 && this.activeTouchMode === 'orbit') {
          const dx = e.touches[0].clientX - this.lastTouchX;
          const dy = e.touches[0].clientY - this.lastTouchY;
          this.lastTouchX = e.touches[0].clientX;
          this.lastTouchY = e.touches[0].clientY;
          this.app.cameraDirector.orbitYaw -= dx * 0.0075;
          this.app.cameraDirector.orbitPitch = clamp(
            this.app.cameraDirector.orbitPitch + dy * 0.006,
            -0.45,
            0.75,
          );
        } else if (e.touches.length >= 2) {
          const dist = Math.max(1, getPinchDist(e.touches[0], e.touches[1]));
          if (this.activeTouchMode === 'pinch' && this.lastPinchDist > 0) {
            const ratio = this.lastPinchDist / dist;
            this.app.cameraDirector.zoomDist = clamp(
              this.app.cameraDirector.zoomDist * ratio,
              0.45,
              2.4,
            );
          }
          this.activeTouchMode = 'pinch';
          this.lastPinchDist = dist;
        }
      },
      { passive: false },
    );

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 0) {
        this.activeTouchMode = 'none';
      } else if (e.touches.length === 1) {
        this.activeTouchMode = 'orbit';
        this.lastTouchX = e.touches[0].clientX;
        this.lastTouchY = e.touches[0].clientY;
      }
    };
    this.canvas.addEventListener('touchend', handleTouchEnd, { passive: true });
    this.canvas.addEventListener('touchcancel', handleTouchEnd, { passive: true });

    // 원본 100% 호환 키보드 단축키
    window.addEventListener('keydown', (e) => {
      if (this.historyModal.isOpen) {
        if (e.code === 'Escape') {
          this.historyModal.hide();
        }
        return;
      }
      if (this.inSetup) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const sim = this.sim;
      if (!sim) return;

      switch (e.code) {
        case 'Escape':
          this.openSetup();
          break;
        case 'Space':
          e.preventDefault();
          this.togglePause();
          break;
        case 'KeyC':
          this.app.cameraDirector.cycleMode();
          break;
        case 'Tab':
        case 'ArrowRight':
          e.preventDefault();
          this.app.cameraDirector.focusRacer(this.app.cameraDirector.focusRacerIdx + 1, sim.racers.count);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          this.app.cameraDirector.focusRacer(this.app.cameraDirector.focusRacerIdx - 1, sim.racers.count);
          break;
        case 'Digit1':
          this.speedScale = 1;
          break;
        case 'Digit2':
          this.speedScale = 2;
          break;
        case 'Digit3':
          this.speedScale = 4;
          break;
        case 'KeyH':
          this.showHud = !this.showHud;
          this.hud.setVisible(this.showHud);
          this.hudAccumulator = 0;
          break;
        case 'KeyN':
          this.cycleNameplates();
          break;
        case 'KeyM':
          this.toggleMute();
          break;
        case 'Minus':
        case 'BracketLeft': {
          const v = this.sound.adjustBgmVolume(-0.05);
          sim.addEvent(`🔉 BGM 볼륨: ${Math.round(v * 100)}%`, '#b4dcff');
          break;
        }
        case 'Equal':
        case 'BracketRight': {
          const v = this.sound.adjustBgmVolume(0.05);
          sim.addEvent(`🔊 BGM 볼륨: ${Math.round(v * 100)}%`, '#b4dcff');
          break;
        }
        case 'KeyR':
          void this.restartRace();
          break;
        case 'Enter':
        case 'NumpadEnter':
          if (sim.phase === 'FINISHED') this.openSetup();
          break;
      }
    });
  }

  private loop = (nowMs: number): void => {
    this.rafId = requestAnimationFrame(this.loop);

    if (this.inSetup || this.isLoadingRace) return;
    const sim = this.sim;
    const config = this.config;
    if (!sim || !config) return;

    // 드리프트 & 더블프레임 튐 없는 일정 간격 프레임 페이서 (30 / 60 FPS)
    const targetIntervalMs = 1000 / config.targetFps;
    if (this.nextFrameMs === 0) {
      this.nextFrameMs = nowMs + targetIntervalMs;
      this.lastRenderMs = nowMs;
    } else {
      if (nowMs + 1.5 < this.nextFrameMs) {
        return;
      }
      // 최소 0.85 * targetIntervalMs 간격을 강제하여 스파이크 직후 짧은 프레임(21ms) 튐 방지
      const nextStep = this.nextFrameMs + targetIntervalMs;
      const minNext = nowMs + targetIntervalMs * 0.85;
      this.nextFrameMs = nextStep < minNext ? nowMs + targetIntervalMs : nextStep;
    }

    const actualDt = Math.min(Math.max((nowMs - this.lastRenderMs) / 1000, 0.001), 0.1);
    this.lastRenderMs = nowMs;

    // 고정 프레임 델타 (1틱↔3틱 Judder 완전 제거! 30 FPS=정확히 2틱/프레임, 60 FPS=1틱/프레임)
    const fixedFrameDt = 1 / config.targetFps;
    if (!this.paused) {
      const baseTicks = config.targetFps === 30 ? 2 : 1;
      const ticks = baseTicks * this.speedScale;
      for (let k = 0; k < ticks; k++) {
        sim.step(FIXED_DT);
      }
    }

    try {
      // 카메라에는 고정 fixedFrameDt, FPS 통계에는 실측 actualDt 전달
      this.app.renderFrame(sim, config, fixedFrameDt, actualDt);
    } catch (err) {
      console.error('프레임 렌더링 오류:', err);
    }

    let overlayUpdated = false;
    if (sim.phase === 'FINISHED' && !this.finishModal.isOpen) {
      this.completeActiveDraw(sim);
      this.recorder.markRaceFinished(FINISH_RECORD_TAIL_SEC);
      this.finishModal.show(
        sim,
        config,
        {
          onRestart: () => { void this.restartRace(); },
          onOpenSetup: () => this.openSetup(),
          onOpenHistory: () => { void this.openHistoryModal(); },
          onStopAndSaveRecording: () => this.recorder.stopAndDownload(),
          onRedownloadRecording: () => this.recorder.redownloadLast(),
        },
        this.recorder.getSnapshot(),
      );
      this.recorder.updateOverlay(
        sim,
        config,
        this.app.cameraDirector,
        this.showHud,
        true,
        this.paused,
        this.speedScale,
      );
      overlayUpdated = true;
    }

    this.hudAccumulator -= fixedFrameDt;
    if (this.hudAccumulator <= 0) {
      this.hudAccumulator = HUD_INTERVAL_SEC;
      this.hud.update(
        sim,
        config,
        this.app.cameraDirector,
        this.paused,
        this.speedScale,
        this.sound.muted,
      );
      if (!overlayUpdated) {
        this.recorder.updateOverlay(
          sim,
          config,
          this.app.cameraDirector,
          this.showHud,
          this.finishModal.isOpen,
          this.paused,
          this.speedScale,
        );
      }
    }

    if (this.recorder.isActive) {
      this.recorder.captureFrame(this.canvas);
    }
  };

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.recorder.dispose();
    this.app.dispose();
  }
}

const controller = new RaceRaffleController();
controller.boot().catch((err) => {
  console.error('RaceRaffle WebGPU 초기화 오류:', err);
  const root = document.getElementById('modal-root');
  if (root) {
    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="finish-card">
          <div class="finish-title">초기화 오류</div>
          <div class="finish-sub">${String(err)}</div>
        </div>
      </div>
    `;
  }
});
