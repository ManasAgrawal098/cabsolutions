import { query, transaction } from '../lib/db.js';
import { SETTINGS, VEHICLES, CARPOOL } from '../lib/settings.js';
import {
  handler, HttpError, getBody, clean, cleanText, normalisePhone, todayIST, addDays, newBookingId, istParts,
  notifyTeam, checkAdmin, maskPhones,
} from '../lib/util.js';
import { currentMember, requireMember, sameSite, card } from '../lib/auth.js';
import { cfg, loadRides, publicRide, fullRide, previewJoin, joinable, leaverFor, mineOf, toSplit, tripText } from '../lib/carpool.js';
import { alertAll } from '../lib/alerts.js';
import { AIRPORTS, fits, matches, liveFlights, flightView, flightTrip } from '../lib/flights.js';
import { hub, isPickup, soloFare, CAMPUS } from '../public/split.js';

const HOURS = 3600e3;
const NEAR = 12 * HOURS; // two trips the same way within 12 hours count as the same journey
const isTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const istMs = (date, time) => Date.parse(`${date}T${time}:00+05:30`);
const newId = () => `CP${newBookingId().slice(2)}`;
const nice = (ms) => new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const placeName = (id) => hub(id).name;

const say = (q, id, body, memberId = null) => q('INSERT INTO carpool_messages (carpool_id, member_id, body) VALUES ($1,$2,$3)', [id, memberId, body]);
const count = async (q, sql, params) => (await q(sql, params))[0].n;

function readPerson(b) {
  const place = clean(b.hub, 30);
  if (!isPickup(place)) throw new HttpError(400, 'Please choose a meeting point.');
  const seats = parseInt(b.seats, 10) || 1;
  const bags = Math.max(0, parseInt(b.bags, 10) || 0);
  if (seats < 1 || seats > 6) throw new HttpError(400, 'Please choose between 1 and 6 seats.');
  if (bags > 10) throw new HttpError(400, 'That is a lot of bags. Please book your own cab.');
  return { hub: place, seats, bags, spot: clean(b.spot, 120) || null, note: cleanText(b.note, 300) || null };
}

/** Our team needs a number for everyone in a cab. Saved once, never shown to other students. */
async function needPhone(q, me, given) {
  const phone = given ? normalisePhone(given) : me.phone;
  if (!phone) throw new HttpError(400, 'Please enter a valid 10-digit mobile number. Only our team sees it.');
  if (phone !== me.phone) await q('UPDATE members SET phone = $2 WHERE id = $1', [me.id, phone]);
  me.phone = phone;
}

/** Already sitting in another cab the same way around this time? */
async function clash(q, memberId, x) {
  const rows = await q(
    `SELECT c.id FROM carpool_riders r JOIN carpools c ON c.id = r.carpool_id LEFT JOIN bookings b ON b.id = c.booking_id
     WHERE r.member_id = $1 AND r.state = 'in' AND NOT r.leaving AND c.state <> 'cancelled' AND COALESCE(b.status,'') <> 'cancelled'
       AND c.dir = $2 AND c.id <> $3 AND abs(extract(epoch FROM (c.depart_at - $4::timestamptz))) < $5 LIMIT 1`,
    [memberId, x.dir, x.id || '', new Date(x.departAt).toISOString(), NEAR / 1000]);
  return rows[0]?.id || null;
}

/** Women-only cabs: both the host and everyone asking must have told us they are women. We can't check it. */
async function needWoman(q, me, said) {
  if (me.woman) return true;
  if (said !== true) return false;
  await q('UPDATE members SET woman = true WHERE id = $1', [me.id]);
  me.woman = true;
  return true;
}

async function one(q, id, options) {
  const [x] = await loadRides(q, [clean(id, 12).toUpperCase()], options);
  if (!x) throw new HttpError(404, "We couldn't find that carpool.");
  return x;
}
const hostOnly = (x, me) => { if (x.c.host_id !== me.id) throw new HttpError(403, 'Only the host can do that.'); };
const alive = (x) => { if (['cancelled', 'completed', 'missed'].includes(x.state)) throw new HttpError(409, { cancelled: 'This carpool was cancelled.', completed: 'This trip is over.', missed: "This cab wasn't requested in time." }[x.state]); };

async function stoppedDay(q, date) {
  const s = await q('SELECT reason FROM blocked_dates WHERE travel_date = $1', [date]);
  if (s.length) throw new HttpError(400, `Sorry, bookings are closed for this day.${s[0].reason ? ` ${s[0].reason}` : ''} Please pick another date.`);
}

