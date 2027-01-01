// Who is who, without accounts. A student gives a name and WhatsApp number once; this browser then keeps
// a random key in a cookie. We store only a hash of it, so nobody can read keys out of the database.
// Nobody is checked: a typed number never opens what somebody else did on another phone.
import crypto from 'node:crypto';
import { query } from './db.js';
import { HttpError, clean, normalisePhone } from './util.js';

const COOKIE = 'sc_me';
const DAYS = 400; // the longest browsers allow
const PER_NUMBER = 6; // new devices for one number in a day

const hash = (key) => crypto.createHash('sha256').update(key).digest('hex');
const keyOf = (req) => {
  const key = String(req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  return /^[\w-]{43}$/.test(key || '') ? key : null;
};
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.VERCEL ? '; Secure' : ''}`;
export const forget = (res) => res.setHeader('Set-Cookie', cookie('', 0));
/** Start the 400 days again, so people who keep coming back are never forgotten. */
export const remember = (req, res) => res.setHeader('Set-Cookie', cookie(keyOf(req), DAYS * 86400));

/** The student this browser belongs to, or null. Blocked people count as nobody. */
export async function currentMember(req) {
  const key = keyOf(req);
  if (!key) return null;
  const [m] = await query('SELECT * FROM members WHERE key_hash = $1 AND NOT banned', [hash(key)]);
  return m || null;
}
export async function requireMember(req) {
  const m = await currentMember(req);
  if (!m) throw new HttpError(401, 'Please add your name and WhatsApp number first.');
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

/** Check a typed name, number and email. Names end up in other people's alerts, so no links or digits. */
export async function readDetails(b, now = null) {
  const name = clean(b.name, 60).replace(/\s+/g, ' ');
  if (!/^\p{L}[\p{L}\p{M} .'’-]+$/u.test(name) || /\p{L}{2}\.\p{L}{2}/u.test(name)) throw new HttpError(400, 'Please enter your name, letters only.');
  const phone = normalisePhone(b.phone);
  if (!phone) throw new HttpError(400, 'Please enter a valid 10-digit mobile number.');
  const email = clean(b.email, 120).toLowerCase() || null;
  if (email && !/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)) throw new HttpError(400, 'That email address looks wrong.');
  if (phone !== now?.phone && (await query('SELECT 1 FROM members WHERE phone = $1 AND banned LIMIT 1', [phone])).length) throw new HttpError(403, 'This number has been blocked by the team.');
  return { name, phone, email };
}

/** A new student on a new browser. */
export async function addMember(res, { name, phone, email }) {
  const [{ n }] = await query(`SELECT count(*)::int n FROM members WHERE phone = $1 AND created_at > now() - interval '1 day'`, [phone]);
  if (n >= PER_NUMBER) throw new HttpError(429, 'This number was added on too many devices today. Please try again tomorrow.');
  const key = crypto.randomBytes(32).toString('base64url');
  const [m] = await query('INSERT INTO members (id, key_hash, name, phone, email) VALUES ($1,$2,$3,$4,$5) RETURNING *', [crypto.randomUUID(), hash(key), name, phone, email]);
  res.setHeader('Set-Cookie', cookie(key, DAYS * 86400));
  return m;
}

/** What other students see: first name and last initial. Never an email or number. */
export function card(m) {
  const parts = m.name.trim().split(/\s+/);
  return { name: parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0] };
}
