import { clamp } from '../core/math';
import { RaceSimulation } from '../core/simulation';
import { RecordingSnapshot } from '../recording/raceRecorder';
import { CameraDirector } from '../render/cameraDirector';
import { NameplateMode, RACER_STATE, RaceConfig } from '../types';

export interface HudActions {
  onCycleCamera: () => void;
  onFocusRacer: (racerId: number) => void;
  onTogglePause: () => void;
  onSetSpeed: (scale: number) => void;
  onCycleNameplates: () => void;
  onToggleMute: () => void;
  onStopAndSaveRecording: () => void;
  onRestart: () => void;
  onOpenSetup: () => void;
}

/**
 * DOM/CSS GPU 합성 레이어 HUD + 소형 2D Canvas 미니 진행 바
 * - 15Hz 스로틀링 업데이트로 60~120fps 3D 루프에 Zero 간섭
 */
export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly actions: HudActions;

  private timerEl!: HTMLElement;
  private statsLineEl!: HTMLElement;
  private camLineEl!: HTMLElement;
  private progressCanvas!: HTMLCanvasElement;
  private progressCtx!: CanvasRenderingContext2D;
  private lbPanelEl!: HTMLElement;
  private lbTitleEl!: HTMLElement;
  private lbToggleEl!: HTMLElement;
  private lbListEl!: HTMLElement;
  private lbCollapsed = false;
  private countdownEl!: HTMLElement;
  private carWarnEl!: HTMLElement;
  private ceoSearchEl!: HTMLElement;
  private ceoAbductEl!: HTMLElement;
  private winnerBannerEl!: HTMLElement;
  private finishFocusEl!: HTMLElement;
  private logEl!: HTMLElement;
  private btnPause!: HTMLButtonElement;
  private btnMute!: HTMLButtonElement;
  private btnLabels!: HTMLButtonElement;
  private btnRecStop!: HTMLButtonElement;
  private recBadgeEl!: HTMLElement;
  private recDotEl!: HTMLElement;
  private recTextEl!: HTMLElement;
  private speedBtns: HTMLButtonElement[] = [];

  // Zero-DOM-Churn 재사용 노드 풀 (innerHTML 0회!)
  private lbRows: Array<{
    row: HTMLDivElement;
    dot: HTMLSpanElement;
    name: HTMLSpanElement;
    right: HTMLSpanElement;
    racerId: number;
  }> = [];
  private logRows: HTMLDivElement[] = [];

  visible = true;

  constructor(root: HTMLElement, actions: HudActions) {
    this.root = root;
    this.actions = actions;
    this.buildDom();
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <div class="hud-panel hud-status">
        <div class="hud-title-row">
          <span class="hud-title">🏁 스피키 3D 경주 추첨</span>
          <span class="hud-timer" id="hud-timer">00:00.0</span>
        </div>
        <div class="hud-stats-line" id="hud-stats">당첨: 0 / 3명 · 생존: 0 · 실격: 0</div>
        <div class="hud-cam-line" id="hud-cam">🎬 출발 준비 | 1x</div>
        <canvas class="hud-progress-canvas" id="hud-prog" width="352" height="18"></canvas>
      </div>

      <div class="hud-rec-badge" id="hud-rec-badge" style="display:none">
        <span class="rec-dot" id="hud-rec-dot"></span>
        <span id="hud-rec-text">REC 00:00</span>
      </div>

      <div class="hud-panel hud-leaderboard" id="hud-lb-panel">
        <button type="button" class="hud-lb-header" id="hud-lb-header" aria-expanded="true">
          <span class="hud-lb-title" id="hud-lb-title">📊 실시간 순위</span>
          <span class="hud-lb-toggle" id="hud-lb-toggle">▴</span>
        </button>
        <div class="hud-lb-list" id="hud-lb-list"></div>
      </div>

      <div class="hud-center-stack">
        <div class="hud-banner ceo-search" id="hud-ceo-search" style="display:none">대표님이 버터로 납치해갈 대상을 탐색 중...</div>
        <div class="hud-banner ceo-abduct" id="hud-ceo-abduct" style="display:none"></div>
        <div class="hud-banner car-warn" id="hud-car-warn" style="display:none">⚠ 전방 역주행 자동차 출현! 조심하세요! ⚠</div>
        <div class="hud-banner winner-banner" id="hud-winner-banner" style="display:none"></div>
        <div class="hud-banner finish-focus" id="hud-finish-focus" style="display:none"></div>
      </div>

      <div class="hud-countdown" id="hud-countdown" style="display:none">3</div>

      <div class="hud-panel hud-log" id="hud-log" style="display:none"></div>

      <div class="hud-bottom-bar">
        <div class="hud-shortcuts">
          [C] 카메라 · [Tab/←→] 참가자 · [Space] 정지 · [1/2/3] 배속 · [N] 이름표 · [M] 음소거 · [-/+] BGM · [R] 재추첨 · [ESC] 설정
        </div>
        <div class="hud-btn-group">
          <button class="hud-mini-btn" id="hbtn-cam">📷 카메라</button>
          <button class="hud-mini-btn" id="hbtn-pause">⏸ 정지</button>
          <button class="hud-mini-btn active" data-spd="1">1x</button>
          <button class="hud-mini-btn" data-spd="2">2x</button>
          <button class="hud-mini-btn" data-spd="4">4x</button>
          <button class="hud-mini-btn" id="hbtn-labels">🏷 스마트</button>
          <button class="hud-mini-btn" id="hbtn-mute">🔊</button>
          <button class="hud-mini-btn rec-stop" id="hbtn-rec-stop" style="display:none">⏹ 녹화 저장</button>
          <button class="hud-mini-btn" id="hbtn-restart">🔄 재추첨</button>
          <button class="hud-mini-btn" id="hbtn-setup">⚙ 설정</button>
        </div>
      </div>
    `;

    this.timerEl = this.root.querySelector('#hud-timer')!;
    this.statsLineEl = this.root.querySelector('#hud-stats')!;
    this.camLineEl = this.root.querySelector('#hud-cam')!;
    this.progressCanvas = this.root.querySelector('#hud-prog')!;
    this.progressCtx = this.progressCanvas.getContext('2d')!;
    this.lbPanelEl = this.root.querySelector('#hud-lb-panel')!;
    this.lbTitleEl = this.root.querySelector('#hud-lb-title')!;
    this.lbToggleEl = this.root.querySelector('#hud-lb-toggle')!;
    this.lbListEl = this.root.querySelector('#hud-lb-list')!;

    const lbHeader = this.root.querySelector<HTMLButtonElement>('#hud-lb-header')!;
    lbHeader.addEventListener('click', () => {
      this.lbCollapsed = !this.lbCollapsed;
      this.lbPanelEl.classList.toggle('collapsed', this.lbCollapsed);
      lbHeader.setAttribute('aria-expanded', String(!this.lbCollapsed));
      this.lbToggleEl.textContent = this.lbCollapsed ? '▾' : '▴';
    });
    this.countdownEl = this.root.querySelector('#hud-countdown')!;
    this.carWarnEl = this.root.querySelector('#hud-car-warn')!;
    this.ceoSearchEl = this.root.querySelector('#hud-ceo-search')!;
    this.ceoAbductEl = this.root.querySelector('#hud-ceo-abduct')!;
    this.winnerBannerEl = this.root.querySelector('#hud-winner-banner')!;
    this.finishFocusEl = this.root.querySelector('#hud-finish-focus')!;
    this.logEl = this.root.querySelector('#hud-log')!;

    this.btnPause = this.root.querySelector('#hbtn-pause')!;
    this.btnMute = this.root.querySelector('#hbtn-mute')!;
    this.btnLabels = this.root.querySelector('#hbtn-labels')!;
    this.btnRecStop = this.root.querySelector('#hbtn-rec-stop')!;
    this.recBadgeEl = this.root.querySelector('#hud-rec-badge')!;
    this.recDotEl = this.root.querySelector('#hud-rec-dot')!;
    this.recTextEl = this.root.querySelector('#hud-rec-text')!;
    this.speedBtns = Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-spd]'));

    this.root.querySelector('#hbtn-cam')!.addEventListener('click', () => this.actions.onCycleCamera());
    this.btnPause.addEventListener('click', () => this.actions.onTogglePause());
    this.btnLabels.addEventListener('click', () => this.actions.onCycleNameplates());
    this.btnMute.addEventListener('click', () => this.actions.onToggleMute());
    this.btnRecStop.addEventListener('click', () => this.actions.onStopAndSaveRecording());
    this.root.querySelector('#hbtn-restart')!.addEventListener('click', () => this.actions.onRestart());
    this.root.querySelector('#hbtn-setup')!.addEventListener('click', () => this.actions.onOpenSetup());

    for (const btn of this.speedBtns) {
      btn.addEventListener('click', () => this.actions.onSetSpeed(Number(btn.dataset.spd)));
    }

    // 순위표 Top 10 행 DOM 1회 생성 (재사용)
    for (let i = 0; i < 10; i++) {
      const row = document.createElement('div');
      row.className = 'hud-lb-row';
      row.style.display = 'none';
      const left = document.createElement('div');
      left.className = 'hud-lb-left';
      const dot = document.createElement('span');
      dot.className = 'hud-dot';
      const name = document.createElement('span');
      name.className = 'hud-lb-name';
      left.appendChild(dot);
      left.appendChild(name);
      const right = document.createElement('span');
      right.className = 'hud-lb-right';
      row.appendChild(left);
      row.appendChild(right);
      const entry = { row, dot, name, right, racerId: -1 };
      row.addEventListener('click', () => {
        if (entry.racerId >= 0) this.actions.onFocusRacer(entry.racerId);
      });
      this.lbListEl.appendChild(row);
      this.lbRows.push(entry);
    }

    // 이벤트 로그 5줄 DOM 1회 생성
    for (let i = 0; i < 5; i++) {
      const div = document.createElement('div');
      div.style.display = 'none';
      this.logEl.appendChild(div);
      this.logRows.push(div);
    }
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.root.style.display = v ? 'block' : 'none';
  }

  updateRecording(snap: RecordingSnapshot): void {
    const mins = Math.floor(snap.elapsedSec / 60);
    const secs = Math.floor(snap.elapsedSec % 60);
    const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    this.recBadgeEl.classList.remove('saved', 'error', 'paused');
    this.recDotEl.style.display = 'inline-block';

    if (snap.state === 'recording') {
      this.recBadgeEl.style.display = 'inline-flex';
      this.btnRecStop.style.display = 'inline-block';
      if (snap.paused) {
        this.recBadgeEl.classList.add('paused');
        this.recTextEl.textContent = `REC 일시정지 ${timeStr}`;
      } else {
        this.recTextEl.textContent = `REC ${timeStr}`;
      }
    } else if (snap.state === 'finishing') {
      const rem = Math.max(1, Math.ceil(snap.remainingTailSec));
      this.recBadgeEl.style.display = 'inline-flex';
      this.btnRecStop.style.display = 'inline-block';
      this.recTextEl.textContent = `REC 종료까지 ${rem}초`;
    } else if (snap.state === 'saving') {
      this.recBadgeEl.style.display = 'inline-flex';
      this.btnRecStop.style.display = 'none';
      this.recDotEl.style.display = 'none';
      this.recTextEl.textContent = '⏳ 녹화 파일 저장 중...';
    } else if (snap.state === 'saved') {
      this.recBadgeEl.style.display = 'inline-flex';
      this.recBadgeEl.classList.add('saved');
      this.btnRecStop.style.display = 'none';
      this.recDotEl.style.display = 'none';
      this.recTextEl.textContent = '✅ 녹화 저장 완료';
    } else if (snap.state === 'error') {
      this.recBadgeEl.style.display = 'inline-flex';
      this.recBadgeEl.classList.add('error');
      this.btnRecStop.style.display = 'none';
      this.recDotEl.style.display = 'none';
      this.recTextEl.textContent = '⚠ 녹화 오류';
    } else {
      this.recBadgeEl.style.display = 'none';
      this.btnRecStop.style.display = 'none';
    }
  }

  update(
    sim: RaceSimulation,
    config: RaceConfig,
    cam: CameraDirector,
    paused: boolean,
    speedScale: number,
    muted: boolean,
  ): void {
    if (!this.visible) return;

    // 1. 경과 시간 & 카운트
    const mins = Math.floor(sim.elapsed / 60);
    const secs = sim.elapsed % 60;
    this.timerEl.textContent = `${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
    this.statsLineEl.textContent =
      `당첨: ${sim.winners.length} / ${config.winnerCount}명   생존: ${sim.aliveCount}   실격: ${sim.eliminated.length}`;

    const camDesc = cam.currentMode === 'auto' ? `🎬 ${cam.autoShotLabel}` : `카메라: ${cam.currentModeLabel}`;
    this.camLineEl.textContent = `${camDesc}  |  ${speedScale}x${paused ? ' [일시정지]' : ''}`;
    this.camLineEl.classList.toggle('focus-alert', cam.finishFocusRacerId !== null);

    // 2. 미니 트랙 진행 바 (Canvas 2D — 500명도 <0.1ms)
    this.drawProgressBar(sim);

    // 4. 우상단 실시간 순위표 (Top 10 DOM 재사용)
    this.lbTitleEl.textContent = `📊 실시간 순위 (선착순 ${config.winnerCount}명 · 총 ${sim.racers.count}명)`;
    const standings = sim.computeStandings();
    const showN = Math.min(10, sim.racers.count);
    const pool = sim.racers;
    const totalLen = Math.max(sim.track.totalLength, 1.0);

    for (let idx = 0; idx < 10; idx++) {
      const slot = this.lbRows[idx];
      if (idx >= showN) {
        slot.row.style.display = 'none';
        slot.racerId = -1;
        continue;
      }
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

      slot.racerId = id;
      slot.row.style.display = 'flex';
      slot.row.style.color = col;
      slot.dot.style.background = pool.accentHexes[id];
      slot.name.textContent = badge;
      slot.right.textContent = right;
    }

    // 5. 중앙 알림 (카운트다운 / 역주행 경고 / 당첨 / 골인직전)
    if (sim.phase === 'COUNTDOWN') {
      const cdNum = Math.max(1, Math.ceil(sim.countdown));
      const isGo = sim.countdown <= 0.35;
      this.countdownEl.style.display = 'block';
      this.countdownEl.textContent = isGo ? 'GO!!' : String(cdNum);
      this.countdownEl.classList.toggle('go', isGo);
    } else {
      this.countdownEl.style.display = 'none';
    }

    this.ceoSearchEl.style.display = sim.isCeoSearching ? 'block' : 'none';
    if (sim.ceoAbductBannerTimer > 0 && sim.ceoAbductBannerText) {
      this.ceoAbductEl.style.display = 'block';
      this.ceoAbductEl.textContent = sim.ceoAbductBannerText;
    } else {
      this.ceoAbductEl.style.display = 'none';
    }

    this.carWarnEl.style.display = sim.carWarningTimer > 0 ? 'block' : 'none';

    if (sim.winnerBannerTimer > 0 && sim.winnerBannerText) {
      this.winnerBannerEl.style.display = 'block';
      this.winnerBannerEl.textContent = sim.winnerBannerText;
      this.finishFocusEl.style.display = 'none';
    } else if (cam.finishFocusRacerId !== null && sim.phase === 'RACING') {
      const fid = cam.finishFocusRacerId;
      const rem = Math.max(0, sim.track.totalLength - pool.s[fid]);
      this.winnerBannerEl.style.display = 'none';
      this.finishFocusEl.style.display = 'block';
      this.finishFocusEl.textContent = `🔥 골인 직전 포커스! ${pool.names[fid]} (남은 ${rem.toFixed(0)}m)`;
    } else {
      this.winnerBannerEl.style.display = 'none';
      this.finishFocusEl.style.display = 'none';
    }

    // 6. 우하단 실시간 이벤트 로그 (DOM 재사용)
    const logLen = sim.eventLog.length;
    if (logLen > 0) {
      this.logEl.style.display = 'flex';
      const start = Math.max(0, logLen - 5);
      for (let i = 0; i < 5; i++) {
        const idx = start + i;
        const row = this.logRows[i];
        if (idx < logLen) {
          const entry = sim.eventLog[idx];
          row.style.display = 'block';
          row.style.color = entry.color;
          row.textContent = entry.text;
        } else {
          row.style.display = 'none';
        }
      }
    } else {
      this.logEl.style.display = 'none';
    }

    // 7. 하단 버튼 상태 동기화
    this.btnPause.textContent = paused ? '▶ 재개' : '⏸ 정지';
    this.btnPause.classList.toggle('active', paused);
    this.btnMute.textContent = muted ? '🔇' : '🔊';
    this.btnLabels.textContent = this.labelModeText(config.nameplateMode);
    for (const btn of this.speedBtns) {
      btn.classList.toggle('active', Number(btn.dataset.spd) === speedScale);
    }
  }

  private labelModeText(mode: NameplateMode): string {
    if (mode === 'smart') return '🏷 스마트';
    if (mode === 'all') return '🏷 전체';
    return '🏷 숨김';
  }

  private drawProgressBar(sim: RaceSimulation): void {
    const ctx = this.progressCtx;
    const w = this.progressCanvas.width;
    const h = this.progressCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // 트랙 바 배경
    ctx.fillStyle = 'rgba(50, 48, 68, 0.92)';
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, 8);
    ctx.fill();

    // 결승선 골드 바
    ctx.fillStyle = 'rgba(255, 215, 80, 0.9)';
    ctx.beginPath();
    ctx.roundRect(w - 7, 0, 7, h, 3);
    ctx.fill();

    const totalLen = Math.max(sim.track.totalLength, 1.0);
    const pool = sim.racers;
    const n = pool.count;
    const dotR = n > 120 ? 3.0 : n > 40 ? 4.0 : 5.0;
    const cy = h * 0.5;

    for (let i = 0; i < n; i++) {
      if (pool.state[i] === RACER_STATE.ELIMINATED) continue;
      const frac = clamp(pool.s[i] / totalLen, 0, 1);
      const px = 4 + frac * (w - 10);
      ctx.fillStyle = pool.accentHexes[i];
      ctx.beginPath();
      ctx.arc(px, cy, dotR, 0, Math.PI * 2);
      ctx.fill();
      if (n <= 80) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // 역주행 차 빨간 마커
    ctx.fillStyle = '#ff4141';
    for (let i = 0; i < sim.cars.length; i++) {
      const cs = sim.cars[i].s;
      if (cs >= 0 && cs <= totalLen) {
        const px = 4 + (cs / totalLen) * (w - 10);
        ctx.fillRect(px - 4, 2, 8, h - 4);
      }
    }

    // 대표님 각그랜저 블랙+골드 마커
    if (sim.ceoCar && sim.ceoCar.phase !== 'IDLE' && sim.ceoCar.phase !== 'DONE') {
      const frac = clamp(sim.ceoCar.s / totalLen, 0, 1);
      const px = 4 + frac * (w - 10);
      ctx.fillStyle = '#141418';
      ctx.fillRect(px - 5, 1, 10, h - 2);
      ctx.strokeStyle = '#ffe052';
      ctx.lineWidth = 2;
      ctx.strokeRect(px - 5, 1, 10, h - 2);
    }
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
