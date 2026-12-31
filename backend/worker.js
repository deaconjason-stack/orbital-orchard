// Orbital Orchard accounts + public scoreboard API.
// Cloudflare Worker + D1. Implements the contract written in the game's
// Pitch Kit ("Accounts + scoreboard backend") exactly:
//   POST /auth/register, POST /auth/login, GET/PATCH/DELETE /me,
//   PUT /me/snapshot, POST /scores, GET /boards/{board}?period=
// Plus GET /health. No email, no personal data beyond username +
// display name + posted scores. Passwords PBKDF2-hashed server-side;
// session tokens random, SHA-256 hashed at rest, 90-day expiry.
// CORS: bearer-token API with no cookies; the public demo origin is not
// fixed yet, so any origin may call it. Tighten ALLOWED_ORIGINS once the
// demo has a permanent home.

const CAPS = { daily: 100000, festival: 250000, endless: 2000000, rush: 500000 };
const RUSH_PERIODS = ["rush", "extended", "grand", "aurora"];
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,20}$/;
const SESSION_DAYS = 90;
const SNAPSHOT_MAX_BYTES = 512 * 1024;
const BODY_MAX_BYTES = 640 * 1024;

// Basic display-name guard: profanity + impersonation. Filter-only
// moderation, matching the game's client list intent.
const BLOCKED = [
  "admin", "administrator", "moderator", "official", "support", "staff",
  "orbitalorchard", "orbital orchard", "system", "root",
  "fuck", "shit", "bitch", "bastard", "asshole", "dick", "pussy",
  "nigger", "nigga", "faggot", "retard", "whore", "slut", "cunt",
  "porn", "sex", "rape", "nazi", "hitler",
];

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders() },
  });
}
function err(message, status) { return json({ error: message }, status); }

function b64(bytes) {
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(str) {
  const s = atob(str); const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function b64url(bytes) {
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hashPassword(password, saltBytes) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: 100000 }, key, 256);
  return new Uint8Array(bits);
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function cleanDisplayName(name) {
  if (typeof name !== "string") return null;
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (trimmed.length < 2 || trimmed.length > 18) return null;
  if (/[<>\u0000-\u001f\u007f]/.test(trimmed)) return null;
  const lower = trimmed.toLowerCase();
  const squashed = lower.replace(/[^a-z0-9]/g, "");
  for (const word of BLOCKED) {
    if (lower.includes(word) || squashed.includes(word.replace(/[^a-z0-9]/g, ""))) return null;
  }
  return trimmed;
}

async function readBody(request) {
  const text = await request.text();
  if (text.length > BODY_MAX_BYTES) return { tooLarge: true };
  if (!text) return { body: {} };
  try { return { body: JSON.parse(text) }; }
  catch { return { invalid: true }; }
}

async function rateLimit(env, key, limit, windowSeconds) {
  const now = Math.floor(Date.now() / 1000);
  const windowStart = now - (now % windowSeconds);
  const bucket = `${key}:${windowStart}`;
  await env.DB.prepare(
    "INSERT INTO rate_limits (bucket, count, expires_at) VALUES (?, 1, ?) " +
    "ON CONFLICT(bucket) DO UPDATE SET count = count + 1"
  ).bind(bucket, windowStart + windowSeconds * 2).run();
  const row = await env.DB.prepare(
    "SELECT count FROM rate_limits WHERE bucket = ?").bind(bucket).first();
  // Opportunistic cleanup of expired buckets.
  if (Math.random() < 0.02) {
    await env.DB.prepare("DELETE FROM rate_limits WHERE expires_at < ?").bind(now).run();
  }
  return row && row.count <= limit;
}

function accountView(row) {
  let snapshot = null;
  if (row.snapshot) { try { snapshot = JSON.parse(row.snapshot); } catch { snapshot = null; } }
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    boardOptIn: !!row.board_opt_in,
    snapshot,
    createdAt: row.created_at,
  };
}

async function createSession(env, accountId) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Hex(token);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await env.DB.prepare(
    "INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)"
  ).bind(tokenHash, accountId, expires).run();
  return token;
}

