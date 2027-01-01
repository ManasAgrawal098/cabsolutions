import { query } from '../lib/db.js';
import { handler, HttpError, getBody, clean, normalisePhone, checkAdmin } from '../lib/util.js';
import { requireMember, sameSite } from '../lib/auth.js';
import { channels, sendEmail, sendWhatsApp } from '../lib/alerts.js';

// GET  /api/alerts            → my last 50 alerts, and marks them as seen
// POST {team:'status'}        → which channels are on and what failed lately (admin password)
// POST {team:'test', email, phone} → send a test alert (admin password)
export default handler(async (req, res) => {
  if (req.method === 'GET') {
    const me = await requireMember(req);
    const rows = await query('SELECT id, title, body, open, seen, created_at FROM alerts WHERE member_id = $1 ORDER BY id DESC LIMIT 50', [me.id]);
    await query('UPDATE alerts SET seen = true WHERE member_id = $1 AND NOT seen', [me.id]);
    return res.status(200).json({ alerts: rows.map((a) => ({ id: a.id, title: a.title, body: a.body, open: a.open, seen: a.seen, at: a.created_at.getTime() })) });
  }
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
  sameSite(req);
  checkAdmin(req);
  const b = getBody(req);
  const on = channels();
  if (b.team === 'status') {
    const [n] = await query(`SELECT count(*) FILTER (WHERE email = 'sent')::int AS email, count(*) FILTER (WHERE whatsapp = 'sent')::int AS whatsapp,
      count(*) FILTER (WHERE email LIKE 'failed%' OR whatsapp LIKE 'failed%')::int AS failed FROM alerts WHERE created_at > now() - interval '7 days'`);
    const bad = await query(`SELECT title, email, whatsapp, created_at FROM alerts WHERE email LIKE 'failed%' OR whatsapp LIKE 'failed%' ORDER BY id DESC LIMIT 3`);
    return res.status(200).json({ on, week: n, failures: bad.map((a) => ({ title: a.title, why: [a.email, a.whatsapp].filter((t) => t?.startsWith('failed')).join(' · '), at: a.created_at.getTime() })) });
  }
  if (b.team === 'test') {
    const out = {};
    const go = async (key, on_, fn) => { if (!on_) { out[key] = 'not set up'; return; } try { await fn(); out[key] = 'sent'; } catch (e) { out[key] = `failed: ${e.message}`; } };
    const email = clean(b.email, 120), phone = normalisePhone(b.phone);
    if (email) await go('email', on.email, () => sendEmail(email, 'Test alert from Cab Solutions', 'If you can read this, email alerts work.'));
    if (b.phone) {
      if (!phone) throw new HttpError(400, 'Please enter a valid 10-digit mobile number.');
      await go('whatsapp', on.whatsapp, () => sendWhatsApp(phone, { name: 'there', trip: 'Delhi Airport to BITS Pilani', text: 'This is a test alert.', open: 'flights' }));
    }
    return res.status(200).json(out);
  }
  throw new HttpError(400, 'Unknown action.');
});