const act = {
  async create(req, me, b) {
    const dir = b.dir === 'out' ? 'out' : 'in';
    const vehicle = clean(b.vehicle, 20);
    if (!VEHICLES[vehicle]) throw new HttpError(400, 'Please choose a car.');
    const who = readPerson(b);
    if (who.seats > VEHICLES[vehicle].maxPassengers) throw new HttpError(400, `${VEHICLES[vehicle].label} takes up to ${VEHICLES[vehicle].maxPassengers} passengers.`);
    const date = clean(b.date, 10), time = clean(b.time, 5);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isTime(time)) throw new HttpError(400, 'Please choose a date and time.');
    if (date > addDays(todayIST(), SETTINGS.maxDaysAhead)) throw new HttpError(400, `Carpools open ${SETTINGS.maxDaysAhead} days ahead. Please pick an earlier date.`);
    const departAt = istMs(date, time);
    if (!(departAt >= Date.now() + SETTINGS.minNoticeHours * HOURS)) throw new HttpError(400, `Our team needs at least ${SETTINGS.minNoticeHours} hours' notice. Please pick a later time.`);
    const id = await transaction(async (q) => {
      await q('SELECT 1 FROM members WHERE id = $1 FOR NO KEY UPDATE', [me.id]);
      await stoppedDay(q, date);
      await needPhone(q, me, b.phone);
      if (b.womenOnly === true && !(await needWoman(q, me, b.woman))) throw new HttpError(400, 'Only women can post a women-only cab. Please tick the box that says so.');
      const other = await clash(q, me.id, { dir, departAt });
      if (other) throw new HttpError(409, 'You already have a seat in a carpool this way around that time.');
      if (await count(q, `SELECT count(*)::int n FROM carpools WHERE host_id = $1 AND created_at > now() - interval '1 day'`, [me.id]) >= 5) throw new HttpError(429, 'You have posted 5 carpools today. Please try again tomorrow.');
      const newRide = newId();
      await q(`INSERT INTO carpools (id, host_id, dir, vehicle, depart_at, women_only, note) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [newRide, me.id, dir, vehicle, new Date(departAt).toISOString(), b.womenOnly === true, who.note]);
      await q(`INSERT INTO carpool_riders (carpool_id, member_id, hub, spot, seats, bags, state, joined_at) VALUES ($1,$2,$3,$4,$5,$6,'in',clock_timestamp())`,
        [newRide, me.id, who.hub, who.spot, who.seats, who.bags]);
      // Posting your own cab closes your requests for the same journey
      await withdrawOthers(q, me.id, { dir, departAt, id: newRide });
      return newRide;
    });
    // Anyone whose flight this cab suits hears about it
    const [x] = await loadRides(query, [id]);
    const flights = (await liveFlights(query, 'AND f.dir = $1 AND f.member_id <> $2', [dir, me.id]))
      .filter((f) => (!x.c.women_only || f.woman) && (!f.women_only || x.c.women_only)).map((f) => [f, fits(x, f)]).filter(([, p]) => p).slice(0, 20);
    await alertAll(flights.map(([f, p]) => ({
      to: f, title: 'A cab that fits your flight', trip: tripText(x, p.at), open: id,
      text: `${card(me).name} posted a${x.c.women_only ? ' women-only' : ''} cab that suits ${f.flight_no}. A seat is about Rs. ${p.share}.`,
    })));
    return { id };
  },

  // Ask up to 3 cabs at once. The first host to accept wins and the other requests close themselves.
  async ask(req, me, b) {
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : [b.id]).map((i) => clean(i, 12).toUpperCase()).filter(Boolean))];
    if (!ids.length) throw new HttpError(400, 'Please choose a cab.');
    if (ids.length > CARPOOL.maxAsks) throw new HttpError(400, `You can ask ${CARPOOL.maxAsks} cabs at a time.`);
    const who = readPerson(b);
    const limit = clean(b.limit, 5);
    if (limit && !isTime(limit)) throw new HttpError(400, 'That time looks wrong.');
    const mail = [];
    const results = await transaction(async (q) => {
      await q('SELECT 1 FROM members WHERE id = $1 FOR NO KEY UPDATE', [me.id]);
      await needPhone(q, me, b.phone);
      const out = [];
      for (const x of await loadRides(q, ids)) {
        const no = (error) => out.push({ id: x.c.id, ok: false, error });
        const mine = mineOf(x, me);
        if (mine) { no({ host: 'This is your own cab.', in: "You're already in this cab.", asked: 'You already asked this cab.' }[mine]); continue; }
        if (x.c.women_only && !(await needWoman(q, me, b.woman))) { no('This cab is for women only.'); continue; }
        if (await clash(q, me.id, { dir: x.ride.dir, departAt: x.ride.departAt, id: x.c.id })) { no('You already have a seat in another cab around that time.'); continue; }
        const open = await count(q, `SELECT count(*)::int n FROM carpool_riders r JOIN carpools c ON c.id = r.carpool_id
          WHERE r.member_id = $1 AND r.state = 'asked' AND c.state <> 'cancelled' AND c.dir = $2 AND abs(extract(epoch FROM (c.depart_at - $3::timestamptz))) < $4`,
        [me.id, x.ride.dir, new Date(x.ride.departAt).toISOString(), NEAR / 1000]);
        if (open >= CARPOOL.maxAsks) { no(`You already have ${CARPOOL.maxAsks} requests waiting for this trip. Withdraw one first.`); continue; }
        const person = { id: me.id, ...who };
        let limitAt = null;
        if (limit) {
          // The clock time closest to when the cab would reach them, so trips past midnight work
          const at = previewJoin(x, person).at;
          const day = istParts(at).date;
          limitAt = [-1, 0, 1].map((d) => istMs(addDays(day, d), limit)).sort((p, r) => Math.abs(p - at) - Math.abs(r - at))[0];
        }
        const p = previewJoin(x, { ...person, limitAt });
        if (!p.ok) { no(p.problems[0]); continue; }
        await q(`INSERT INTO carpool_riders (carpool_id, member_id, hub, spot, seats, bags, limit_at, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [x.c.id, me.id, who.hub, who.spot, who.seats, who.bags, limitAt && new Date(limitAt).toISOString(), who.note]);
        mail.push({
          to: x.host, title: `${card(me).name} wants a seat in your cab`, trip: tripText(x), open: x.c.id,
          text: `${card(me).name} is asking for ${who.seats} seat${who.seats > 1 ? 's' : ''} at ${placeName(who.hub)}. Please say yes or no soon, as they may be asking other cabs too.`,
        });
        out.push({ id: x.c.id, ok: true, share: p.share });
      }
      return out;
    });
    await alertAll(mail);
    if (!results.length) throw new HttpError(404, "We couldn't find that carpool.");
    if (!results.some((r) => r.ok)) throw new HttpError(409, results[0].error);
    return { results };
  },

  async withdraw(req, me, b) {
    const rows = await query(`UPDATE carpool_riders SET state = 'withdrawn' WHERE carpool_id = $1 AND member_id = $2 AND state = 'asked' RETURNING id`, [clean(b.id, 12), me.id]);
    if (!rows.length) throw new HttpError(409, 'There is no open request to withdraw. The host may have just answered.');
    return {};
  },

  async accept(req, me, b) {
    const done = await transaction(async (q) => {
      const x = await one(q, b.id, { lock: true });
      hostOnly(x, me); alive(x);
      const r = x.asks.find((a) => String(a.id) === String(b.row));
      if (!r) throw new HttpError(409, 'That request is no longer open.');
      await q('SELECT 1 FROM members WHERE id = $1 FOR NO KEY UPDATE', [r.member_id]);
      if (await clash(q, r.member_id, { dir: x.ride.dir, departAt: x.ride.departAt, id: x.c.id })) {
        throw new HttpError(409, `${card(r).name} just got a seat in another cab.`);
      }
      const person = toSplit(r);
      const p = previewJoin(x, person);
      if (!p.ok) throw new HttpError(409, p.problems[0]);
      const leaver = leaverFor(x, person);
      if (leaver) await q(`UPDATE carpool_riders SET state = 'left' WHERE id = $1`, [leaver.id]);
      const got = await q(`UPDATE carpool_riders SET state = 'in', joined_at = clock_timestamp() WHERE id = $1 AND state = 'asked' RETURNING id`, [r.id]);
      if (!got.length) throw new HttpError(409, 'That request is no longer open.');
      await withdrawOthers(q, r.member_id, { dir: x.ride.dir, departAt: x.ride.departAt, id: x.c.id });
      await say(q, x.c.id, `${card(r).name} joined at ${placeName(r.hub)}.${leaver ? ` They take over ${card(leaver).name}'s seat.` : ''}`);
      await syncBooking(q, x.c.id);
      return { r, before: x };
    });
    const [x] = await loadRides(query, [done.before.c.id]);
    const who = done.r;
    await alertAll([
      { to: who, title: "You're in the cab", trip: tripText(x, x.times[who.hub]), open: x.c.id, text: `The host said yes. Your share is about Rs. ${x.money.byId[who.member_id]?.amount}.` },
      // Nobody should find out later that a far pickup raised their share
      ...x.riders.filter((o) => o.member_id !== me.id && o.member_id !== who.member_id && x.money.byId[o.member_id].amount > (done.before.money.byId[o.member_id]?.amount ?? Infinity))
        .map((o) => ({ to: o, title: 'Your share went up', trip: tripText(x), open: x.c.id, text: `${card(who).name} joined at ${placeName(who.hub)}, which makes the trip longer. Your share is now about Rs. ${x.money.byId[o.member_id].amount}.` })),
    ]);
    return {};
  },

  async decline(req, me, b) {
    const r = await transaction(async (q) => {
      const x = await one(q, b.id, { lock: true });
      hostOnly(x, me);
      const rows = await q(`UPDATE carpool_riders SET state = 'declined' WHERE id = $1 AND carpool_id = $2 AND state = 'asked' RETURNING member_id`, [Number(b.row) || 0, x.c.id]);
      if (!rows.length) throw new HttpError(409, 'That request is no longer open.');
      return { ...x.asks.find((a) => a.member_id === rows[0].member_id), x };
    });
    await alertAll([{ to: r, title: 'That cab could not take you', trip: tripText(r.x), open: r.x.c.id, text: 'The host could not fit you in. Please try another cab, or post your own.' }]);
    return {};
  },

  // Before the cab is requested leaving is free. After that the seat is paid for until someone takes it.
  async leave(req, me, b) {
    const { x, owes } = await transaction(async (q) => {
      const x = await one(q, b.id, { lock: true });
      alive(x);
      if (x.c.host_id === me.id) throw new HttpError(400, 'You are the host. Hand the cab to someone in it, or cancel it.');
      const r = x.riders.find((p) => p.member_id === me.id);
      if (!r) throw new HttpError(409, "You're not in this cab.");
      if (r.leaving) throw new HttpError(409, "You've already said you're leaving.");
      if (x.ride.locked) {
        await q('UPDATE carpool_riders SET leaving = true WHERE id = $1', [r.id]);
        await say(q, x.c.id, `${card(me).name} can't make it. Their share stays the same until someone takes the seat, so nobody else pays more.`);
      } else {
        await q(`UPDATE carpool_riders SET state = 'left' WHERE id = $1`, [r.id]);
        await say(q, x.c.id, `${card(me).name} left. Shares have been worked out again.`);
      }
      await syncBooking(q, x.c.id);
      return { x, owes: x.ride.locked ? x.money.byId[me.id].amount : 0 };
    });
    await alertAll([{
      to: x.host, title: `${card(me).name} can't make it`, trip: tripText(x), open: x.c.id,
      text: owes ? `${card(me).name} dropped out of your cab. They still owe Rs. ${owes} unless someone takes the seat.` : `${card(me).name} left your cab, so the others' shares went up.`,
    }]);
    return { owes };
  },

  async remove(req, me, b) {
    const out = await transaction(async (q) => {
      const x = await one(q, b.id, { lock: true });
      hostOnly(x, me); alive(x);
      if (x.ride.locked) throw new HttpError(409, 'The cab is already requested. Ask our team on WhatsApp to change who is in it.');
      const r = x.riders.find((p) => String(p.id) === String(b.row) && p.member_id !== me.id);
      if (!r) throw new HttpError(404, 'That person is not in this cab.');
      await q(`UPDATE carpool_riders SET state = 'removed' WHERE id = $1`, [r.id]);
      await say(q, x.c.id, `The host took ${card(r).name} off the list. Shares have been worked out again.`);
      return { x, r };
    });
    await alertAll([{ to: out.r, title: 'You lost your seat', trip: tripText(out.x), open: out.x.c.id, text: 'The host took you off this cab. Please find another one, or post your own.' }]);
    return {};
  },

  async handover(req, me, b) {
    const out = await transaction(async (q) => {
      const x = await one(q, b.id, { lock: true });
      hostOnly(x, me); alive(x);
      const r = x.riders.find((p) => String(p.id) === String(b.row) && p.member_id !== me.id && !p.leaving);
      if (!r) throw new HttpError(404, 'That person is not in this cab.');
      // The timetable is pinned to the host's stop, so pin it to the new host's stop at the same planned time
      const departAt = x.ride.dir === 'in' ? x.times[r.hub] : x.ride.departAt;
      await q('UPDATE carpools SET host_id = $2, depart_at = $3 WHERE id = $1', [x.c.id, r.member_id, new Date(departAt).toISOString()]);
      if (x.c.booking_id) await q('UPDATE bookings SET name = $2, phone = $3, email = $4, updated_at = now() WHERE id = $1', [x.c.booking_id, r.name, r.phone, r.email]);
      await say(q, x.c.id, `${card(r).name} is the host now.`);
      return { x, r };
    });
    await alertAll([{ to: out.r, title: 'You are the host now', trip: tripText(out.x), open: out.x.c.id, text: `${card(me).name} handed this cab to you. ${out.x.state === 'open' ? 'You approve people and request the cab.' : 'Our team will contact you about it.'}` }]);
    return {};
  },

  // Turns the carpool into a normal booking for the team
  async request(req, me, b) {
    const { x, bookingId } = await transaction(async (q) => {
      const x = await one(q, b.id, { lock: true });
      hostOnly(x, me); alive(x);
      if (x.state !== 'open') throw new HttpError(409, 'This cab is already requested.');
      const first = istParts(x.first);
      await stoppedDay(q, first.date);
      const { order } = x.money.quote;
      const label = (x.ride.dir === 'in' ? [...order, CAMPUS] : [CAMPUS, ...order]).map(placeName).join(' → ');
      let bookingId;
      for (let i = 0; i < 5 && !bookingId; i++) {
        const id = newBookingId();
        const rows = await q(
          `INSERT INTO bookings (id, name, phone, email, route_id, route_label, vehicle, travel_date, travel_time, pickup, dropoff,
             distance_km, passengers, carpool, carpool_with, notes, est_fare, fare_basis)
           VALUES ($1,$2,$3,$4,'carpool',$5,$6,$7,$8,$9,$10,$11,$12,true,$13,$14,$15,'carpool') ON CONFLICT (id) DO NOTHING RETURNING id`,
          [id, me.name, me.phone, me.email, label, x.c.vehicle, first.date, first.time, ...ends(x), Math.round(x.money.quote.km), x.taken, x.c.id,
            `${x.c.women_only ? 'WOMEN ONLY. ' : ''}TagAlong ${x.c.id}, ${x.riders.length} student${x.riders.length > 1 ? 's' : ''}. Names, numbers and shares are in the TagAlong box.`, x.money.total]);
        bookingId = rows[0]?.id;
      }
      if (!bookingId) throw new Error('Could not create a unique booking ID');
      await q(`UPDATE carpools SET state = 'locked', booking_id = $2 WHERE id = $1`, [x.c.id, bookingId]);
      // People still waiting for an answer at a new stop can't be added any more
      await q(`UPDATE carpool_riders SET state = 'declined' WHERE carpool_id = $1 AND state = 'asked' AND NOT (hub = ANY($2))`, [x.c.id, order]);
      await say(q, x.c.id, `The cab is requested (${bookingId}). Our team will confirm it and add the driver here.`);
      return { x, bookingId };
    });
    await notifyTeam(`Carpool ${bookingId}: ${x.riders.length} students, ${nice(x.first)}`, [`Booking: ${bookingId}`, `Host: ${me.name}, ${me.phone}`, `Estimated fare: Rs. ${x.money.total}`, 'Open /admin for the pickups and shares.']);
    await alertAll(x.riders.filter((r) => r.member_id !== me.id).map((r) => ({ to: r, title: 'Your cab is requested', trip: tripText(x, x.times[r.hub]), open: x.c.id, text: `The host asked our team for the cab. Your share is about Rs. ${x.money.byId[r.member_id].amount}, and it is still due if you drop out now.` })));
    return { bookingId };
  },

  async cancel(req, me, b) {
    const x = await transaction(async (q) => {
      const x = await one(q, b.id, { lock: true });
      hostOnly(x, me);
      if (x.state === 'cancelled') throw new HttpError(409, 'This carpool is already cancelled.');
      if (x.state === 'completed' || x.first < Date.now()) throw new HttpError(409, 'This trip has already started. Please message our team.');
      await q(`UPDATE carpools SET state = 'cancelled' WHERE id = $1`, [x.c.id]);
      await q(`UPDATE carpool_riders SET state = 'declined' WHERE carpool_id = $1 AND state = 'asked'`, [x.c.id]);
      if (x.c.booking_id) await q(`UPDATE bookings SET status = 'cancelled', cancelled_by = 'student', updated_at = now() WHERE id = $1 AND status IN ('pending','confirmed')`, [x.c.booking_id]);
      await say(q, x.c.id, 'The host cancelled this cab.');
      return x;
    });
    if (x.c.booking_id) await notifyTeam(`Carpool ${x.c.booking_id} cancelled by the host`, [`${nice(x.first)}, ${x.riders.length} students`]);
    await alertAll(x.riders.filter((r) => r.member_id !== me.id).map((r) => ({ to: r, title: 'Your cab was cancelled', trip: tripText(x), open: x.c.id, text: `The host cancelled this cab. You can ask up to ${CARPOOL.maxAsks} backup cabs in one tap.` })));
    return {};
  },

  async addFlight(req, me, b) {
    const dir = b.dir === 'out' ? 'out' : 'in';
    const flightNo = clean(b.flightNo, 12).toUpperCase().replace(/[\s-]/g, '');
    if (!/^(?=.*[A-Z])[A-Z0-9]{2}\d{1,4}$/.test(flightNo)) throw new HttpError(400, 'Please check the flight number, for example 6E 2134 or AI 473.');
    if (!AIRPORTS.includes(b.hub)) throw new HttpError(400, 'Please choose the airport.');
    const date = clean(b.date, 10), time = clean(b.time, 5), at = istMs(date, time);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isTime(time) || !(at > Date.now())) throw new HttpError(400, 'Please enter a date and time that are still ahead.');
    if (date > addDays(todayIST(), SETTINGS.maxDaysAhead)) throw new HttpError(400, `You can add flights up to ${SETTINGS.maxDaysAhead} days ahead.`);
    const f = await transaction(async (q) => {
      await q('SELECT 1 FROM members WHERE id = $1 FOR NO KEY UPDATE', [me.id]);
      if (b.womenOnly === true && !(await needWoman(q, me, b.woman))) throw new HttpError(400, 'Only women can match with women only. Please tick the box that says so.');
      const have = await liveFlights(q, 'AND f.member_id = $1', [me.id]);
      if (have.length >= 4) throw new HttpError(400, 'You can keep 4 flights at a time. Remove one first.');
      if (have.some((o) => o.flight_no === flightNo && Math.abs(new Date(o.at) - at) < NEAR)) throw new HttpError(409, 'You already added this flight.');
      const [row] = await q('INSERT INTO flights (member_id, dir, hub, flight_no, at, women_only) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [me.id, dir, b.hub, flightNo, new Date(at).toISOString(), b.womenOnly === true]);
      return { ...row, woman: me.woman };
    });
    const people = (await liveFlights(query, 'AND f.dir = $1 AND f.hub = $2', [dir, b.hub])).filter((o) => matches(f, o)).slice(0, 10);
    await alertAll(people.map((o) => ({
      to: o, title: 'Someone is flying around your time', trip: `${flightTrip(o)}, ${nice(o.at)}`, open: 'flights',
      text: `${card(me).name} ${dir === 'in' ? 'lands' : 'takes off'} within ${CARPOOL.flightWindow} minutes of you. Share a cab and split the fare.`,
    })));
    return { id: f.id };
  },
  async removeFlight(req, me, b) {
    await query('UPDATE flights SET removed = true WHERE id = $1 AND member_id = $2', [Number(b.id) || 0, me.id]);
    return {};
  },

  async group(req, me, b) {
    const url = clean(b.url, 120);
    if (url && !/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}$/.test(url)) throw new HttpError(400, 'Please paste a WhatsApp group invite link (https://chat.whatsapp.com/…).');
    const x = await one(query, b.id);
    hostOnly(x, me); alive(x);
    await query('UPDATE carpools SET wa_link = $2 WHERE id = $1', [x.c.id, url || null]);
    return {};
  },

  async message(req, me, b) {
    const body = cleanText(b.body, 500);
    if (!body) throw new HttpError(400, 'Please write a message.');
    if (maskPhones(body) !== body) throw new HttpError(400, 'Leave the phone number out. The host can add a WhatsApp group link instead.');
    const x = await one(query, b.id);
    if (!['host', 'in'].includes(mineOf(x, me))) throw new HttpError(403, 'Only people in this cab can use its chat.');
    if (await count(query, `SELECT count(*)::int n FROM carpool_messages WHERE member_id = $1 AND created_at > now() - interval '10 minutes'`, [me.id]) >= 40) throw new HttpError(429, 'That is a lot of messages. Please wait a few minutes.');
    await say(query, x.c.id, body, me.id);
    return { messages: await messages(x.c.id, me) };
  },
};