async function requireAuth(env, request) {
  const header = request.headers.get("Authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const tokenHash = await sha256Hex(match[1].trim());
  const row = await env.DB.prepare(
    "SELECT a.* FROM sessions s JOIN accounts a ON a.id = s.account_id " +
    "WHERE s.token_hash = ? AND s.expires_at > ?"
  ).bind(tokenHash, new Date().toISOString()).first();
  return row || null;
}

function isoWeek(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
function validPeriod(board, period) {
  const now = new Date();
  if (board === "daily") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(period)) return false;
    // Server today (UTC) ± 1 day, so every player's local "today" counts.
    for (const offset of [-1, 0, 1]) {
      const d = new Date(now.getTime() + offset * 86400000);
      if (d.toISOString().slice(0, 10) === period) return true;
    }
    return false;
  }
  if (board === "festival") {
    if (!/^\d{4}-W\d{2}$/.test(period)) return false;
    for (const offset of [-7, 0, 7]) {
      if (isoWeek(new Date(now.getTime() + offset * 86400000)) === period) return true;
    }
    return false;
  }
  if (board === "endless") return period === "all";
  if (board === "rush") return RUSH_PERIODS.includes(period);
  return false;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method;
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";

    if (method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    try {
      if (method === "GET" && (path === "/health" || path === "/")) {
        return json({ ok: true, service: "orbital-orchard-api", boards: Object.keys(CAPS) });
      }

      if (method === "POST" && path === "/auth/register") {
        if (!(await rateLimit(env, `register:${ip}`, 10, 3600))) {
          return err("Too many accounts created from here. Try again later.", 429);
        }
        const { body, invalid, tooLarge } = await readBody(request);
        if (tooLarge) return err("Request too large.", 413);
        if (invalid || !body) return err("Invalid request.", 400);
        const username = typeof body.username === "string" ? body.username.trim() : "";
        const password = typeof body.password === "string" ? body.password : "";
        const displayName = cleanDisplayName(body.displayName);
        if (!USERNAME_RE.test(username)) {
          return err("Username must be 3-20 letters, numbers, dots, dashes, or underscores.", 400);
        }
        if (password.length < 6 || password.length > 128) {
          return err("Password must be 6-128 characters.", 400);
        }
        if (!displayName) return err("Please choose a different display name (2-18 characters).", 400);
        const existing = await env.DB.prepare(
          "SELECT id FROM accounts WHERE username_lower = ?"
        ).bind(username.toLowerCase()).first();
        if (existing) return err("That username is taken.", 409);
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const hash = await hashPassword(password, salt);
        const id = crypto.randomUUID();
        const createdAt = new Date().toISOString();
        try {
          await env.DB.prepare(
            "INSERT INTO accounts (id, username, username_lower, display_name, password_hash, password_salt, board_opt_in, snapshot, snapshot_updated_at, created_at) " +
            "VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?)"
          ).bind(id, username, username.toLowerCase(), displayName, b64(hash), b64(salt), createdAt).run();
        } catch (e) {
          if (String(e).toLowerCase().includes("unique")) return err("That username is taken.", 409);
          throw e;
        }
        const token = await createSession(env, id);
        const row = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first();
        return json({ token, account: accountView(row) }, 201);
      }

      if (method === "POST" && path === "/auth/login") {
        const { body, invalid, tooLarge } = await readBody(request);
        if (tooLarge) return err("Request too large.", 413);
        if (invalid || !body) return err("Invalid request.", 400);
        const username = typeof body.username === "string" ? body.username.trim() : "";
        const password = typeof body.password === "string" ? body.password : "";
        if (!(await rateLimit(env, `login:${ip}:${username.toLowerCase()}`, 20, 3600))) {
          return err("Too many sign-in attempts. Try again later.", 429);
        }
        const row = await env.DB.prepare(
          "SELECT * FROM accounts WHERE username_lower = ?"
        ).bind(username.toLowerCase()).first();
        // Same message either way; hash anyway to keep timing even.
        const salt = row ? unb64(row.password_salt) : new Uint8Array(16);
        const hash = await hashPassword(password.slice(0, 128), salt);
        const ok = row && password.length >= 6 && password.length <= 128 &&
          timingSafeEqual(hash, unb64(row.password_hash));
        if (!ok) return err("Wrong username or password.", 401);
        const token = await createSession(env, row.id);
        return json({ token, account: accountView(row) });
      }

      if (path === "/me" && method === "GET") {
        const account = await requireAuth(env, request);
        if (!account) return err("Sign in first.", 401);
        return json({ account: accountView(account) });
      }

      if (path === "/me" && method === "PATCH") {
        const account = await requireAuth(env, request);
        if (!account) return err("Sign in first.", 401);
        const { body, invalid, tooLarge } = await readBody(request);
        if (tooLarge) return err("Request too large.", 413);
        if (invalid || !body) return err("Invalid request.", 400);
        let displayName = account.display_name;
        let boardOptIn = account.board_opt_in;
        if (body.displayName !== undefined) {
          displayName = cleanDisplayName(body.displayName);
          if (!displayName) return err("Please choose a different display name (2-18 characters).", 400);
        }
        if (body.boardOptIn !== undefined) boardOptIn = body.boardOptIn ? 1 : 0;
        await env.DB.prepare(
          "UPDATE accounts SET display_name = ?, board_opt_in = ? WHERE id = ?"
        ).bind(displayName, boardOptIn, account.id).run();
        const row = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(account.id).first();
        return json({ account: accountView(row) });
      }

      if (path === "/me" && method === "DELETE") {
        const account = await requireAuth(env, request);
        if (!account) return err("Sign in first.", 401);
        await env.DB.batch([
          env.DB.prepare("DELETE FROM scores WHERE account_id = ?").bind(account.id),
          env.DB.prepare("DELETE FROM sessions WHERE account_id = ?").bind(account.id),
          env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(account.id),
        ]);
        return new Response(null, { status: 204, headers: corsHeaders() });
      }

      if (path === "/me/snapshot" && method === "PUT") {
        const account = await requireAuth(env, request);
        if (!account) return err("Sign in first.", 401);
        if (!(await rateLimit(env, `snapshot:${account.id}`, 120, 3600))) {
          return err("Syncing too often. Try again later.", 429);
        }
        const { body, invalid, tooLarge } = await readBody(request);
        if (tooLarge) return err("Save is too large to sync.", 413);
        if (invalid || !body || typeof body.snapshot !== "object" || body.snapshot === null) {
          return err("Invalid save snapshot.", 400);
        }
        const snapshotJson = JSON.stringify(body.snapshot);
        if (snapshotJson.length > SNAPSHOT_MAX_BYTES) return err("Save is too large to sync.", 413);
        const updatedAt = typeof body.updatedAt === "string" ? body.updatedAt
          : (typeof body.snapshot.updatedAt === "string" ? body.snapshot.updatedAt : new Date().toISOString());
        // Last-write-wins by updatedAt (client offers keep-newer/merge).
        if (!account.snapshot_updated_at || updatedAt >= account.snapshot_updated_at) {
          await env.DB.prepare(
            "UPDATE accounts SET snapshot = ?, snapshot_updated_at = ? WHERE id = ?"
          ).bind(snapshotJson, updatedAt, account.id).run();
          return json({ ok: true, updatedAt });
        }
        return json({ ok: true, updatedAt: account.snapshot_updated_at, keptNewer: true });
      }

      if (path === "/scores" && method === "POST") {
        const account = await requireAuth(env, request);
        if (!account) return err("Sign in first.", 401);
        if (!account.board_opt_in) return err("Scoreboard posting is off for this account.", 403);
        if (!(await rateLimit(env, `scores:${account.id}`, 30, 3600))) {
          return err("Posting scores too often. Try again later.", 429);
        }
        const { body, invalid, tooLarge } = await readBody(request);
        if (tooLarge) return err("Request too large.", 413);
        if (invalid || !body) return err("Invalid request.", 400);
        const board = body.board;
        const period = typeof body.period === "string" ? body.period : "";
        const score = Math.floor(Number(body.score));
        const difficulty = typeof body.difficulty === "string"
          ? body.difficulty.slice(0, 24) : "Classic";
        if (!Object.prototype.hasOwnProperty.call(CAPS, board)) return err("Unknown board.", 400);
        if (!validPeriod(board, period)) return err("That board period is not current.", 400);
        if (!Number.isFinite(score) || score <= 0 || score > CAPS[board]) {
          return err("That score is outside this board's sanity cap.", 400);
        }
        // Fairness flags, if the client sends them in meta, are enforced.
        const meta = (body.meta && typeof body.meta === "object") ? body.meta : {};
        for (const flag of ["assists", "practice", "judge", "judgePreview", "coop", "pip", "mutators", "adaptive"]) {
          if (meta[flag]) return err("Only Classic fairness runs post to the scoreboard.", 400);
        }
        const now = new Date().toISOString();
        const existing = await env.DB.prepare(
          "SELECT score FROM scores WHERE account_id = ? AND board = ? AND period = ?"
        ).bind(account.id, board, period).first();
        if (!existing) {
          await env.DB.prepare(
            "INSERT INTO scores (id, account_id, board, period, score, difficulty, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
          ).bind(crypto.randomUUID(), account.id, board, period, score, difficulty, now).run();
        } else if (score > existing.score) {
          await env.DB.prepare(
            "UPDATE scores SET score = ?, difficulty = ?, created_at = ? WHERE account_id = ? AND board = ? AND period = ?"
          ).bind(score, difficulty, now, account.id, board, period).run();
        }
        const best = Math.max(score, existing ? existing.score : 0);
        const rankRow = await env.DB.prepare(
          "SELECT COUNT(*) AS ahead FROM scores WHERE board = ? AND period = ? AND score > ?"
        ).bind(board, period, best).first();
        return json({
          entry: {
            accountId: account.id, displayName: account.display_name,
            board, period, score: best, date: now, difficulty,
          },
          rank: (rankRow ? rankRow.ahead : 0) + 1,
        }, 201);
      }

      const boardMatch = path.match(/^\/boards\/(daily|festival|endless|rush)$/);
      if (boardMatch && method === "GET") {
        const board = boardMatch[1];
        const period = url.searchParams.get("period") || (board === "endless" ? "all" : "");
        if (!period || period.length > 32) return err("Missing board period.", 400);
        const rows = await env.DB.prepare(
          "SELECT s.account_id AS accountId, a.display_name AS displayName, s.board, s.period, " +
          "s.score, s.created_at AS date, s.difficulty FROM scores s " +
          "JOIN accounts a ON a.id = s.account_id AND a.board_opt_in = 1 " +
          "WHERE s.board = ? AND s.period = ? ORDER BY s.score DESC, s.created_at ASC LIMIT 50"
        ).bind(board, period).all();
        return json({ entries: rows.results || [] });
      }

      return err("Not found.", 404);
    } catch (e) {
      // Never log request bodies (passwords). Message only.
      console.error("orbital-orchard-api error:", e && e.message ? e.message : "unknown");
      return err("Something went wrong on the orchard server.", 500);
    }
  },
};
