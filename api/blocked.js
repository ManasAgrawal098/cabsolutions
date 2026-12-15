import { query } from '../lib/db.js';
import { handler, HttpError, getBody, clean, checkAdmin, todayIST, blockedDates } from '../lib/util.js';

// Stop / resume new bookings for a day (admin only).
// GET                         → { blocked: [{ travel_date, reason }] }
// POST   { date, reason }     → stop bookings for that day
// DELETE { date }             → take bookings again
export default handler(async (req, res) => {
  checkAdmin(req);
  const send = async () => res.status(200).json({ blocked: await blockedDates(query) });

  if (req.method === 'GET') return send();

  const b = getBody(req);
  const date = clean(b.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'Please pick a date.');

  if (req.method === 'POST') {
    if (date < todayIST()) throw new HttpError(400, 'That date is in the past.');
    await query(
      `INSERT INTO blocked_dates (travel_date, reason) VALUES ($1, $2)
       ON CONFLICT (travel_date) DO UPDATE SET reason = EXCLUDED.reason`,
      [date, clean(b.reason, 160) || null]
    );
    return send();
  }

  if (req.method === 'DELETE') {
    await query('DELETE FROM blocked_dates WHERE travel_date = $1', [date]);
    return send();
  }

  throw new HttpError(405, 'Method not allowed.');
});
