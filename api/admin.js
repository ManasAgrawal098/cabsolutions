import { query } from '../lib/db.js';
import { alertAll } from '../lib/alerts.js';
import { loadRides, tripText } from '../lib/carpool.js';
import { handler, HttpError, getBody, clean, checkAdmin, serialise, todayIST } from '../lib/util.js';

const STATUSES = ['pending', 'confirmed', 'completed', 'cancelled'];

// GET   /api/admin?status=&from=&to=&q=  → list bookings (cleared ones are hidden)
// POST  /api/admin {action:'clear_cancelled'} → hide every cancelled booking from this page
// PATCH /api/admin {id, status, driver_name, driver_phone, vehicle_number, final_fare, admin_note}
// Every request needs the header  x-admin-password: <ADMIN_PASSWORD>
export default handler(async (req, res) => {
  checkAdmin(req);

  if (req.method === 'GET') {
    const q = req.query || {};
    const where = ['cleared = false'];
    const params = [];
    const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };

    if (q.status && STATUSES.includes(q.status)) add('status = ?', q.status);
    if (q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)) add('travel_date >= ?', q.from);
    if (q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)) add('travel_date <= ?', q.to);
    if (q.q) {
      const term = `%${clean(q.q, 60)}%`;
      params.push(term);
      const p = `$${params.length}`;
      where.push(`(id ILIKE ${p} OR name ILIKE ${p} OR phone ILIKE ${p} OR bits_id ILIKE ${p} OR route_label ILIKE ${p})`);
    }

    const rows = await query(
      `SELECT * FROM bookings WHERE ${where.join(' AND ')}
       ORDER BY travel_date ASC, travel_time ASC, created_at ASC LIMIT 500`,
      params
    );
    const counts = await query(
      `SELECT
         COUNT(*) FILTER (WHERE status <> 'cancelled')::int AS uncancelled,
         COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
         COUNT(*) FILTER (WHERE status = 'confirmed' AND travel_date >= $1)::int AS upcoming,
         COUNT(*) FILTER (WHERE travel_date = $1 AND status IN ('pending','confirmed'))::int AS today,
         COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
         COUNT(*) FILTER (WHERE status = 'cancelled' AND cleared = false)::int AS cancelled
       FROM bookings`,
      [todayIST()]
    );
    // Upcoming uncancelled rides, for the per-day summary and vendor messages
    const upcoming = await query(
      `SELECT id, travel_date, travel_time, vehicle, pickup, dropoff, passengers, status
       FROM bookings WHERE travel_date >= $1 AND status IN ('pending','confirmed')
       ORDER BY travel_date ASC, travel_time ASC LIMIT 2000`,
      [todayIST()]
    );
    return res.status(200).json({ bookings: rows.map(serialise), upcoming: upcoming.map(serialise), counts: counts[0], today: todayIST() });
  }

  if (req.method === 'POST') {
    const b = getBody(req);
    if (b.action !== 'clear_cancelled') throw new HttpError(400, 'Unknown action.');
    // Hidden from the admin page only: students can still see their cancelled booking
    const rows = await query(
      `UPDATE bookings SET cleared = true, updated_at = now()
       WHERE status = 'cancelled' AND cleared = false RETURNING id`
    );
    return res.status(200).json({ cleared: rows.length });
  }

  if (req.method === 'PATCH') {
    const b = getBody(req);
    const id = clean(b.id, 12).toUpperCase();
    if (!id) throw new HttpError(400, 'Missing booking ID.');
    if (b.status && !STATUSES.includes(b.status)) throw new HttpError(400, 'Unknown status.');

    const fare = b.final_fare === '' || b.final_fare == null ? null : parseInt(b.final_fare, 10);
    if (fare != null && (Number.isNaN(fare) || fare < 0)) throw new HttpError(400, 'Final fare must be a number.');

    const [old] = await query('SELECT status, carpool_with FROM bookings WHERE id = $1', [id]);
    const rows = await query(
      `UPDATE bookings SET
         status = COALESCE($2, status),
         driver_name = $3, driver_phone = $4, vehicle_number = $5,
         final_fare = $6, admin_note = $7,
         cancelled_by = CASE WHEN $2 = 'cancelled' AND status <> 'cancelled' THEN 'team'
                             WHEN $2 IS NOT NULL AND $2 <> 'cancelled' THEN NULL
                             ELSE cancelled_by END,
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, b.status || null, clean(b.driver_name, 80) || null, clean(b.driver_phone, 20) || null,
       clean(b.vehicle_number, 20).toUpperCase() || null, fare, clean(b.admin_note, 500) || null]
    );
    if (!rows.length) throw new HttpError(404, 'Booking not found.');
    const now = rows[0];
    if (old.carpool_with && now.status !== old.status && ['confirmed', 'cancelled'].includes(now.status)) {
      const [x] = await loadRides(query, [old.carpool_with]);
      const car = [now.driver_name, now.vehicle_number].filter(Boolean).join(', ');
      if (x) await alertAll(x.riders.map((r) => ({
        to: r, open: x.c.id, trip: tripText(x, x.times[r.hub]),
        ...(now.status === 'confirmed'
          ? { title: 'Your cab is confirmed', text: `Our team confirmed your cab.${car ? ` Driver: ${car}.` : ''} Your share is Rs. ${x.money.byId[r.member_id].amount}.` }
          : { title: 'Your cab was cancelled', text: 'Our team had to cancel this cab. You can ask up to 3 backup cabs in one tap.' }),
      })));
    }
    return res.status(200).json({ booking: serialise(now) });
  }

  throw new HttpError(405, 'Method not allowed.');
});
