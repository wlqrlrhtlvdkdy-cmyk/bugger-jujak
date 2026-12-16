import { RaceSimulation } from '../core/simulation';
import { RaceConfig } from '../types';

export interface FinishModalActions {
  onRestart: () => void;
  onOpenSetup: () => void;
}

export class FinishModal {
  private readonly container: HTMLElement;
  private overlay: HTMLDivElement | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  get isOpen(): boolean {
    return this.overlay !== null;
  }

  show(sim: RaceSimulation, config: RaceConfig, actions: FinishModalActions): void {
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
          참가 ${sim.racers.count}명 · 선착순 ${config.winnerCount}명 추첨 · 당첨 ${winCnt}명 · 트랙 이탈 실격 ${elimCnt}명
        </div>
        <div class="winner-scroll">${winnersHtml}</div>
        ${elimHtml}
        <div class="finish-actions">
          <button type="button" class="action-btn primary" id="fbtn-restart">🔄 바로 다시 추첨 [R]</button>
          <button type="button" class="action-btn" id="fbtn-copy">📋 결과 복사</button>
          <button type="button" class="action-btn" id="fbtn-csv">💾 CSV 저장</button>
          <button type="button" class="action-btn" id="fbtn-setup">⚙ 설정 화면 [ESC]</button>
        </div>
      </div>
    `;

    this.container.appendChild(backdrop);
    this.overlay = backdrop;

    backdrop.querySelector('#fbtn-restart')!.addEventListener('click', () => {
      this.hide();
      actions.onRestart();
    });
    backdrop.querySelector('#fbtn-setup')!.addEventListener('click', () => {
      this.hide();
      actions.onOpenSetup();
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

  hide(): void {
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
}
