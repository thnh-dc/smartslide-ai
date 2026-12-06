// Shared Auth, Profile, and Admin core for BOTH local server.mjs and Vercel Serverless Functions (api/[...path].js).
// - Stateless HMAC-SHA256 signed HttpOnly session cookies (works seamlessly across serverless instances).
// - Persistent storage via Upstash Redis / Vercel KV REST API (zero extra npm deps!),
//   with automatic fallback to local data/users.json (or /tmp on Vercel if DB not linked yet).

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = IS_VERCEL ? '/tmp/smartslide-data' : join(ROOT, 'data');
const USERS_FILE = join(DATA_DIR, 'users.json');

const SESSION_COOKIE = 'smartslide_sid';
const SESSION_SECRET = process.env.SESSION_SECRET || 'smartslide-ai-default-secret-change-in-prod-2026';
const ADMIN_INITIAL_PASSWORD = process.env.ADMIN_INITIAL_PASSWORD || 'thanhduoc1302';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const REDIS_KEY = 'smartslide:users';
const REDIS_SETTINGS_KEY = 'smartslide:settings';
const REDIS_LOGS_KEY = 'smartslide:logs';
const REDIS_EVALS_KEY = 'smartslide:evaluations';
const SETTINGS_FILE = join(DATA_DIR, 'settings.json');
const LOGS_FILE = join(DATA_DIR, 'logs.json');
const EVALS_FILE = join(DATA_DIR, 'evaluations.json');
const SERVER_START = Date.now();

// Login Rate Limiting: max 5 failed attempts per 15 minutes per IP + account
const RL_MAX_ATTEMPTS = 5;
const RL_WINDOW_SEC = 15 * 60;
const memoryRateLimit = new Map();

function getClientIp(req) {
  const xff = req.headers?.['x-forwarded-for'] || '';
  if (xff) return String(xff).split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

async function checkRateLimit(key) {
  const now = Math.floor(Date.now() / 1000);
  const redis = getRedisConfig();
  if (redis) {
    try {
      const res = await fetch(`${redis.url}/get/${encodeURIComponent(`smartslide:rl:${key}`)}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.result) {
          const rec = typeof data.result === 'string' ? JSON.parse(data.result) : data.result;
          if (rec && rec.resetAt > now) {
            return { blocked: rec.count >= RL_MAX_ATTEMPTS, count: rec.count, retryAfterSec: rec.resetAt - now };
          }
        }
      }
    } catch { /* fallback */ }
    return { blocked: false, count: 0, retryAfterSec: 0 };
  }
  const rec = memoryRateLimit.get(key);
  if (!rec || rec.resetAt <= now) return { blocked: false, count: 0, retryAfterSec: 0 };
  return { blocked: rec.count >= RL_MAX_ATTEMPTS, count: rec.count, retryAfterSec: rec.resetAt - now };
}

async function recordFailedLogin(key) {
  const now = Math.floor(Date.now() / 1000);
  const cur = await checkRateLimit(key);
  const next = {
    count: cur.count + 1,
    resetAt: cur.retryAfterSec > 0 ? now + cur.retryAfterSec : now + RL_WINDOW_SEC,
  };
  const redis = getRedisConfig();
  if (redis) {
    try {
      await fetch(`${redis.url}/set/${encodeURIComponent(`smartslide:rl:${key}`)}?EX=${RL_WINDOW_SEC}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redis.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      return next;
    } catch { /* fallback */ }
  }
  memoryRateLimit.set(key, next);
  return next;
}

async function clearRateLimit(key) {
  memoryRateLimit.delete(key);
  const redis = getRedisConfig();
  if (redis) {
    try {
      await fetch(`${redis.url}/del/${encodeURIComponent(`smartslide:rl:${key}`)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redis.token}` },
      });
    } catch { /* ignore */ }
  }
}

const DEFAULT_SETTINGS = {
  allowRegistration: true,
  maintenanceMode: false,
  announcement: '',
};

