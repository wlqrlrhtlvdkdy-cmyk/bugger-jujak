import { RaceSimulation } from '../core/simulation';
import { RecordingSnapshot } from '../recording/raceRecorder';
import { RaceConfig } from '../types';

export interface FinishModalActions {
  onRestart: () => void;
  onOpenSetup: () => void;
  onOpenHistory?: () => void;
  onStopAndSaveRecording?: () => void;
  onRedownloadRecording?: () => void;
}

export class FinishModal {
  private readonly container: HTMLElement;
  private overlay: HTMLDivElement | null = null;
  private recBannerEl: HTMLDivElement | null = null;
  private recTextEl: HTMLSpanElement | null = null;
  private recStopBtn: HTMLButtonElement | null = null;
  private recDownloadBtn: HTMLButtonElement | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  get isOpen(): boolean {
    return this.overlay !== null;
  }

  show(
    sim: RaceSimulation,
    config: RaceConfig,
    actions: FinishModalActions,
    initialRecording?: RecordingSnapshot,
  ): void {
    if (this.overlay) return;

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';

    const winCnt = sim.winners.length;
    const elimCnt = sim.eliminated.length;

    const winnersHtml = winCnt > 0
      ? sim.winners.map((w) => {
          const medal = w.rank === 1 ? '🥇' : w.rank === 2 ? '🥈' : w.rank === 3 ? '🥉' : '🏅';
          return `
            <div class="winner-row">
              <div class="winner-left">
                <span class="hud-dot" style="background:${w.accentHex}"></span>
                <span>${medal} ${w.rank}등 &nbsp; ${this.escapeHtml(w.name)}</span>
              </div>
              <span class="winner-time">${w.finishTime.toFixed(2)}초 완주</span>
            </div>
          `;
        }).join('')
      : `<div style="text-align:center;color:#ff8282;font-weight:800;padding:18px 0;">전원 트랙 밖 실격으로 당첨자가 없습니다!</div>`;

    let elimHtml = '';
    if (elimCnt > 0) {
      const sampleNames = sim.eliminated.slice(0, 10).map((e) => e.name).join(', ');
      const extra = elimCnt > 10 ? ` 외 ${elimCnt - 10}명` : '';
      elimHtml = `<div class="elim-summary">💥 실격자 (${elimCnt}명): ${this.escapeHtml(sampleNames + extra)}</div>`;
    }

    backdrop.innerHTML = `
      <div class="finish-card">
        <div class="finish-title">🎊 스피키 달리기 추첨 결과 🎊</div>
        <div class="finish-sub">
          참가 ${sim.racers.count}명 · 선착순 ${config.winnerCount}명 추첨 · 당첨 ${winCnt}명 · 실격 ${elimCnt}명
        </div>
        <div class="winner-scroll">${winnersHtml}</div>
        ${elimHtml}
        <div class="finish-rec-banner" id="finish-rec-banner" style="display:none">
          <span class="finish-rec-text" id="finish-rec-text"></span>
          <div class="finish-rec-btns">
            <button type="button" class="rec-inline-btn stop" id="fbtn-rec-stop" style="display:none">⏹ 지금 바로 저장</button>
            <button type="button" class="rec-inline-btn download" id="fbtn-rec-dl" style="display:none">⬇ 다시 다운로드</button>
          </div>
        </div>
        <div class="finish-actions">
          <button type="button" class="action-btn primary" id="fbtn-restart">🔄 바로 다시 추첨 [R]</button>
          <button type="button" class="action-btn" id="fbtn-copy">📋 결과 복사</button>
          <button type="button" class="action-btn" id="fbtn-csv">💾 CSV 저장</button>
          <button type="button" class="action-btn history-action-btn" id="fbtn-history">📜 추첨 히스토리</button>
          <button type="button" class="action-btn" id="fbtn-setup">⚙ 설정 화면 [ESC]</button>
        </div>
      </div>
    `;

    this.container.appendChild(backdrop);
    this.overlay = backdrop;
    this.recBannerEl = backdrop.querySelector<HTMLDivElement>('#finish-rec-banner');
    this.recTextEl = backdrop.querySelector<HTMLSpanElement>('#finish-rec-text');
    this.recStopBtn = backdrop.querySelector<HTMLButtonElement>('#fbtn-rec-stop');
    this.recDownloadBtn = backdrop.querySelector<HTMLButtonElement>('#fbtn-rec-dl');

    this.recStopBtn?.addEventListener('click', () => {
      actions.onStopAndSaveRecording?.();
    });
    this.recDownloadBtn?.addEventListener('click', () => {
      actions.onRedownloadRecording?.();
    });

    if (initialRecording) {
      this.updateRecording(initialRecording);
    }

    backdrop.querySelector('#fbtn-restart')!.addEventListener('click', () => {
      this.hide();
      actions.onRestart();
    });
    backdrop.querySelector('#fbtn-setup')!.addEventListener('click', () => {
      this.hide();
      actions.onOpenSetup();
    });

    backdrop.querySelector('#fbtn-history')!.addEventListener('click', () => {
      actions.onOpenHistory?.();
    });

    const copyBtn = backdrop.querySelector<HTMLButtonElement>('#fbtn-copy')!;
    copyBtn.addEventListener('click', async () => {
      const lines = [
        `[RaceRaffle 3D 추첨 결과 - 총 ${sim.racers.count}명 중 ${winCnt}명 당첨]`,
        ...sim.winners.map((w) => `${w.rank}등: ${w.name} (${w.finishTime.toFixed(2)}초)`),
      ];
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        copyBtn.textContent = '✅ 복사됨!';
        setTimeout(() => { copyBtn.textContent = '📋 결과 복사'; }, 1600);
      } catch {
        alert(lines.join('\n'));
      }
    });