/** Pickup and drop text for the team and vendor. No names or numbers in it. */
function ends(x) {
  const list = x.money.quote.order.map((h) => `${placeName(h)} (${hub(h).spot}) ${new Date(x.times[h]).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })}`).join(', then ');
  return x.ride.dir === 'in' ? [list, 'BITS Pilani'] : ['BITS Pilani', list];
}

const withdrawOthers = (q, memberId, { dir, departAt, id }) => q(
  `UPDATE carpool_riders r SET state = 'withdrawn' FROM carpools c WHERE c.id = r.carpool_id AND r.member_id = $1 AND r.state = 'asked'
     AND c.dir = $2 AND c.id <> $3 AND abs(extract(epoch FROM (c.depart_at - $4::timestamptz))) < $5`,
  [memberId, dir, id, new Date(departAt).toISOString(), NEAR / 1000]);

/** Keep the team's booking in step with who is in the cab. */
async function syncBooking(q, id) {
  const [x] = await loadRides(q, [id]);
  if (x.c.booking_id) await q('UPDATE bookings SET passengers = $2, updated_at = now() WHERE id = $1', [x.c.booking_id, x.taken]);
}

async function messages(id, me) {
  const rows = await query(
    `SELECT g.*, m.name, m.email FROM (SELECT * FROM carpool_messages WHERE carpool_id = $1 AND NOT hidden ORDER BY id DESC LIMIT 200) g
     LEFT JOIN members m ON m.id = g.member_id ORDER BY g.id`, [id]);
  return rows.map((g) => ({ id: g.id, body: g.body, at: g.created_at.getTime(), auto: !g.member_id, me: g.member_id === me.id, name: g.member_id ? card(g).name : null }));
}