async function readStore(redisKey, localFile, fallback) {
  const redis = getRedisConfig();
  if (redis) {
    try {
      const res = await fetch(`${redis.url}/get/${encodeURIComponent(redisKey)}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.result) return typeof data.result === 'string' ? JSON.parse(data.result) : data.result;
      }
    } catch { /* fallback */ }
    return fallback;
  }
  try {
    return JSON.parse(await readFile(localFile, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeStore(redisKey, localFile, value) {
  const redis = getRedisConfig();
  if (redis) {
    const res = await fetch(`${redis.url}/set/${encodeURIComponent(redisKey)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${redis.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    });
    if (!res.ok) throw new Error(`Redis write error (${res.status})`);
    return;
  }
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(localFile, JSON.stringify(value, null, 2), 'utf8');
}

async function loadSettings() {
  const s = await readStore(REDIS_SETTINGS_KEY, SETTINGS_FILE, null);
  return { ...DEFAULT_SETTINGS, ...(s && typeof s === 'object' ? s : {}) };
}

async function saveSettings(settings) {
  await writeStore(REDIS_SETTINGS_KEY, SETTINGS_FILE, settings);
}

async function loadLogs() {
  const logs = await readStore(REDIS_LOGS_KEY, LOGS_FILE, []);
  return Array.isArray(logs) ? logs : [];
}

async function loadEvaluationsMap() {
  const map = await readStore(REDIS_EVALS_KEY, EVALS_FILE, {});
  return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
}

async function saveEvaluationsMap(map) {
  await writeStore(REDIS_EVALS_KEY, EVALS_FILE, map);
}

async function deleteUserEvaluations(userId) {
  try {
    const map = await loadEvaluationsMap();
    if (map[userId]) {
      delete map[userId];
      await saveEvaluationsMap(map);
    }
  } catch { /* non-fatal */ }
}

async function appendLog(action, actor, detail = '') {
  try {
    const logs = await loadLogs();
    logs.unshift({
      id: randomBytes(6).toString('hex'),
      at: new Date().toISOString(),
      action,
      actor: String(actor || 'system'),
      detail: String(detail || ''),
    });
    if (logs.length > 150) logs.length = 150;
    await writeStore(REDIS_LOGS_KEY, LOGS_FILE, logs);
  } catch { /* non-fatal */ }
}

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

export function getStorageMode() {
  return getRedisConfig() ? 'upstash-redis' : (IS_VERCEL ? 'tmp-ephemeral' : 'local-json');
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  const [salt, keyHex] = String(stored || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return timingSafeEqual(derived, keyBuf);
}

// Stateless HMAC-SHA256 signed session token: base64url(payload).base64url(sig)
function signSessionToken(userId, maxAgeSec = 60 * 60 * 24 * 7) {
  const payload = Buffer.from(JSON.stringify({
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + maxAgeSec,
  })).toString('base64url');
  const sig = createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot === -1) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data?.uid || !data?.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data.uid;
  } catch {
    return null;
  }
}

async function saveUsers(users) {
  const redis = getRedisConfig();
  if (redis) {
    const res = await fetch(`${redis.url}/set/${encodeURIComponent(REDIS_KEY)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${redis.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(users),
    });
    if (!res.ok) throw new Error(`Redis write error (${res.status})`);
    return;
  }
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
}

export async function loadUsers() {
  let users = [];
  const redis = getRedisConfig();

  if (redis) {
    try {
      const res = await fetch(`${redis.url}/get/${encodeURIComponent(REDIS_KEY)}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.result) {
          const parsed = typeof data.result === 'string' ? JSON.parse(data.result) : data.result;
          if (Array.isArray(parsed)) users = parsed;
        }
      }
    } catch {
      users = [];
    }
  } else {
    try {
      const raw = await readFile(USERS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) users = parsed;
    } catch {
      users = [];
    }
  }

  // Ensure default ADMIN account always exists
  const hasAdmin = users.some((u) => (u.username || '').toUpperCase() === 'ADMIN');
  if (!hasAdmin) {
    users.unshift({
      id: 'admin-root',
      username: 'ADMIN',
      email: 'admin@smartslide.local',
      fullName: 'Quản trị viên hệ thống',
      organization: 'SmartSlide System',
      role: 'Administrator',
      bio: 'Tài khoản quản trị hệ thống SmartSlide AI.',
      avatarColor: '#ef4444',
      isAdmin: true,
      status: 'active',
      passwordHash: hashPassword(ADMIN_INITIAL_PASSWORD),
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
    });
    await saveUsers(users);
  }
  return users;
}