    backdrop.querySelector('#fbtn-csv')!.addEventListener('click', () => {
      const rows = [
        '순위,이름,상태,기록(초)',
        ...sim.winners.map((w) => `${w.rank},"${w.name.replace(/"/g, '""')}",당첨,${w.finishTime.toFixed(2)}`),
        ...sim.eliminated.map((e) => `-,"${e.name.replace(/"/g, '""')}",실격,${e.eliminatedTime.toFixed(2)}`),
      ];
      const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `raceraffle_result_${Date.now()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  updateRecording(snap: RecordingSnapshot): void {
    if (!this.recBannerEl || !this.recTextEl || !this.recStopBtn || !this.recDownloadBtn) return;

    this.recBannerEl.classList.remove('recording', 'saved', 'error');

    if (snap.state === 'finishing') {
      const rem = Math.max(1, Math.ceil(snap.remainingTailSec));
      this.recBannerEl.style.display = 'flex';
      this.recBannerEl.classList.add('recording');
      this.recTextEl.textContent = `🔴 종료 후 화면 녹화 중... (${rem}초 후 자동 다운로드)`;
      this.recStopBtn.style.display = 'inline-block';
      this.recDownloadBtn.style.display = 'none';
    } else if (snap.state === 'recording') {
      this.recBannerEl.style.display = 'flex';
      this.recBannerEl.classList.add('recording');
      this.recTextEl.textContent = '🔴 화면 녹화 중...';
      this.recStopBtn.style.display = 'inline-block';
      this.recDownloadBtn.style.display = 'none';
    } else if (snap.state === 'saving') {
      this.recBannerEl.style.display = 'flex';
      this.recBannerEl.classList.add('recording');
      this.recTextEl.textContent = '⏳ 녹화 영상을 파일로 저장하는 중...';
      this.recStopBtn.style.display = 'none';
      this.recDownloadBtn.style.display = 'none';
    } else if (snap.state === 'saved') {
      this.recBannerEl.style.display = 'flex';
      this.recBannerEl.classList.add('saved');
      const nameLabel = snap.lastFilename ? ` (${snap.lastFilename})` : '';
      this.recTextEl.textContent = `✅ 녹화 영상이 로컬 기기에 저장되었습니다${nameLabel}`;
      this.recStopBtn.style.display = 'none';
      this.recDownloadBtn.style.display = snap.canRedownload ? 'inline-block' : 'none';
    } else if (snap.state === 'error') {
      this.recBannerEl.style.display = 'flex';
      this.recBannerEl.classList.add('error');
      this.recTextEl.textContent = `⚠️ ${snap.errorMessage || '녹화 중 오류가 발생했습니다.'}`;
      this.recStopBtn.style.display = 'none';
      this.recDownloadBtn.style.display = 'none';
    } else {
      this.recBannerEl.style.display = 'none';
    }
  }

  hide(): void {
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
      this.recBannerEl = null;
      this.recTextEl = null;
      this.recStopBtn = null;
      this.recDownloadBtn = null;
    }
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
}
