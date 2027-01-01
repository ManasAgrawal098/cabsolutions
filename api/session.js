import { query } from '../lib/db.js';
import { handler, HttpError, getBody } from '../lib/util.js';
import { currentMember, requireMember, readDetails, addMember, remember, forget, sameSite, card } from '../lib/auth.js';
import { channels } from '../lib/alerts.js';

const mine = (m) => (m ? { ...card(m), fullName: m.name, email: m.email, phone: m.phone, woman: m.woman, alertEmail: m.alert_email, alertWhatsapp: m.alert_whatsapp } : null);

// GET    /api/session                 → who this browser belongs to, and which alerts we can send
// POST   {name, phone, email}         → remember me on this browser
// PATCH  {name, phone, email}         → change my details
// PATCH  {alertEmail, alertWhatsapp, woman} → change any of these
// DELETE                              → forget me on this browser
export default handler(async (req, res) => {
  if (req.method === 'GET') {
    const m = await currentMember(req);
    const unseen = m ? (await query('SELECT count(*)::int n FROM alerts WHERE member_id = $1 AND NOT seen', [m.id]))[0].n : 0;
    if (m) remember(req, res);
    return res.status(200).json({ unseen, member: mine(m), channels: channels() });
  }
  sameSite(req);
  const b = getBody(req);
  if (req.method === 'POST') {
    if (await currentMember(req)) throw new HttpError(409, 'This device already has your details.');
    return res.status(200).json({ member: mine(await addMember(res, await readDetails(b))) });
  }
  if (req.method === 'PATCH') {
    const m = await requireMember(req);
    const d = b.name != null || b.phone != null ? await readDetails({ name: b.name ?? m.name, phone: b.phone ?? m.phone, email: b.email ?? m.email }, m) : m;
    const flag = (v, old) => (typeof v === 'boolean' ? v : old);
    const [row] = await query('UPDATE members SET name = $2, phone = $3, email = $4, alert_email = $5, alert_whatsapp = $6, woman = $7 WHERE id = $1 RETURNING *',
      [m.id, d.name, d.phone, d.email, flag(b.alertEmail, m.alert_email), flag(b.alertWhatsapp, m.alert_whatsapp), flag(b.woman, m.woman)]);
    return res.status(200).json({ member: mine(row) });
  }
  if (req.method === 'DELETE') {
    forget(res);
    return res.status(200).json({ member: null });
  }
  throw new HttpError(405, 'Method not allowed.');
});
