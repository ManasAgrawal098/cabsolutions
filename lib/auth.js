// BITS sign-in. Google proves who someone is, then we keep them signed in with our own signed cookie.
import crypto from 'node:crypto';
import { query, ConfigError } from './db.js';
import { HttpError, clean } from './util.js';

const COOKIE = 'sc_session';
const DAYS = 30;
const domains = () => (process.env.STUDENT_DOMAINS || 'pilani.bits-pilani.ac.in').split(',').map((d) => d.trim().toLowerCase());

// Pretend sign-in for local testing. It can never switch on at Vercel.
export const devLogin = () => process.env.DEV_LOGIN === '1' && !process.env.VERCEL;
export const signInReady = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.SESSION_SECRET);

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 24) throw new ConfigError('Sign-in is not set up yet. Add GOOGLE_CLIENT_ID and SESSION_SECRET (24+ characters) in Vercel, then redeploy.');
  return s;
}
const sign = (text) => crypto.createHmac('sha256', secret()).update(text).digest('base64url');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function cookie(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.VERCEL ? '; Secure' : ''}`;
}
export function startSession(res, memberId) {
  const body = Buffer.from(JSON.stringify({ id: memberId, exp: Date.now() + DAYS * 864e5 })).toString('base64url');
  res.setHeader('Set-Cookie', cookie(`${body}.${sign(body)}`, DAYS * 86400));
}
export const endSession = (res) => res.setHeader('Set-Cookie', cookie('', 0));

/** The signed-in student, or null. Banned accounts count as signed out. */
export async function currentMember(req) {
  const raw = String(req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  const [body, mac] = raw.split('.');
  if (!body || !mac || !same(sign(body), mac)) return null;
  let data;
  try { data = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
  if (!data.id || !(data.exp > Date.now())) return null;
  const rows = await query('SELECT * FROM members WHERE id = $1', [data.id]);
  return rows[0] && !rows[0].banned ? rows[0] : null;
}
export async function requireMember(req) {
  const m = await currentMember(req);
  if (!m) throw new HttpError(401, 'Please sign in with your BITS account first.');
  return m;
}

/** Changes must come from our own pages, not from a form on another site. */
export function sameSite(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  let host;
  try { host = new URL(origin).host; } catch { host = ''; }
  if (host !== (req.headers['x-forwarded-host'] || req.headers.host)) throw new HttpError(403, 'That request came from another website.');
}

let keys = { at: 0, list: [] };
async function googleKeys(kid) {
  if (Date.now() - keys.at > 3600e3 || !keys.list.some((k) => k.kid === kid)) {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new HttpError(502, "Couldn't reach Google. Please try again.");
    keys = { at: Date.now(), list: (await res.json()).keys };
  }
  return keys.list;
}

/** Check a Google ID token: signature, audience, issuer, expiry, and that it is a BITS account. */
export async function verifyGoogle(token, { clientId = process.env.GOOGLE_CLIENT_ID, getKeys = googleKeys, now = Date.now() } = {}) {
  const bad = () => new HttpError(401, "Google sign-in didn't go through. Please try again.");
  if (!clientId) throw new ConfigError('Sign-in is not set up yet. Add GOOGLE_CLIENT_ID in Vercel, then redeploy.');
  const [h, p, s] = String(token || '').split('.');
  if (!h || !p || !s) throw bad();
  let head, body;
  try {
    head = JSON.parse(Buffer.from(h, 'base64url').toString());
    body = JSON.parse(Buffer.from(p, 'base64url').toString());
  } catch { throw bad(); }
  if (head.alg !== 'RS256') throw bad();
  const jwk = (await getKeys(head.kid)).find((k) => k.kid === head.kid);
  if (!jwk) throw bad();
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'));
  if (!ok || body.aud !== clientId || !['accounts.google.com', 'https://accounts.google.com'].includes(body.iss) || !(body.exp * 1000 > now)) throw bad();
  const email = String(body.email || '').toLowerCase();
  // hd is only present on accounts a college or company manages, so a personal Google account can't pass
  if (body.email_verified !== true || !body.hd || !domains().includes(email.split('@')[1])) {
    throw new HttpError(403, `Please use your BITS account (@${domains()[0]}), not a personal one.`);
  }
  return { id: String(body.sub), email, name: titleCase(clean(body.name, 80) || email.split('@')[0]) };
}
const titleCase = (n) => (n === n.toUpperCase() ? n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : n);

export async function saveMember({ id, email, name }) {
  const [m] = await query(
    `INSERT INTO members (id, email, name) VALUES ($1,$2,$3)
     ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name RETURNING *`, [id, email, name]);
  if (m.banned) throw new HttpError(403, 'This account has been blocked by the team.');
  return m;
}

const teamEmails = () => (process.env.TEAM_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
/** What other students see: first name, last initial and batch. Never an email or number. */
export function card(m) {
  const parts = m.name.trim().split(/\s+/);
  const year = /^[a-z]*(20\d\d)/i.exec(m.email)?.[1];
  return {
    name: parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0],
    batch: year ? `${year} batch` : null,
    team: teamEmails().includes(m.email) || undefined,
  };
}
