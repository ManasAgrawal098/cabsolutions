import { query } from '../lib/db.js';
import { mapsEnabled, drivingDistance } from '../lib/maps.js';
import { SETTINGS, VEHICLES, OTHER_ROUTE_ID, routeById, routeLabel, computeFare } from '../lib/settings.js';
import {
  handler, HttpError, getBody, clean, normalisePhone, todayIST, addDays,
  newBookingId, serialise, notifyTeam,
} from '../lib/util.js';

// POST /api/bookings  → create a booking
export default handler(async (req, res) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.');
  const b = getBody(req);

  // Bots fill every field, people never see this one
  if (clean(b.website)) return res.status(200).json({ ok: true, id: 'SC000000' });

  const name = clean(b.name, 80);
  const phone = normalisePhone(b.phone);
  const email = clean(b.email, 120);
  const bitsId = clean(b.bitsId, 20).toUpperCase();
  const routeId = clean(b.routeId, 40);
  const vehicle = clean(b.vehicle, 20);
  const travelDate = clean(b.travelDate, 10);
  const travelTime = clean(b.travelTime, 5);
  const passengers = parseInt(b.passengers, 10) || 1;
  const notes = clean(b.notes, 500);
  let pickup = clean(b.pickup, 150);
  let dropoff = clean(b.dropoff, 150);
  let distanceKm = parseInt(b.distanceKm, 10) || null;
  const pickupPlaceId = clean(b.pickupPlaceId, 300) || null;
  const dropoffPlaceId = clean(b.dropoffPlaceId, 300) || null;

  if (name.length < 2) throw new HttpError(400, 'Please enter your name.');
  if (!phone) throw new HttpError(400, 'Please enter a valid 10-digit mobile number.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'That email address looks wrong.');
  if (!VEHICLES[vehicle]) throw new HttpError(400, 'Please choose a vehicle.');

  let label;
  if (routeId === OTHER_ROUTE_ID) {
    if (!pickup || !dropoff) throw new HttpError(400, 'Please enter both pickup and drop location.');
    label = `${pickup} → ${dropoff}`;
    // Work out the distance ourselves (don't rely on the browser's number)
    if (mapsEnabled()) {
      try {
        const d = await drivingDistance(
          pickupPlaceId ? { placeId: pickupPlaceId } : { address: pickup },
          dropoffPlaceId ? { placeId: dropoffPlaceId } : { address: dropoff }
        );
        distanceKm = d.km;
      } catch {
        // keep whatever distance the student typed, if any
      }
    }
  } else {
    const route = routeById(routeId);
    if (!route) throw new HttpError(400, 'Please choose a route.');
    label = routeLabel(route);
    if (!pickup) pickup = route.from;
    if (!dropoff) dropoff = route.to;
  }

  const today = todayIST();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) throw new HttpError(400, 'Please choose a travel date.');
  if (travelDate < today) throw new HttpError(400, 'Travel date is in the past.');
  if (travelDate > addDays(today, SETTINGS.maxDaysAhead)) {
    throw new HttpError(400, `Bookings open ${SETTINGS.maxDaysAhead} days ahead. Please pick an earlier date.`);
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(travelTime)) throw new HttpError(400, 'Please choose a pickup time.');

  // At least minNoticeHours between now and pickup (times are India time)
  const pickupAt = Date.parse(`${travelDate}T${travelTime}:00+05:30`);
  if (SETTINGS.minNoticeHours && pickupAt < Date.now() + SETTINGS.minNoticeHours * 3600e3) {
    throw new HttpError(400, `Bookings need at least ${SETTINGS.minNoticeHours} hours' notice. Please pick a later pickup time.`);
  }

  const stopped = await query('SELECT reason FROM blocked_dates WHERE travel_date = $1', [travelDate]);
  if (stopped.length) {
    throw new HttpError(400, `Sorry, bookings are closed for this day.${stopped[0].reason ? ` ${stopped[0].reason}` : ''} Please pick another date or message us on WhatsApp.`);
  }

  const max = VEHICLES[vehicle].maxPassengers;
  if (passengers < 1 || passengers > max) {
    throw new HttpError(400, `${VEHICLES[vehicle].label} takes up to ${max} passengers.`);
  }

  // Stop accidental double bookings
  const dupes = await query(
    `SELECT id FROM bookings WHERE phone = $1 AND travel_date = $2 AND route_label = $3
       AND status IN ('pending','confirmed') LIMIT 1`,
    [phone, travelDate, label]
  );
  if (dupes.length) {
    throw new HttpError(409, `You already have booking ${dupes[0].id} for this trip. Check it on the "My booking" page.`);
  }

  const { fare, basis } = computeFare(routeId, vehicle, distanceKm);

  let id;
  for (let i = 0; i < 5; i++) {
    id = newBookingId();
    const rows = await query(
      `INSERT INTO bookings (id, name, bits_id, phone, email, route_id, route_label, vehicle,
         travel_date, travel_time, pickup, dropoff, distance_km, passengers,
         notes, est_fare, fare_basis)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (id) DO NOTHING RETURNING *`,
      [id, name, bitsId || null, phone, email || null, routeId, label, vehicle, travelDate, travelTime,
       pickup, dropoff, distanceKm, passengers, notes || null, fare, basis]
    );
    if (rows.length) {
      const booking = serialise(rows[0]);
      await notifyTeam(`New cab booking ${id}: ${label} on ${travelDate}`, [
        `Booking: ${id}`, `Name: ${name} (${bitsId || 'no ID'})`, `Phone: ${phone}`,
        `Route: ${label}`, `When: ${travelDate} ${travelTime}`, `Vehicle: ${VEHICLES[vehicle].label}`,
        `Passengers: ${passengers}`, distanceKm ? `Road distance: ${distanceKm} km` : '',
        `Estimated fare: ${fare != null ? `Rs. ${fare}` : 'on request'}`, `Notes: ${notes || '-'}`,
      ]);
      return res.status(201).json({ ok: true, booking });
    }
  }
  throw new Error('Could not create a unique booking ID');
});