const near = async (dir, from, to) => (await query(
  `SELECT c.id FROM carpools c LEFT JOIN bookings b ON b.id = c.booking_id WHERE c.state <> 'cancelled' AND COALESCE(b.status,'') NOT IN ('cancelled','completed')
     AND c.dir = $1 AND c.depart_at > $2 AND c.depart_at < $3 ORDER BY c.depart_at LIMIT 150`,
  [dir, new Date(from).toISOString(), new Date(to).toISOString()])).map((r) => r.id);

const views = {
  // Everyone can browse. With ?hub= each cab also shows what this person would pay and when it reaches them.
  async board(req, me, p) {
    const dir = p.dir === 'out' ? 'out' : 'in';
    const day = /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') ? istMs(p.date, '00:00') : null;
    const now = Date.now();
    const rides = (await loadRides(query, await near(dir, day ? Math.max(now, day - 4 * HOURS) : now, day ? day + 28 * HOURS : now + (SETTINGS.maxDaysAhead + 1) * 24 * HOURS)))
      .filter((x) => joinable(x) || mineOf(x, me));
    const seats = Math.min(6, Math.max(1, parseInt(p.seats, 10) || 1));
    const list = rides.map((x) => {
      const out = publicRide(x, me);
      if (isPickup(p.hub) && !out.mine) {
        const { others, ...pre } = previewJoin(x, { id: me?.id || 'you', hub: p.hub, seats, bags: 1, limitAt: null });
        out.you = pre;
      }
      return out;
    }).filter((r) => p.women !== '1' || r.womenOnly).filter((r) => !day || istParts(r.you?.at ?? r.departAt).date === p.date);
    list.sort((a, b) => Number(b.you?.ok ?? true) - Number(a.you?.ok ?? true) || (a.you?.at ?? a.first) - (b.you?.at ?? b.first));
    return { rides: list, solo: isPickup(p.hub) ? soloFare(p.hub, dir, cfg, seats) : null };
  },

  async mine(req, me) {
    if (!me) return { rides: [] };
    const ids = (await query(
      `SELECT DISTINCT c.id FROM carpools c JOIN carpool_riders r ON r.carpool_id = c.id
       WHERE r.member_id = $1 AND r.state IN ('asked','in') AND c.depart_at > now() - interval '2 days'`, [me.id])).map((r) => r.id);
    const rides = await loadRides(query, ids);
    return {
      rides: rides.filter((x) => x.state !== 'cancelled' || x.first > Date.now()).map((x) => ({
        ...publicRide(x, me), asks: x.c.host_id === me.id && joinable(x) ? x.asks.length : 0, share: x.money.byId[me.id]?.amount ?? null,
      })),
    };
  },

  // My flights, each with the people and cabs that fit
  async flights(req, me) {
    if (!me) return { flights: [] };
    const all = await liveFlights(query);
    const mine = all.filter((f) => f.member_id === me.id);
    const views = [];
    for (const f of mine) {
      const at = new Date(f.at).getTime();
      views.push(flightView(f, all, await loadRides(query, await near(f.dir, Math.max(Date.now(), at - 14 * HOURS), at + 14 * HOURS)), me));
    }
    return { flights: views };
  },

  // Your cab fell through: the closest cabs the same way that can take you, up to 3
  async backup(req, me, p) {
    if (!me) throw new HttpError(401, 'Please sign in with your BITS account first.');
    const x = await one(query, p.id);
    const r = x.riders.find((q) => q.member_id === me.id);
    if (!r) throw new HttpError(403, "You weren't in this cab.");
    const want = x.times[r.hub];
    const person = { ...toSplit(r), limitAt: null };
    const rides = await loadRides(query, await near(x.ride.dir, Math.max(Date.now(), x.ride.departAt - 8 * HOURS), x.ride.departAt + 8 * HOURS));
    const list = rides.filter((o) => o.c.id !== x.c.id && !mineOf(o, me) && (!o.c.women_only || me.woman) && joinable(o)).map((o) => {
      const { others, ...pre } = previewJoin(o, person);
      return { ...publicRide(o, me), you: pre };
    }).filter((o) => o.you.ok && o.you.share < o.you.solo).sort((a, b) => Math.abs(a.you.at - want) - Math.abs(b.you.at - want));
    return { rides: list.slice(0, CARPOOL.maxAsks), hub: r.hub, seats: r.seats, bags: r.bags, want };
  },

  async ride(req, me, p) {
    const x = await one(query, p.id);
    const ride = fullRide(x, me);
    if (['host', 'in'].includes(ride.mine)) ride.messages = await messages(x.c.id, me);
    else if (isPickup(p.hub)) {
      const { others, ...pre } = previewJoin(x, { id: me?.id || 'you', hub: p.hub, seats: Math.min(6, Math.max(1, parseInt(p.seats, 10) || 1)), bags: 1, limitAt: null });
      ride.you = pre;
    }
    return { ride };
  },
};