function publicUser(u) {
  return {
    id: u.id,
    username: u.username || '',
    email: u.email,
    fullName: u.fullName,
    organization: u.organization || '',
    role: u.role || '',
    bio: u.bio || '',
    avatarColor: u.avatarColor || '#3b82f6',
    isAdmin: Boolean(u.isAdmin),
    status: u.status || 'active',
    hasFaceData: Array.isArray(u.faceDescriptors) && u.faceDescriptors.length > 0,
    faceDescriptors: Array.isArray(u.faceDescriptors) ? u.faceDescriptors : [],
    faceConsentAt: u.faceConsentAt || null,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt || null,
  };
}

function parseCookies(req) {
  const out = {};
  const header = req.headers?.cookie || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return req.body.trim() ? JSON.parse(req.body) : {};
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 128) throw new Error('Payload quá lớn');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  return text ? JSON.parse(text) : {};
}

function sendJson(res, status, data, extraHeaders = {}) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  };
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

function makeSessionCookie(token, maxAgeSec = 60 * 60 * 24 * 7) {
  const secure = IS_VERCEL ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}

async function getAuthenticatedUser(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  const userId = verifySessionToken(token);
  if (!userId) return null;
  const users = await loadUsers();
  const user = users.find((u) => u.id === userId);
  if (!user || user.status === 'locked') return null;
  return { user, users };
}

