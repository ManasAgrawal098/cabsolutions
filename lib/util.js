import crypto from 'node:crypto';
import { ConfigError } from './db.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Wrap an API handler with consistent JSON errors. */
export function handler(fn) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
      if (err instanceof ConfigError) return res.status(503).json({ error: err.message });
      console.error(err);
      return res.status(500).json({ error: 'Something went wrong on our side. Please try again or message us on WhatsApp.' });
    }
  };
}

export function getBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body;
}

export function clean(value, max = 200) {
  if (value == null) return '';
  return String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

/** Keep the last 10 digits of an Indian mobile number. */
export function normalisePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  const last10 = digits.slice(-10);
  return /^[6-9]\d{9}$/.test(last10) ? last10 : null;
}

/** Today's date in India as YYYY-MM-DD. */
export function todayIST() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const ID_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newBookingId() {
  const bytes = crypto.randomBytes(6);
  let id = 'SC';
  for (const b of bytes) id += ID_CHARS[b % ID_CHARS.length];
  return id;
}

export function checkAdmin(req) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) throw new HttpError(503, 'ADMIN_PASSWORD is not set in Vercel → Settings → Environment Variables.');
  const given = String(req.headers['x-admin-password'] || '');
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  if (!crypto.timingSafeEqual(a, b)) throw new HttpError(401, 'Wrong admin password.');
}

/** Format a DB row for the outside world (dates as plain strings). */
export function serialise(row) {
  if (!row) return row;
  const out = { ...row };
  if (out.travel_date instanceof Date) out.travel_date = out.travel_date.toISOString().slice(0, 10);
  for (const k of ['created_at', 'updated_at']) if (out[k] instanceof Date) out[k] = out[k].toISOString();
  return out;
}

/** Optional email to the team (NOTIFY_EMAIL), sent the same way as student alerts. */
export async function notifyTeam(subject, lines) {
  const to = process.env.NOTIFY_EMAIL;
  if (!to || !(process.env.SMTP_PASS || process.env.RESEND_API_KEY)) return;
  try {
    const { sendEmail } = await import('./alerts.js');
    await sendEmail(to, subject, lines.filter(Boolean).join('\n'));
  } catch (err) {
    console.error('Team email failed', err.message);
  }
}

/** Days on which new bookings are stopped (today onwards), oldest first. */
export async function blockedDates(queryFn) {
  return queryFn(
    'SELECT travel_date, reason FROM blocked_dates WHERE travel_date >= $1 ORDER BY travel_date',
    [todayIST()]
  );
}

/** Keep line breaks, drop other control characters, trim and cap the length. */
export function cleanText(value, max = 1000) {
  if (value == null) return '';
  return String(value).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}

/** Hide phone numbers typed into public posts. */
export const maskPhones = (text) => text.replace(/(?:\+?91[\s-]?)?[6-9](?:[\s-]?\d){9}(?!\d)/g, '[number hidden]');

/** Date and time in India for a moment in time: { date: 'YYYY-MM-DD', time: 'HH:MM' }. */
export function istParts(ms) {
  const d = new Date(Number(ms) + 5.5 * 3600e3).toISOString();
  return { date: d.slice(0, 10), time: d.slice(11, 16) };
}