const team = {
  // Everything the team needs for one shared cab, phone numbers included
  async details(b) {
    const x = await one(query, b.id);
    return {
      id: x.c.id, womenOnly: x.c.women_only, state: x.state, total: x.money.total, extras: x.c.extras,
      riders: x.riders.map((r) => ({ row: r.id, name: r.name, phone: r.phone, hub: r.hub, spot: r.spot, at: x.times[r.hub], seats: r.seats, bags: r.bags, leaving: r.leaving, paid: r.paid, host: r.member_id === x.c.host_id, ...x.money.byId[r.member_id] })),
    };
  },
  async paid(b) {
    await query('UPDATE carpool_riders SET paid = $2 WHERE id = $1', [Number(b.row) || 0, b.paid === true]);
    return team.details(b);
  },
  // Real waiting or parking at one stop, paid by the people picked up there
  async extra(b) {
    const x = await one(query, b.id);
    const place = clean(b.hub, 30), amount = Math.round(Number(b.amount) || 0);
    if (!x.money.quote.order.includes(place) || amount < 0 || amount > 20000) throw new HttpError(400, 'Please choose a stop and an amount.');
    const extras = { ...x.c.extras };
    if (amount) extras[place] = amount; else delete extras[place];
    await query('UPDATE carpools SET extras = $2 WHERE id = $1', [x.c.id, JSON.stringify(extras)]);
    return team.details(b);
  },
};

// GET  /api/carpools?view=board|mine|ride|backup
// POST /api/carpools {action, …}            → one of the actions above (signed in)
// POST /api/carpools {team: 'details'|…}    → needs the admin password
export default handler(async (req, res) => {
  if (req.method === 'GET') {
    const p = req.query || {};
    const view = Object.hasOwn(views, p.view) ? views[p.view] : views.board;
    return res.status(200).json(await view(req, await currentMember(req), p));
  }
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
  sameSite(req);
  const b = getBody(req);
  if (b.team) {
    checkAdmin(req);
    if (!Object.hasOwn(team, b.team)) throw new HttpError(400, 'Unknown action.');
    return res.status(200).json(await team[b.team](b));
  }
  if (!Object.hasOwn(act, b.action)) throw new HttpError(400, 'Unknown action.');
  const me = await requireMember(req);
  return res.status(200).json({ ok: true, ...(await act[b.action](req, me, b)) });
});