export async function handleApiRequest(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;
  const method = req.method || 'GET';

  // ---- PUBLIC SYSTEM SETTINGS ----
  if (path === '/api/system/public' && method === 'GET') {
    const settings = await loadSettings();
    return sendJson(res, 200, { settings });
  }

  // ---- AUTH ----
  if (path === '/api/auth/register' && method === 'POST') {
    const settings = await loadSettings();
    if (!settings.allowRegistration) {
      return sendJson(res, 403, { error: 'Hệ thống hiện đang tạm khóa đăng ký tài khoản mới.' });
    }
    if (settings.maintenanceMode) {
      return sendJson(res, 503, { error: 'Hệ thống đang bảo trì. Vui lòng quay lại sau.' });
    }
    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Dữ liệu gửi lên không hợp lệ.' }); }

    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (fullName.length < 2) return sendJson(res, 400, { error: 'Họ tên phải có ít nhất 2 ký tự.' });
    if (!EMAIL_RE.test(email)) return sendJson(res, 400, { error: 'Địa chỉ email không hợp lệ.' });
    if (password.length < 6) return sendJson(res, 400, { error: 'Mật khẩu phải có ít nhất 6 ký tự.' });

    const users = await loadUsers();
    if (users.some((u) => u.email === email)) {
      return sendJson(res, 409, { error: 'Email này đã được đăng ký. Vui lòng đăng nhập.' });
    }

    const palette = ['#3b82f6', '#10b981', '#8b5cf6', '#ec4899', '#f59e0b', '#06b6d4'];
    const newUser = {
      id: randomBytes(12).toString('hex'),
      username: '',
      email,
      fullName,
      organization: String(body.organization || '').trim(),
      role: String(body.role || '').trim(),
      bio: '',
      avatarColor: palette[users.length % palette.length],
      isAdmin: false,
      status: 'active',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
    };
    users.push(newUser);
    await saveUsers(users);
    await appendLog('REGISTER', newUser.email, `Đăng ký tài khoản mới (${newUser.fullName})`);
    return sendJson(res, 201, { ok: true, message: 'Đăng ký thành công. Vui lòng đăng nhập.' });
  }

  if (path === '/api/auth/login' && method === 'POST') {
    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Dữ liệu gửi lên không hợp lệ.' }); }

    const identifier = String(body.email || body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const rlKey = `${getClientIp(req)}:${identifier || 'anon'}`;

    const rl = await checkRateLimit(rlKey);
    if (rl.blocked) {
      const mins = Math.max(1, Math.ceil(rl.retryAfterSec / 60));
      await appendLog('LOGIN_RATE_LIMITED', identifier || 'unknown', `Bị chặn tạm thời do nhập sai quá ${RL_MAX_ATTEMPTS} lần`);
      return sendJson(res, 429, { error: `Bạn đã nhập sai quá ${RL_MAX_ATTEMPTS} lần. Vui lòng thử lại sau ${mins} phút.` });
    }

    const users = await loadUsers();
    const user = users.find(
      (u) => u.email.toLowerCase() === identifier || (u.username && u.username.toLowerCase() === identifier)
    );
    if (!user || !verifyPassword(password, user.passwordHash)) {
      const rec = await recordFailedLogin(rlKey);
      const remain = Math.max(0, RL_MAX_ATTEMPTS - rec.count);
      const msg = remain > 0
        ? `Tài khoản hoặc mật khẩu không chính xác (còn ${remain} lần thử).`
        : `Bạn đã nhập sai quá ${RL_MAX_ATTEMPTS} lần. Tài khoản tạm khóa đăng nhập trong 15 phút.`;
      return sendJson(res, remain > 0 ? 401 : 429, { error: msg });
    }
    if (user.status === 'locked') {
      return sendJson(res, 403, { error: 'Tài khoản của bạn đã bị quản trị viên khóa.' });
    }
    const settings = await loadSettings();
    if (settings.maintenanceMode && !user.isAdmin) {
      return sendJson(res, 503, { error: 'Hệ thống đang bảo trì. Chỉ quản trị viên mới có thể đăng nhập.' });
    }

    await clearRateLimit(rlKey);
    user.lastLoginAt = new Date().toISOString();
    await saveUsers(users);
    await appendLog('LOGIN', user.username || user.email, user.isAdmin ? 'Đăng nhập quản trị' : 'Đăng nhập người dùng');

    const token = signSessionToken(user.id);
    return sendJson(res, 200, { user: publicUser(user) }, { 'Set-Cookie': makeSessionCookie(token) });
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': makeSessionCookie('', 0) });
  }

  if (path === '/api/auth/me' && method === 'GET') {
    const auth = await getAuthenticatedUser(req);
    if (!auth) return sendJson(res, 401, { error: 'Chưa đăng nhập.' });
    return sendJson(res, 200, { user: publicUser(auth.user) });
  }

  if (path === '/api/auth/profile' && method === 'PUT') {
    const auth = await getAuthenticatedUser(req);
    if (!auth) return sendJson(res, 401, { error: 'Vui lòng đăng nhập để cập nhật thông tin.' });

    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Dữ liệu gửi lên không hợp lệ.' }); }

    const fullName = String(body.fullName || '').trim();
    if (fullName.length < 2) return sendJson(res, 400, { error: 'Họ tên phải có ít nhất 2 ký tự.' });

    auth.user.fullName = fullName;
    auth.user.organization = String(body.organization || '').trim().slice(0, 120);
    auth.user.role = String(body.role || '').trim().slice(0, 80);
    auth.user.bio = String(body.bio || '').trim().slice(0, 300);
    if (typeof body.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.avatarColor)) {
      auth.user.avatarColor = body.avatarColor;
    }

    if (body.newPassword) {
      const curPw = String(body.currentPassword || '');
      const newPw = String(body.newPassword || '');
      if (!verifyPassword(curPw, auth.user.passwordHash)) {
        return sendJson(res, 400, { error: 'Mật khẩu hiện tại không đúng.' });
      }
      if (newPw.length < 6) {
        return sendJson(res, 400, { error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
      }
      auth.user.passwordHash = hashPassword(newPw);
    }

    await saveUsers(auth.users);
    return sendJson(res, 200, { user: publicUser(auth.user) });
  }

  if (path === '/api/auth/face' && method === 'PUT') {
    const auth = await getAuthenticatedUser(req);
    if (!auth) return sendJson(res, 401, { error: 'Vui lòng đăng nhập để đăng ký gương mặt.' });

    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Dữ liệu gương mặt không hợp lệ.' }); }

    if (body.consentAccepted !== true) {
      return sendJson(res, 400, {
        error: 'Bạn cần đánh dấu đồng ý cho phép hệ thống thu thập và xử lý dữ liệu sinh trắc học gương mặt trước khi đăng ký.',
      });
    }

    const alreadyHasFace = Array.isArray(auth.user.faceDescriptors) && auth.user.faceDescriptors.length > 0;
    if (alreadyHasFace) {
      const curPw = String(body.currentPassword || '');
      if (!curPw || !verifyPassword(curPw, auth.user.passwordHash)) {
        return sendJson(res, 403, { error: 'Vui lòng nhập đúng mật khẩu tài khoản để thay đổi dữ liệu gương mặt.' });
      }
    }

    const raw = body.descriptors;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 8) {
      return sendJson(res, 400, { error: 'Cần từ 1 đến 8 mẫu vector gương mặt.' });
    }
    const clean = [];
    for (const vec of raw) {
      if (!Array.isArray(vec) || vec.length !== 128) {
        return sendJson(res, 400, { error: 'Vector gương mặt phải có đúng 128 chiều (SFace).' });
      }
      clean.push(vec.map((v) => Number(Number(v).toFixed(6))));
    }
    auth.user.faceDescriptors = clean;
    auth.user.faceConsentAt = new Date().toISOString();
    await saveUsers(auth.users);
    await appendLog('FACE_CONSENT_ENROLL', auth.user.email, `Đồng ý và lưu ${clean.length} mẫu vector gương mặt`);
    return sendJson(res, 200, { user: publicUser(auth.user) });
  }

  if (path === '/api/auth/face' && method === 'DELETE') {
    const auth = await getAuthenticatedUser(req);
    if (!auth) return sendJson(res, 401, { error: 'Chưa đăng nhập.' });
    let body = {};
    try { body = await readJsonBody(req); } catch { /* ignore */ }
    const curPw = String(body.currentPassword || '');
    if (!curPw || !verifyPassword(curPw, auth.user.passwordHash)) {
      return sendJson(res, 403, { error: 'Vui lòng nhập đúng mật khẩu tài khoản để xóa dữ liệu gương mặt.' });
    }
    auth.user.faceDescriptors = [];
    auth.user.faceConsentAt = null;
    await saveUsers(auth.users);
    await appendLog('FACE_DATA_DELETED', auth.user.email, 'Người dùng rút lại sự đồng ý và xóa dữ liệu gương mặt');
    return sendJson(res, 200, { user: publicUser(auth.user) });
  }

  if (path === '/api/auth/delete-account' && method === 'POST') {
    const auth = await getAuthenticatedUser(req);
    if (!auth) return sendJson(res, 401, { error: 'Vui lòng đăng nhập để thực hiện thao tác này.' });
    if (auth.user.isAdmin) {
      return sendJson(res, 403, { error: 'Tài khoản quản trị viên hệ thống không thể tự xóa.' });
    }

    let body = {};
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Dữ liệu gửi lên không hợp lệ.' }); }
    const curPw = String(body.currentPassword || '');
    if (!curPw || !verifyPassword(curPw, auth.user.passwordHash)) {
      return sendJson(res, 403, { error: 'Mật khẩu xác nhận không chính xác. Không thể xóa tài khoản.' });
    }

    const deletedId = auth.user.id;
    const remaining = auth.users.filter((u) => u.id !== deletedId);
    await saveUsers(remaining);
    await deleteUserEvaluations(deletedId);
    await appendLog('ACCOUNT_SELF_DELETED', `user:${deletedId.slice(0, 6)}`, 'Chủ thể dữ liệu yêu cầu xóa vĩnh viễn tài khoản và dữ liệu sinh trắc học');
    return sendJson(res, 200, { ok: true, message: 'Tài khoản và toàn bộ dữ liệu liên quan đã được xóa vĩnh viễn.' }, { 'Set-Cookie': makeSessionCookie('', 0) });
  }

  // ---- PRESENTATION EVALUATIONS ----
  if (path === '/api/auth/evaluations' && method === 'GET') {
    const auth = await getAuthenticatedUser(req);
    if (!auth) return sendJson(res, 401, { error: 'Vui lòng đăng nhập để xem lịch sử đánh giá.' });
    const map = await loadEvaluationsMap();
    const list = Array.isArray(map[auth.user.id]) ? map[auth.user.id] : [];
    return sendJson(res, 200, { evaluations: list });
  }

  if (path === '/api/auth/evaluations' && method === 'POST') {
    const auth = await getAuthenticatedUser(req);
    if (!auth) return sendJson(res, 401, { error: 'Vui lòng đăng nhập để lưu đánh giá.' });
    let body;
    try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Dữ liệu đánh giá không hợp lệ.' }); }

    const overallScore = Math.max(0, Math.min(100, Math.round(Number(body.overallScore) || 0)));
    const record = {
      id: randomBytes(8).toString('hex'),
      savedAt: new Date().toISOString(),
      deckName: String(body.deckName || 'Bài thuyết trình').trim().slice(0, 160),
      deckType: String(body.deckType || 'pptx').slice(0, 16),
      totalSlides: Math.max(0, Math.min(500, Math.round(Number(body.totalSlides) || 0))),
      visitedSlides: Math.max(0, Math.min(500, Math.round(Number(body.visitedSlides) || 0))),
      durationSec: Math.max(0, Math.round(Number(body.durationSec) || 0)),
      overallScore,
      grade: String(body.grade || '').slice(0, 40),
      criteria: {
        pacing: Math.max(0, Math.min(100, Math.round(Number(body.criteria?.pacing) || 0))),
        audience: Math.max(0, Math.min(100, Math.round(Number(body.criteria?.audience) || 0))),
        engagement: Math.max(0, Math.min(100, Math.round(Number(body.criteria?.engagement) || 0))),
        content: Math.max(0, Math.min(100, Math.round(Number(body.criteria?.content) || 0))),
      },
      slideDurations: Array.isArray(body.slideDurations)
        ? body.slideDurations.slice(0, 120).map((s) => ({
          index: Number(s.index) || 0,
          title: String(s.title || '').slice(0, 60),
          sec: Math.max(0, Math.round(Number(s.sec) || 0)),
        }))
        : [],
      metrics: body.metrics && typeof body.metrics === 'object' ? body.metrics : {},
      strengths: Array.isArray(body.strengths) ? body.strengths.slice(0, 8).map((s) => String(s).slice(0, 260)) : [],
      improvements: Array.isArray(body.improvements) ? body.improvements.slice(0, 8).map((s) => String(s).slice(0, 260)) : [],
      criteriaDetails: Array.isArray(body.criteriaDetails)
        ? body.criteriaDetails.slice(0, 6).map((c) => ({
          key: String(c.key || '').slice(0, 24),
          label: String(c.label || '').slice(0, 80),
          score: Math.max(0, Math.min(100, Math.round(Number(c.score) || 0))),
          summary: String(c.summary || '').slice(0, 260),
        }))
        : [],
    };

    const map = await loadEvaluationsMap();
    const list = Array.isArray(map[auth.user.id]) ? map[auth.user.id] : [];
    list.unshift(record);
    if (list.length > 50) list.length = 50;
    map[auth.user.id] = list;
    await saveEvaluationsMap(map);
    return sendJson(res, 201, { evaluation: record });
  }

  const evalDelMatch = path.match(/^\/api\/auth\/evaluations\/([^/]+)$/);
  if (evalDelMatch && method === 'DELETE') {
    const auth = await getAuthenticatedUser(req);
    if (!auth) return sendJson(res, 401, { error: 'Chưa đăng nhập.' });
    const evalId = decodeURIComponent(evalDelMatch[1]);
    const map = await loadEvaluationsMap();
    const list = Array.isArray(map[auth.user.id]) ? map[auth.user.id] : [];
    const next = list.filter((e) => e.id !== evalId);
    map[auth.user.id] = next;
    await saveEvaluationsMap(map);
    return sendJson(res, 200, { ok: true });
  }

  // ---- ADMIN MANAGEMENT APIs ----
  if (path.startsWith('/api/admin/')) {
    const auth = await getAuthenticatedUser(req);
    if (!auth) return sendJson(res, 401, { error: 'Chưa đăng nhập.' });
    if (!auth.user.isAdmin) return sendJson(res, 403, { error: 'Bạn không có quyền quản trị hệ thống.' });

    if (path === '/api/admin/overview' && method === 'GET') {
      const users = auth.users.map(publicUser);
      const [settings, logs] = await Promise.all([loadSettings(), loadLogs()]);
      const stats = {
        totalUsers: users.length,
        activeUsers: users.filter((u) => u.status !== 'locked').length,
        lockedUsers: users.filter((u) => u.status === 'locked').length,
        faceEnrolledUsers: users.filter((u) => u.hasFaceData).length,
        faceConsentedUsers: users.filter((u) => Boolean(u.faceConsentAt)).length,
        adminCount: users.filter((u) => u.isAdmin).length,
        activeSessions: users.filter((u) => u.lastLoginAt).length,
        storageMode: getStorageMode(),
        uptimeSec: Math.floor((Date.now() - SERVER_START) / 1000),
      };
      return sendJson(res, 200, { me: publicUser(auth.user), stats, users, settings, logs });
    }

    if (path === '/api/admin/settings' && method === 'PUT') {
      let body;
      try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Dữ liệu không hợp lệ.' }); }
      const cur = await loadSettings();
      const next = {
        allowRegistration: typeof body.allowRegistration === 'boolean' ? body.allowRegistration : cur.allowRegistration,
        maintenanceMode: typeof body.maintenanceMode === 'boolean' ? body.maintenanceMode : cur.maintenanceMode,
        announcement: typeof body.announcement === 'string' ? body.announcement.trim().slice(0, 240) : cur.announcement,
      };
      await saveSettings(next);
      await appendLog('ADMIN_SETTINGS', auth.user.username || auth.user.email, `Đăng ký: ${next.allowRegistration ? 'Bật' : 'Tắt'}, Bảo trì: ${next.maintenanceMode ? 'Bật' : 'Tắt'}`);
      return sendJson(res, 200, { settings: next });
    }

    if (path === '/api/admin/users' && method === 'POST') {
      let body;
      try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Dữ liệu không hợp lệ.' }); }

      const fullName = String(body.fullName || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (fullName.length < 2) return sendJson(res, 400, { error: 'Họ tên phải có ít nhất 2 ký tự.' });
      if (!EMAIL_RE.test(email)) return sendJson(res, 400, { error: 'Email không hợp lệ.' });
      if (password.length < 6) return sendJson(res, 400, { error: 'Mật khẩu tối thiểu 6 ký tự.' });
      if (auth.users.some((u) => u.email === email)) return sendJson(res, 409, { error: 'Email đã tồn tại.' });

      const palette = ['#3b82f6', '#10b981', '#8b5cf6', '#ec4899', '#f59e0b', '#06b6d4'];
      const created = {
        id: randomBytes(12).toString('hex'),
        username: '',
        email,
        fullName,
        organization: String(body.organization || '').trim(),
        role: String(body.role || '').trim(),
        bio: '',
        avatarColor: palette[auth.users.length % palette.length],
        isAdmin: Boolean(body.isAdmin),
        status: 'active',
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString(),
        lastLoginAt: null,
      };
      auth.users.push(created);
      await saveUsers(auth.users);
      return sendJson(res, 201, { user: publicUser(created) });
    }

    const userMatch = path.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (userMatch) {
      const targetId = decodeURIComponent(userMatch[1]);
      const idx = auth.users.findIndex((u) => u.id === targetId);
      if (idx === -1) return sendJson(res, 404, { error: 'Không tìm thấy người dùng.' });
      const target = auth.users[idx];

      if (method === 'PUT') {
        let body;
        try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { error: 'Dữ liệu không hợp lệ.' }); }

        if (target.id === auth.user.id && body.status === 'locked') {
          return sendJson(res, 400, { error: 'Không thể tự khóa tài khoản đang đăng nhập.' });
        }
        if (target.username === 'ADMIN' && body.isAdmin === false) {
          return sendJson(res, 400, { error: 'Không thể gỡ quyền quản trị của tài khoản ADMIN gốc.' });
        }

        if (typeof body.fullName === 'string' && body.fullName.trim().length >= 2) target.fullName = body.fullName.trim();
        if (typeof body.organization === 'string') target.organization = body.organization.trim();
        if (typeof body.role === 'string') target.role = body.role.trim();
        if (body.status === 'active' || body.status === 'locked') target.status = body.status;
        if (typeof body.isAdmin === 'boolean') target.isAdmin = body.isAdmin;
        if (body.clearFace === true) {
          target.faceDescriptors = [];
          target.faceConsentAt = null;
        }
        if (typeof body.newPassword === 'string' && body.newPassword.length >= 6) {
          target.passwordHash = hashPassword(body.newPassword);
        }

        await saveUsers(auth.users);
        await appendLog('ADMIN_UPDATE_USER', auth.user.username || auth.user.email, `Cập nhật tài khoản ${target.username || target.email}`);
        return sendJson(res, 200, { user: publicUser(target) });
      }

      if (method === 'DELETE') {
        if (target.username === 'ADMIN' || target.id === auth.user.id) {
          return sendJson(res, 400, { error: 'Không thể xóa tài khoản ADMIN gốc hoặc tài khoản đang đăng nhập.' });
        }
        const removedEmail = target.email;
        const removedId = target.id;
        auth.users.splice(idx, 1);
        await saveUsers(auth.users);
        await deleteUserEvaluations(removedId);
        await appendLog('ADMIN_DELETE_USER', auth.user.username || auth.user.email, `Xóa tài khoản ${removedEmail}`);
        return sendJson(res, 200, { ok: true });
      }
    }
  }

  return sendJson(res, 404, { error: 'API endpoint không tồn tại.' });
}
