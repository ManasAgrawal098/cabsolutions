import { query } from '../lib/db.js';
import { handler, HttpError, getBody, normalisePhone } from '../lib/util.js';
import { currentMember, requireMember, verifyGoogle, saveMember, startSession, endSession, signInReady, devLogin, sameSite, card } from '../lib/auth.js';

// Made-up students for local testing only (DEV_LOGIN=1, never on Vercel)
const DEV = ['Sohum Chakraborty', 'Manas Agrawal', 'Priyanshi', 'Aarav Mehta', 'Isha Rao', 'Kabir Singh'];
const devUser = (i) => ({ id: `dev-${i}`, email: `f2025000${i}@pilani.bits-pilani.ac.in`, name: DEV[i] });

const mine = (m) => (m ? { ...card(m), fullName: m.name, email: m.email, phone: m.phone, id: m.id, woman: m.woman, alertEmail: m.alert_email, alertWhatsapp: m.alert_whatsapp } : null);

// GET    /api/session                 → who is signed in, and how to sign in
// POST   {credential}                 → sign in with Google
// PATCH  {phone, alertEmail, alertWhatsapp, woman} → change any of these
// DELETE                              → sign out
export default handler(async (req, res) => {
  if (req.method === 'GET') {
    const m = signInReady() || devLogin() ? await currentMember(req) : null;
    const unseen = m ? (await query('SELECT count(*)::int n FROM alerts WHERE member_id = $1 AND NOT seen', [m.id]))[0].n : 0;
    return res.status(200).json({
      unseen, member: mine(m), ready: signInReady(), clientId: process.env.GOOGLE_CLIENT_ID || null,
      people: devLogin() ? DEV.map((name, i) => ({ id: `dev-${i}`, name })) : undefined,
    });
  }
  sameSite(req);
  const b = getBody(req);
  if (req.method === 'POST') {
    let who;
    if (b.person != null) {
      const i = Number(String(b.person).replace('dev-', ''));
      if (!devLogin() || !DEV[i]) throw new HttpError(403, 'Not available.');
      who = devUser(i);
    } else who = await verifyGoogle(b.credential);
    const m = await saveMember(who);
    startSession(res, m.id);
    return res.status(200).json({ member: mine(m) });
  }
  if (req.method === 'PATCH') {
    const m = await requireMember(req);
    const phone = b.phone == null ? m.phone : normalisePhone(b.phone);
    if (b.phone != null && !phone) throw new HttpError(400, 'Please enter a valid 10-digit mobile number.');
    const flag = (v, old) => (typeof v === 'boolean' ? v : old);
    const [row] = await query('UPDATE members SET phone = $2, alert_email = $3, alert_whatsapp = $4, woman = $5 WHERE id = $1 RETURNING *',
      [m.id, phone, flag(b.alertEmail, m.alert_email), flag(b.alertWhatsapp, m.alert_whatsapp), flag(b.woman, m.woman)]);
    return res.status(200).json({ member: mine(row) });
  }
  if (req.method === 'DELETE') {
    endSession(res);
    return res.status(200).json({ member: null });
  }
  throw new HttpError(405, 'Method not allowed.');
});
