import { DrawHistoryDetail, DrawHistorySummary } from '../types';
import {
  fetchDrawHistoryDetail,
  fetchDrawHistoryList,
  formatDrawTitle,
  formatKoreanDateTime,
  isHistoryApiConfigured,
} from '../utils/historyApi';

export class HistoryModal {
  private readonly container: HTMLElement;
  private overlay: HTMLDivElement | null = null;
  private bodyEl: HTMLDivElement | null = null;
  private titleEl: HTMLDivElement | null = null;
  private backBtn: HTMLButtonElement | null = null;
  private refreshBtn: HTMLButtonElement | null = null;
  private items: DrawHistorySummary[] = [];
  private retentionDays = 14;
  private activeView: 'list' | 'detail' = 'list';
  private activeDetailId: string | null = null;
  private loadSeq = 0;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  get isOpen(): boolean {
    return this.overlay !== null;
  }

  show(): void {
    this.hide();
    this.activeView = 'list';
    this.activeDetailId = null;

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop history-modal-backdrop';
    backdrop.innerHTML = `
      <div class="history-card">
        <div class="history-header">
          <div class="history-header-left">
            <button type="button" class="history-back-btn" id="history-back" style="display:none">← 목록</button>
            <div class="history-title" id="history-title">📜 추첨 히스토리</div>
          </div>
          <div class="history-header-right">
            <button type="button" class="sub-btn history-refresh-btn" id="history-refresh">🔄 새로고침</button>
            <button type="button" class="arca-close-btn" id="history-close" aria-label="닫기">✕</button>
          </div>
        </div>
        <div class="history-notice" id="history-notice">
          서버에 저장된 전체 추첨 기록이 최신순으로 표시되며, 14일이 지나면 자동으로 삭제됩니다.
        </div>
        <div class="history-body" id="history-body"></div>
      </div>
    `;

    this.container.appendChild(backdrop);
    this.overlay = backdrop;
    this.bodyEl = backdrop.querySelector<HTMLDivElement>('#history-body');
    this.titleEl = backdrop.querySelector<HTMLDivElement>('#history-title');
    this.backBtn = backdrop.querySelector<HTMLButtonElement>('#history-back');
    this.refreshBtn = backdrop.querySelector<HTMLButtonElement>('#history-refresh');

    const close = () => this.hide();
    backdrop.querySelector('#history-close')!.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });

    this.backBtn!.addEventListener('click', () => {
      this.activeView = 'list';
      this.activeDetailId = null;
      this.syncHeader();
      this.renderList();
    });

    this.refreshBtn!.addEventListener('click', () => {
      if (this.activeView === 'detail' && this.activeDetailId) {
        void this.openDetail(this.activeDetailId);
      } else {
        void this.loadList();
      }
    });

    this.syncHeader();
    void this.loadList();
  }

  hide(): void {
    this.loadSeq++;
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
      this.bodyEl = null;
      this.titleEl = null;
      this.backBtn = null;
      this.refreshBtn = null;
    }
  }

  private syncHeader(): void {
    if (!this.backBtn || !this.titleEl) return;
    if (this.activeView === 'detail') {
      this.backBtn.style.display = 'inline-flex';
      this.titleEl.textContent = '추첨 상세 내역';
    } else {
      this.backBtn.style.display = 'none';
      this.titleEl.textContent = '📜 추첨 히스토리';
    }
  }

  private async loadList(): Promise<void> {
    if (!this.bodyEl) return;
    const seq = ++this.loadSeq;

    if (!isHistoryApiConfigured()) {
      this.bodyEl.innerHTML = `
        <div class="history-state-box error">
          <div>⚠️ 추첨 히스토리 서버 주소가 아직 설정되지 않았습니다.</div>
          <div class="history-state-sub">Cloudflare Workers 배포 후 서버 URL을 연결하면 모든 사용자의 추첨 기록이 표시됩니다.</div>
        </div>
      `;
      return;
    }

    this.bodyEl.innerHTML = `<div class="history-state-box">⏳ 서버에서 추첨 히스토리를 불러오는 중...</div>`;

    try {
      const { items, retentionDays } = await fetchDrawHistoryList(100);
      if (seq !== this.loadSeq || !this.bodyEl) return;
      this.items = items;
      this.retentionDays = retentionDays;
      const noticeEl = this.overlay?.querySelector<HTMLDivElement>('#history-notice');
      if (noticeEl) {
        noticeEl.textContent = `서버에 저장된 전체 추첨 기록이 최신순으로 표시되며, ${this.retentionDays}일이 지나면 자동으로 삭제됩니다.`;
      }
      this.activeView = 'list';
      this.activeDetailId = null;
      this.syncHeader();
      this.renderList();
    } catch (err) {
      if (seq !== this.loadSeq || !this.bodyEl) return;
      this.bodyEl.innerHTML = `
        <div class="history-state-box error">
          <div>⚠️ 추첨 히스토리를 불러오지 못했습니다.</div>
          <div class="history-state-sub">${this.escapeHtml(String(err instanceof Error ? err.message : err))}</div>
        </div>
      `;
    }
  }

  private renderList(): void {
    if (!this.bodyEl) return;
    if (this.items.length === 0) {
      this.bodyEl.innerHTML = `
        <div class="history-state-box">
          <div>아직 저장된 추첨 내역이 없습니다.</div>
          <div class="history-state-sub">추첨을 시작하면 자동으로 서버에 기록됩니다.</div>
        </div>
      `;
      return;
    }

    const listHtml = this.items.map((item) => {
      const title = formatDrawTitle(item);
      const dateStr = formatKoreanDateTime(item.startedAt);
      const statusClass =
        item.status === 'aborted'
          ? 'aborted'
          : item.status === 'in_progress'
            ? 'running'
            : item.winners.length === 0
              ? 'no-winner'
              : 'completed';

      const statusBadge =
        item.status === 'aborted'
          ? '중단됨'
          : item.status === 'in_progress'
            ? '진행 중'
            : `당첨 ${item.winners.length}명`;

      return `
        <button type="button" class="history-item ${statusClass}" data-history-id="${this.escapeHtml(item.id)}">
          <div class="history-item-top">
            <span class="history-item-title">${this.escapeHtml(title)}</span>
            <span class="history-status-pill ${statusClass}">${statusBadge}</span>
          </div>
          <div class="history-item-meta">
            <span class="history-item-date">🕒 ${this.escapeHtml(dateStr)}</span>
            <span class="history-item-counts">참여 ${item.participantCount}명 · 목표 ${item.winnerCount}명</span>
          </div>
        </button>
      `;
    }).join('');

    this.bodyEl.innerHTML = `<div class="history-list">${listHtml}</div>`;

    for (const btn of Array.from(this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-history-id]'))) {
      btn.addEventListener('click', () => {
        const id = btn.dataset.historyId;
        if (id) void this.openDetail(id);
      });
    }
  }

  private async openDetail(id: string): Promise<void> {
    if (!this.bodyEl) return;
    const seq = ++this.loadSeq;
    this.activeView = 'detail';
    this.activeDetailId = id;
    this.syncHeader();

    this.bodyEl.innerHTML = `<div class="history-state-box">⏳ 추첨 상세 내역을 불러오는 중...</div>`;

    try {
      const detail = await fetchDrawHistoryDetail(id);
      if (seq !== this.loadSeq || !this.bodyEl) return;
      this.renderDetail(detail);
    } catch (err) {
      if (seq !== this.loadSeq || !this.bodyEl) return;
      this.bodyEl.innerHTML = `
        <div class="history-state-box error">
          <div>⚠️ 상세 내역을 불러오지 못했습니다.</div>
          <div class="history-state-sub">${this.escapeHtml(String(err instanceof Error ? err.message : err))}</div>
        </div>
      `;
    }
  }

  private renderDetail(detail: DrawHistoryDetail): void {
    if (!this.bodyEl) return;

    const title = formatDrawTitle(detail);
    const startStr = formatKoreanDateTime(detail.startedAt);
    const endStr = detail.completedAt ? formatKoreanDateTime(detail.completedAt) : null;
    const winnerSet = new Set(detail.winners);

    let winnersSectionHtml = '';
    if (detail.status === 'aborted') {
      winnersSectionHtml = `
        <div class="history-aborted-box">
          <div class="history-aborted-title">추첨 중단됨</div>
          <div class="history-aborted-sub">추첨이 완료되기 전에 종료되어 당첨자가 확정되지 않았습니다.</div>
        </div>
      `;
    } else if (detail.status === 'in_progress') {
      winnersSectionHtml = `
        <div class="history-running-box">
          ⏳ 현재 추첨이 진행 중입니다. 잠시 후 새로고침해 주세요.
        </div>
      `;
    } else if (detail.winners.length === 0) {
      winnersSectionHtml = `
        <div class="history-aborted-box">
          <div class="history-aborted-title">당첨자 없음 (전원 실격)</div>
          <div class="history-aborted-sub">모든 참가자가 트랙 이탈 등으로 실격되었습니다.</div>
        </div>
      `;
    } else {
      winnersSectionHtml = `
        <div class="history-winners-list">
          ${detail.winners.map((name, idx) => {
            const rank = idx + 1;
            const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : '🏅';
            return `
              <div class="history-winner-chip">
                <span class="history-winner-rank">${medal} ${rank}등</span>
                <span class="history-winner-name">${this.escapeHtml(name)}</span>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    const statusBadgeClass =
      detail.status === 'aborted'
        ? 'aborted'
        : detail.status === 'in_progress'
          ? 'running'
          : 'completed';
    const statusLabel =
      detail.status === 'aborted'
        ? '추첨 중단됨'
        : detail.status === 'in_progress'
          ? '진행 중'
          : '추첨 완료';

    const showSearch = detail.participants.length > 20;

    this.bodyEl.innerHTML = `
      <div class="history-detail">
        <div class="history-detail-head">
          <div class="history-detail-title-row">
            <div class="history-detail-title">${this.escapeHtml(title)}</div>
            <span class="history-status-pill ${statusBadgeClass}">${statusLabel}</span>
          </div>
          <div class="history-detail-meta">
            <span>🕒 시작 일시: <b>${this.escapeHtml(startStr)}</b></span>
            ${endStr ? `<span>· 종료: ${this.escapeHtml(endStr)}</span>` : ''}
            <span>· 참여 <b>${detail.participants.length}명</b> (목표 당첨 ${detail.winnerCount}명)</span>
          </div>
        </div>

        <div class="history-section">
          <div class="history-section-head">
            <span>🏆 당첨자 명단</span>
            ${detail.status === 'completed' ? `<span class="history-section-count">${detail.winners.length}명</span>` : ''}
          </div>
          ${winnersSectionHtml}
        </div>

        <div class="history-section">
          <div class="history-section-head">
            <span>👥 전체 참여자 명단 (${detail.participants.length}명)</span>
            <button type="button" class="sub-btn history-copy-btn" id="history-copy-detail">📋 내역 복사</button>
          </div>
          ${showSearch ? `<input type="search" class="history-search-input" id="history-part-search" placeholder="참여자 닉네임 검색..." />` : ''}
          <div class="history-participants-grid" id="history-part-grid"></div>
        </div>
      </div>
    `;

    const gridEl = this.bodyEl.querySelector<HTMLDivElement>('#history-part-grid')!;
    const renderParticipants = (query: string) => {
      const q = query.trim().toLowerCase();
      const filtered = q
        ? detail.participants
            .map((name, idx) => ({ name, idx }))
            .filter((p) => p.name.toLowerCase().includes(q))
        : detail.participants.map((name, idx) => ({ name, idx }));

      if (filtered.length === 0) {
        gridEl.innerHTML = `<div class="history-empty-filter">검색 결과가 없습니다.</div>`;
        return;
      }

      gridEl.innerHTML = filtered.map(({ name, idx }) => {
        const isWin = detail.status === 'completed' && winnerSet.has(name);
        return `<span class="history-part-chip${isWin ? ' is-winner' : ''}"><span class="history-part-num">${idx + 1}</span>${this.escapeHtml(name)}</span>`;
      }).join('');
    };

    renderParticipants('');

    const searchInput = this.bodyEl.querySelector<HTMLInputElement>('#history-part-search');
    searchInput?.addEventListener('input', () => renderParticipants(searchInput.value));

    const copyBtn = this.bodyEl.querySelector<HTMLButtonElement>('#history-copy-detail')!;
    copyBtn.addEventListener('click', async () => {
      const winnerLine =
        detail.status === 'aborted'
          ? '추첨 중단됨'
          : detail.status === 'in_progress'
            ? '추첨 진행 중'
            : detail.winners.length > 0
              ? detail.winners.map((w, i) => `${i + 1}등: ${w}`).join(', ')
              : '당첨자 없음 (전원 실격)';

      const text = [
        `[버거주작기 추첨 히스토리]`,
        `제목: ${title}`,
        `추첨 일시: ${startStr}`,
        `당첨자: ${winnerLine}`,
        `참여자 (${detail.participants.length}명): ${detail.participants.join(', ')}`,
      ].join('\n');

      try {
        await navigator.clipboard.writeText(text);
        copyBtn.textContent = '✅ 복사됨!';
        setTimeout(() => { copyBtn.textContent = '📋 내역 복사'; }, 1600);
      } catch {
        alert(text);
      }
    });
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
