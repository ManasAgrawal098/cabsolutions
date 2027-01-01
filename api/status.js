import { query } from '../lib/db.js';
import { alertAll } from '../lib/alerts.js';
import { loadRides, tripText } from '../lib/carpool.js';
import { handler, HttpError, getBody, clean, normalisePhone, serialise, todayIST, notifyTeam } from '../lib/util.js';

// What a student is allowed to see about their own booking
function publicView(row) {
  const b = serialise(row);
  const showDriver = ['confirmed', 'completed'].includes(b.status);
  const fare = b.final_fare ?? b.est_fare;
  return {
    id: b.id,
    status: b.status,
    name: b.name,
    route_label: b.route_label,
    vehicle: b.vehicle,
    travel_date: b.travel_date,
    travel_time: b.travel_time,
    pickup: b.pickup,
    dropoff: b.dropoff,
    passengers: b.passengers,
    carpool_with: b.carpool_with,
    est_fare: b.est_fare,
    final_fare: b.final_fare,
    fare_basis: b.fare_basis,
    driver_name: showDriver ? b.driver_name : null,
    driver_phone: showDriver ? b.driver_phone : null,
    vehicle_number: showDriver ? b.vehicle_number : null,
    admin_note: b.admin_note,
    cancelled_by: b.cancelled_by,
    created_at: b.created_at,
    can_cancel: ['pending', 'confirmed'].includes(b.status) && b.travel_date >= todayIST(),
  };
}

async function findBooking(id, phone) {
  const rows = await query('SELECT * FROM bookings WHERE id = $1 AND phone = $2', [id, phone]);
  if (!rows.length) throw new HttpError(404, 'No booking found with that ID and phone number.');
  return rows[0];
}

// GET  /api/status?id=SC...&phone=98...   → booking details
// POST /api/status {id, phone, action:'cancel'} → cancel it
export default handler(async (req, res) => {
  const src = req.method === 'POST' ? getBody(req) : req.query || {};
  const id = clean(src.id, 12).toUpperCase();
  const phone = normalisePhone(src.phone);
  if (!id || !phone) throw new HttpError(400, 'Enter your booking ID and the phone number you booked with.');

  if (req.method === 'GET') {
    return res.status(200).json({ booking: publicView(await findBooking(id, phone)) });
  }

  if (req.method === 'POST') {
    if (src.action !== 'cancel') throw new HttpError(400, 'Unknown action.');
    const current = publicView(await findBooking(id, phone));
    if (!current.can_cancel) throw new HttpError(400, 'This booking can no longer be cancelled online. Please message us on WhatsApp.');
    const rows = await query(
      `UPDATE bookings SET status = 'cancelled', cancelled_by = 'student', updated_at = now()
       WHERE id = $1 AND phone = $2 RETURNING *`,
      [id, phone]
    );
    await notifyTeam(`Booking ${id} cancelled by student`, [`${current.route_label} on ${current.travel_date} ${current.travel_time}`]);
    if (rows[0].carpool_with) {
      const [x] = await loadRides(query, [rows[0].carpool_with]);
      if (x) await alertAll(x.riders.filter((r) => r.member_id !== x.c.host_id).map((r) => ({ to: r, title: 'Your cab was cancelled', trip: tripText(x, x.times[r.hub]), open: x.c.id, text: 'The host cancelled this cab. You can ask up to 3 backup cabs in one tap.' })));
    }
    return res.status(200).json({ booking: publicView(rows[0]) });
  }

  throw new HttpError(405, 'Method not allowed.');
});
