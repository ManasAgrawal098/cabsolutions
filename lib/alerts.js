// Alerts to students by email and WhatsApp. Every alert is also kept on the site, so nothing is lost
// if a channel is off or fails. Setup: README, "Turn on alerts".
import nodemailer from 'nodemailer';
import { query } from './db.js';

const env = process.env;
const emailVia = () => (env.SMTP_USER && env.SMTP_PASS ? 'smtp' : env.RESEND_API_KEY && env.NOTIFY_FROM ? 'resend' : null);
export const channels = () => ({ email: Boolean(emailVia()), whatsapp: Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID) });
export const siteUrl = () => (env.SITE_URL || 'https://cabsolutions.vercel.app').replace(/\/$/, '');

let mailer;
/** Send one email. Throws if it can't be sent. */
export async function sendEmail(to, subject, text, html) {
  if (emailVia() === 'smtp') {
    mailer ||= nodemailer.createTransport({
      host: env.SMTP_HOST || 'smtp.gmail.com', port: Number(env.SMTP_PORT) || 465, secure: (Number(env.SMTP_PORT) || 465) === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000,
    });
    await mailer.sendMail({ from: { name: "Students' Connect Cabs", address: env.SMTP_USER }, to, subject, text, ...(html && { html }) });
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.NOTIFY_FROM || 'Cab Bookings <onboarding@resend.dev>', to: String(to).split(',').map((t) => t.trim()), subject, text, ...(html && { html }) }),
  });
  if (!res.ok) throw new Error(`Email service said ${res.status}`);
}

const safe = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** The same alert in the site's Golden Hour look: what happened, the trip, one button. Tables and inline styles, because mail apps need them. */
function alertHtml({ name, title, trip, text, url, open }) {
  const font = "font-family:Lexend,'Trebuchet MS',Arial,sans-serif;color:#1b1836";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safe(title)}</title></head>
<body style="margin:0;background:#f4f1fc"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1fc"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:28px">
<tr><td style="background:#8fd6f5;border-radius:28px 28px 0 0;padding:18px 26px"><img src="${siteUrl()}/mark.png" width="32" height="37" alt="" style="vertical-align:middle;background:#ffffff;border-radius:10px;padding:5px"> <span style="${font};font-size:17px;font-weight:800;vertical-align:middle">&nbsp;Students' Connect Cabs</span></td></tr>
<tr><td style="background:#3b3750;height:10px;line-height:10px;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:28px 26px;${font}"><h1 style="margin:0 0 14px;font-size:28px;line-height:1.1;font-weight:800">${safe(title)}</h1>
<p style="margin:0 0 12px;font-size:16px;line-height:1.5">Hi ${safe(name)},<br>${safe(text)}</p>
<p style="margin:0 0 22px;font-size:16px;line-height:1.5;font-weight:700">${safe(trip)}</p>
<a href="${safe(url)}" style="display:inline-block;background:#ff6b4a;color:#1b1836;text-decoration:none;font-size:18px;font-weight:800;padding:15px 28px;border-radius:27px">${open === 'flights' ? 'See your flight' : 'See the cab'}</a></td></tr></table>
<p style="${font};color:#56507a;font-size:14px;line-height:1.5;margin:18px 0 0">Run by students at BITS Pilani. To turn these emails off, open the page above and tap your letter at the top.</p></td></tr></table></body></html>`;
}

// WhatsApp only lets a business start a chat with an approved template, and its blanks can't hold line breaks
const blank = (t) => String(t).replace(/\s+/g, ' ').trim().slice(0, 500);
/** Send the approved "cab_alert" template: 1 = first name, 2 = which trip, 3 = what happened; the button opens the cab. */
export async function sendWhatsApp(phone, { name, trip, text, open }) {
  const res = await fetch(`https://graph.facebook.com/${env.WHATSAPP_API_VERSION || 'v26.0'}/${env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to: `91${phone}`, type: 'template',
      template: {
        name: env.WHATSAPP_TEMPLATE || 'cab_alert', language: { code: env.WHATSAPP_LANGUAGE || 'en' },
        components: [
          { type: 'body', parameters: [name, trip, text].map((t) => ({ type: 'text', text: blank(t) })) },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: blank(open) }] },
        ],
      },
    }),
  });
  if (!res.ok) throw new Error(`WhatsApp said ${res.status}: ${(await res.json().catch(() => ({}))).error?.message || 'no reason given'}`);
}

const attempt = async (on, fn) => {
  if (!on) return 'off';
  try { await fn(); return 'sent'; } catch (e) { console.error('Alert failed', e.message); return `failed: ${e.message}`.slice(0, 200); }
};

/**
 * Tell students something happened. Each item: { to: member row, title, trip, text, open }.
 * open = carpool id, or 'flights'. Never throws: a failed alert must not undo what the student did.
 */
export async function alertAll(items) {
  await Promise.all(items.map(async ({ to, title, trip, text, open }) => {
    try {
      const id = to.member_id || to.id;
      const [m] = await query('SELECT id, name, email, phone, alert_email, alert_whatsapp FROM members WHERE id = $1 AND NOT banned', [id]);
      if (!m) return;
      const [row] = await query('INSERT INTO alerts (member_id, title, body, open) VALUES ($1,$2,$3,$4) RETURNING id', [m.id, title, `${trip}. ${text}`, open]);
      const on = channels(), name = m.name.split(/\s+/)[0];
      const url = `${siteUrl()}/tagalong?cab=${encodeURIComponent(open)}`;
      const [email, whatsapp] = await Promise.all([
        attempt(on.email && m.alert_email && m.email, () => sendEmail(m.email, title, `Hi ${name},\n\n${text}\n\n${trip}\n${url}\n\nStudents' Connect Cabs\nTurn these emails off: open the page above and tap your letter at the top.`, alertHtml({ name, title, trip, text, url, open }))),
        attempt(on.whatsapp && m.alert_whatsapp && m.phone, () => sendWhatsApp(m.phone, { name, trip, text, open })),
      ]);
      await query('UPDATE alerts SET email = $2, whatsapp = $3 WHERE id = $1', [row.id, email, whatsapp]);
    } catch (e) { console.error('Alert could not be saved', e); }
  }));
}
