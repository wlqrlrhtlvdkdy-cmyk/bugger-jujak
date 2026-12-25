export interface Env {
  DB: D1Database;
}

const RETENTION_DAYS = 14;
const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;
const MAX_PARTICIPANTS = 1500;
const MAX_NAME_LEN = 120;
const DEFAULT_LIST_LIMIT = 100;
const MAX_LIST_LIMIT = 200;

type DrawStatus = 'in_progress' | 'completed' | 'aborted';

interface DrawHistoryRow {
  id: string;
  started_at: number;
  completed_at: number | null;
  status: DrawStatus;
  winner_count: number;
  target_duration: number;
  participant_count: number;
  participants_json?: string;
  winners_json: string | null;
  eliminated_json: string | null;
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(),
    },
  });
}

async function parseRequestJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const raw = await request.text();
    if (!raw || raw.length > 512_000) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function sanitizeStringArray(input: unknown, maxItems: number): string[] | null {
  if (!Array.isArray(input)) return null;
  if (input.length > maxItems) return null;
  const out: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, MAX_NAME_LEN);
    if (trimmed.length > 0) out.push(trimmed);
  }
  return out;
}

function safeParseArray(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

async function cleanupExpiredAndStale(db: D1Database, now: number): Promise<void> {
  const cutoff = now - RETENTION_MS;
  await db.batch([
    db.prepare('DELETE FROM draw_history WHERE started_at < ?').bind(cutoff),
    db
      .prepare(
        `UPDATE draw_history
         SET status = 'aborted', completed_at = ?
         WHERE status = 'in_progress'
           AND (started_at + MAX(target_duration * 3, 600) * 1000) < ?`,
      )
      .bind(now, now),
  ]);
}

function toSummary(row: DrawHistoryRow) {
  const winners = row.status === 'completed' ? safeParseArray(row.winners_json) : [];
  const eliminated = row.status === 'completed' ? safeParseArray(row.eliminated_json) : [];
  return {
    id: row.id,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    status: row.status,
    winnerCount: row.winner_count,
    targetDuration: row.target_duration,
    participantCount: row.participant_count,
    winners,
    eliminatedCount: eliminated.length,
  };
}

function toDetail(row: DrawHistoryRow) {
  const summary = toSummary(row);
  return {
    ...summary,
    participants: safeParseArray(row.participants_json),
    eliminated: row.status === 'completed' ? safeParseArray(row.eliminated_json) : [],
  };
}

function generateToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    try {
      if (request.method === 'GET' && path === '/api/health') {
        return jsonResponse({ ok: true, retentionDays: RETENTION_DAYS });
      }

      if (request.method === 'GET' && path === '/api/history') {
        const now = Date.now();
        await cleanupExpiredAndStale(env.DB, now);

        const rawLimit = Number(url.searchParams.get('limit') ?? DEFAULT_LIST_LIMIT);
        const rawOffset = Number(url.searchParams.get('offset') ?? 0);
        const limit = Math.max(1, Math.min(MAX_LIST_LIMIT, Number.isFinite(rawLimit) ? Math.floor(rawLimit) : DEFAULT_LIST_LIMIT));
        const offset = Math.max(0, Number.isFinite(rawOffset) ? Math.floor(rawOffset) : 0);

        const result = await env.DB.prepare(
          `SELECT id, started_at, completed_at, status, winner_count, target_duration,
                  participant_count, winners_json, eliminated_json
           FROM draw_history
           ORDER BY started_at DESC
           LIMIT ? OFFSET ?`,
        )
          .bind(limit, offset)
          .all<DrawHistoryRow>();

        const items = (result.results ?? []).map(toSummary);
        return jsonResponse({ items, retentionDays: RETENTION_DAYS });
      }

      if (request.method === 'POST' && path === '/api/history/start') {
        const body = await parseRequestJson(request);
        if (!body) {
          return jsonResponse({ error: 'Invalid JSON payload' }, 400);
        }

        const participants = sanitizeStringArray(body.participants, MAX_PARTICIPANTS);
        if (!participants || participants.length < 2) {
          return jsonResponse({ error: 'At least 2 participants are required' }, 400);
        }

        const rawWinnerCount = Number(body.winnerCount);
        const winnerCount = Number.isFinite(rawWinnerCount)
          ? Math.max(1, Math.min(participants.length, Math.floor(rawWinnerCount)))
          : 1;

        const rawDuration = Number(body.targetDuration);
        const targetDuration = Number.isFinite(rawDuration)
          ? Math.max(10, Math.min(600, Math.round(rawDuration)))
          : 60;

        const id = crypto.randomUUID();
        const token = generateToken();
        const now = Date.now();

        await env.DB.prepare(
          `INSERT INTO draw_history
            (id, secret_token, started_at, completed_at, status, winner_count, target_duration,
             participant_count, participants_json, winners_json, eliminated_json)
           VALUES (?, ?, ?, NULL, 'in_progress', ?, ?, ?, ?, NULL, NULL)`,
        )
          .bind(
            id,
            token,
            now,
            winnerCount,
            targetDuration,
            participants.length,
            JSON.stringify(participants),
          )
          .run();

        ctx.waitUntil(cleanupExpiredAndStale(env.DB, now));

        return jsonResponse({ id, token, startedAt: now }, 201);
      }

      const detailMatch = path.match(/^\/api\/history\/([a-f0-9-]{36})$/i);
      if (request.method === 'GET' && detailMatch) {
        const id = detailMatch[1];
        const now = Date.now();
        await cleanupExpiredAndStale(env.DB, now);

        const row = await env.DB.prepare(
          `SELECT id, started_at, completed_at, status, winner_count, target_duration,
                  participant_count, participants_json, winners_json, eliminated_json
           FROM draw_history
           WHERE id = ?`,
        )
          .bind(id)
          .first<DrawHistoryRow>();

        if (!row) {
          return jsonResponse({ error: 'Not found' }, 404);
        }
        return jsonResponse({ item: toDetail(row) });
      }

      const actionMatch = path.match(/^\/api\/history\/([a-f0-9-]{36})\/(complete|abort)$/i);
      if (request.method === 'POST' && actionMatch) {
        const id = actionMatch[1];
        const action = actionMatch[2];
        const body = await parseRequestJson(request);
        if (!body || typeof body.token !== 'string' || body.token.length < 16) {
          return jsonResponse({ error: 'Invalid token' }, 400);
        }

        const now = Date.now();

        if (action === 'complete') {
          const winners = sanitizeStringArray(body.winners, MAX_PARTICIPANTS);
          if (!winners) {
            return jsonResponse({ error: 'Invalid winners array' }, 400);
          }
          const eliminated = body.eliminated ? (sanitizeStringArray(body.eliminated, MAX_PARTICIPANTS) ?? []) : [];

          const res = await env.DB.prepare(
            `UPDATE draw_history
             SET status = 'completed',
                 completed_at = ?,
                 winners_json = ?,
                 eliminated_json = ?
             WHERE id = ? AND secret_token = ? AND status = 'in_progress'`,
          )
            .bind(now, JSON.stringify(winners), JSON.stringify(eliminated), id, body.token)
            .run();

          if (!res.meta.changes) {
            return jsonResponse({ ok: false, error: 'Record not found or already finalized' }, 409);
          }
          return jsonResponse({ ok: true, status: 'completed', completedAt: now });
        }

        // action === 'abort'
        const res = await env.DB.prepare(
          `UPDATE draw_history
           SET status = 'aborted',
               completed_at = ?
           WHERE id = ? AND secret_token = ? AND status = 'in_progress'`,
        )
          .bind(now, id, body.token)
          .run();

        return jsonResponse({
          ok: true,
          status: 'aborted',
          updated: Boolean(res.meta.changes),
        });
      }

      return jsonResponse({ error: 'Not found' }, 404);
    } catch (err) {
      console.error('Worker error:', err);
      return jsonResponse({ error: 'Internal server error' }, 500);
    }
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(cleanupExpiredAndStale(env.DB, Date.now()));
  },
};
