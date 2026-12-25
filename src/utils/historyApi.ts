import {
  ActiveDrawSession,
  DrawHistoryDetail,
  DrawHistorySummary,
} from '../types';

// Cloudflare Workers 배포 기본 API 엔드포인트 (환경변수 VITE_HISTORY_API_URL 우선)
const DEFAULT_HISTORY_API_URL = 'https://bugger-jujak-history.bugger-jujak-history-worker.workers.dev';
const PENDING_DRAW_STORAGE_KEY = 'bugger_jujak_pending_draw_v1';

export function getHistoryApiBaseUrl(): string {
  const fromEnv = (import.meta.env.VITE_HISTORY_API_URL as string | undefined)?.trim();
  const base = fromEnv && fromEnv.length > 0 ? fromEnv : DEFAULT_HISTORY_API_URL;
  return base.replace(/\/+$/, '');
}

export function isHistoryApiConfigured(): boolean {
  return getHistoryApiBaseUrl().length > 0;
}

export function formatKoreanDateTime(epochMs: number): string {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return '-';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

export function formatDrawTitle(item: Pick<DrawHistorySummary, 'status' | 'winners'>): string {
  if (item.status === 'aborted') {
    return '추첨 중단됨';
  }
  if (item.status === 'in_progress') {
    return '추첨 진행 중...';
  }
  if (item.winners.length === 0) {
    return '당첨자 없음 (전원 실격)';
  }
  return `${item.winners.join(', ')} 당첨!`;
}

export function savePendingDraw(session: ActiveDrawSession): void {
  try {
    localStorage.setItem(PENDING_DRAW_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage errors
  }
}

export function clearPendingDraw(expectedId?: string): void {
  try {
    if (expectedId) {
      const raw = localStorage.getItem(PENDING_DRAW_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ActiveDrawSession>;
        if (parsed.id && parsed.id !== expectedId) return;
      }
    }
    localStorage.removeItem(PENDING_DRAW_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function flushStalePendingDraw(): Promise<void> {
  if (!isHistoryApiConfigured()) return;
  try {
    const raw = localStorage.getItem(PENDING_DRAW_STORAGE_KEY);
    if (!raw) return;
    localStorage.removeItem(PENDING_DRAW_STORAGE_KEY);
    const parsed = JSON.parse(raw) as Partial<ActiveDrawSession>;
    if (typeof parsed.id === 'string' && typeof parsed.token === 'string') {
      await abortDrawHistory({
        id: parsed.id,
        token: parsed.token,
        startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : Date.now(),
      });
    }
  } catch {
    // ignore
  }
}

export async function startDrawHistory(
  participants: string[],
  winnerCount: number,
  targetDuration: number,
): Promise<ActiveDrawSession | null> {
  const base = getHistoryApiBaseUrl();
  if (!base) return null;

  try {
    const res = await fetch(`${base}/api/history/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        participants,
        winnerCount,
        targetDuration,
      }),
    });
    if (!res.ok) {
      console.warn('추첨 히스토리 시작 기록 실패:', res.status);
      return null;
    }
    const data = (await res.json()) as { id?: string; token?: string; startedAt?: number };
    if (typeof data.id === 'string' && typeof data.token === 'string') {
      const session: ActiveDrawSession = {
        id: data.id,
        token: data.token,
        startedAt: typeof data.startedAt === 'number' ? data.startedAt : Date.now(),
      };
      savePendingDraw(session);
      return session;
    }
    return null;
  } catch (err) {
    console.warn('추첨 히스토리 시작 기록 오류:', err);
    return null;
  }
}

export async function completeDrawHistory(
  session: ActiveDrawSession,
  winners: string[],
  eliminated: string[],
): Promise<boolean> {
  const base = getHistoryApiBaseUrl();
  clearPendingDraw(session.id);
  if (!base) return false;

  try {
    const res = await fetch(`${base}/api/history/${encodeURIComponent(session.id)}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: session.token,
        winners,
        eliminated,
      }),
      keepalive: true,
    });
    return res.ok;
  } catch (err) {
    console.warn('추첨 히스토리 완료 기록 오류:', err);
    return false;
  }
}

export async function abortDrawHistory(session: ActiveDrawSession): Promise<boolean> {
  const base = getHistoryApiBaseUrl();
  clearPendingDraw(session.id);
  if (!base) return false;

  try {
    const res = await fetch(`${base}/api/history/${encodeURIComponent(session.id)}/abort`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ token: session.token }),
      keepalive: true,
    });
    return res.ok;
  } catch (err) {
    console.warn('추첨 히스토리 중단 기록 오류:', err);
    return false;
  }
}

export function abortDrawHistoryBeacon(session: ActiveDrawSession): void {
  const base = getHistoryApiBaseUrl();
  if (!base) return;
  const url = `${base}/api/history/${encodeURIComponent(session.id)}/abort`;
  const payload = JSON.stringify({ token: session.token });

  let sent = false;
  try {
    if (typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
      sent = navigator.sendBeacon(url, blob);
    }
  } catch {
    sent = false;
  }

  if (sent) {
    clearPendingDraw(session.id);
    return;
  }

  try {
    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: payload,
      keepalive: true,
    });
  } catch {
    // keep pending in localStorage for next launch cleanup
  }
}

export async function fetchDrawHistoryList(
  limit = 100,
): Promise<{ items: DrawHistorySummary[]; retentionDays: number }> {
  const base = getHistoryApiBaseUrl();
  if (!base) {
    throw new Error('히스토리 서버 주소가 설정되지 않았습니다.');
  }

  const res = await fetch(`${base}/api/history?limit=${encodeURIComponent(String(limit))}`, {
    method: 'GET',
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
  }
  const data = (await res.json()) as {
    items?: DrawHistorySummary[];
    retentionDays?: number;
  };
  return {
    items: Array.isArray(data.items) ? data.items : [],
    retentionDays: typeof data.retentionDays === 'number' ? data.retentionDays : 14,
  };
}

export async function fetchDrawHistoryDetail(id: string): Promise<DrawHistoryDetail> {
  const base = getHistoryApiBaseUrl();
  if (!base) {
    throw new Error('히스토리 서버 주소가 설정되지 않았습니다.');
  }

  const res = await fetch(`${base}/api/history/${encodeURIComponent(id)}`, {
    method: 'GET',
    cache: 'no-store',
  });
  if (res.status === 404) {
    throw new Error('해당 추첨 내역을 찾을 수 없습니다. (만료되었거나 삭제됨)');
  }
  if (!res.ok) {
    throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { item?: DrawHistoryDetail };
  if (!data.item) {
    throw new Error('추첨 상세 데이터를 불러올 수 없습니다.');
  }
  return data.item;
}
