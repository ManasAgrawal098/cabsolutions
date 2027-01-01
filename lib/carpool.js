// Loading carpools from the database and deciding who may see what.
import { publicConfig } from './settings.js';
import { shares, schedule, firstPickup, preview, aboard, hub, CAMPUS } from '../public/split.js';
import { card } from './auth.js';

export const cfg = publicConfig();
const ms = (d) => (d == null ? null : new Date(d).getTime());

const RIDER_SQL = `SELECT r.*, m.name, m.email, m.phone FROM carpool_riders r JOIN members m ON m.id = r.member_id
  WHERE r.carpool_id = ANY($1) AND r.state IN ('asked','in') ORDER BY r.joined_at NULLS LAST, r.id`;

/** Load carpools with their people, booking and computed route, times and shares. */
export async function loadRides(q, ids, { lock = false } = {}) {
  if (!ids.length) return [];
  const rows = await q(`SELECT * FROM carpools WHERE id = ANY($1) ORDER BY depart_at, id${lock ? ' FOR NO KEY UPDATE' : ''}`, [ids]);
  const people = await q(RIDER_SQL, [ids]);
  const bookingIds = rows.map((c) => c.booking_id).filter(Boolean);
  const bookings = bookingIds.length ? await q('SELECT * FROM bookings WHERE id = ANY($1)', [bookingIds]) : [];
  return rows.map((c) => build(c, people.filter((p) => p.carpool_id === c.id), bookings.find((b) => b.id === c.booking_id)));
}

const toSplit = (r) => ({ id: r.member_id, hub: r.hub, seats: r.seats, bags: r.bags, limitAt: ms(r.limit_at), leaving: r.leaving });

function build(c, people, booking) {
  const riders = people.filter((p) => p.state === 'in');
  const asks = people.filter((p) => p.state === 'asked');
  const host = riders.find((r) => r.member_id === c.host_id);
  const ride = { dir: c.dir, vehicle: c.vehicle, departAt: ms(c.depart_at), hostHub: host.hub, locked: c.state === 'locked' };
  const money = shares(riders.map(toSplit), ride, cfg, { finalTotal: booking?.final_fare ?? null, extras: c.extras });
  ride.stops = money.quote.order;
  const times = schedule(money.quote, ride.departAt, ride.hostHub, cfg);
  const first = firstPickup(money.quote, times);
  const lockBy = first - cfg.minNoticeHours * 3600e3;
  const end = Math.max(...Object.values(times));
  const now = Date.now();
  let state;
  if (c.state === 'cancelled' || booking?.status === 'cancelled') state = 'cancelled';
  else if (booking) state = { pending: 'requested', confirmed: 'confirmed', completed: 'completed' }[booking.status];
  else state = lockBy > now ? 'open' : 'missed';
  if (end < now && ['requested', 'confirmed'].includes(state)) state = 'completed';
  const max = cfg.vehicles[c.vehicle].maxPassengers;
  const taken = riders.reduce((t, r) => t + (r.leaving ? 0 : r.seats), 0);
  return { c, ride, riders, asks, host, booking, money, times, first, lockBy, end, state, max, taken, free: max - taken };
}

/** Can people still ask for a seat? After the cab is requested, only at stops it already makes. */
export const joinable = (x) => x.free > 0 && x.first > Date.now() && ['open', 'requested', 'confirmed'].includes(x.state);

/** Someone who left after the cab was requested, whose seat this person can take over. */
export const leaverFor = (x, who) => (x.ride.locked ? x.riders.find((r) => r.leaving && r.hub === who.hub && r.seats === who.seats) : null);

export function previewJoin(x, who) {
  const leaver = leaverFor(x, who);
  const p = preview(x.ride, x.riders.filter((r) => r !== leaver).map(toSplit), who, cfg);
  for (const [id, o] of Object.entries(p.others)) o.before = x.money.byId[id].amount;
  if (!joinable(x) && p.ok) { p.ok = false; p.problems.push('This cab is no longer taking people.'); }
  return p;
}

export function mineOf(x, me) {
  if (!me) return null;
  if (x.c.host_id === me.id) return 'host';
  const r = [...x.riders, ...x.asks].find((p) => p.member_id === me.id);
  return r ? (r.state === 'in' ? 'in' : 'asked') : null;
}

/** What anyone may see. Names only for people who have given us their own name and number. */
export function publicRide(x, me) {
  const { c, money } = x;
  return {
    id: c.id, dir: c.dir, vehicle: c.vehicle, state: x.state, womenOnly: c.women_only, note: me ? c.note : null,
    departAt: x.ride.departAt, first: x.first, lockBy: x.lockBy, arrive: x.end,
    stops: [...(c.dir === 'out' ? [CAMPUS] : []), ...money.quote.order, ...(c.dir === 'in' ? [CAMPUS] : [])].map((h) => ({ hub: h, at: x.times[h] })),
    seats: { max: x.max, taken: x.taken, free: x.free }, total: money.total, km: Math.round(money.quote.km),
    host: me ? card(x.host) : null, mine: mineOf(x, me), joinable: joinable(x),
  };
}

/** "Delhi Airport → BITS Pilani, Tue, 5 Jan, 2:00 pm", for alerts */
export const tripText = (x, at = x.first) => `${[...(x.c.dir === 'out' ? [CAMPUS] : []), ...x.money.quote.order, ...(x.c.dir === 'in' ? [CAMPUS] : [])].map((h) => hub(h).name).join(' → ')}, ${new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`;

/** The full page. People in the cab see each other; the host also sees requests. */
export function fullRide(x, me) {
  const out = publicRide(x, me);
  const role = out.mine;
  const inside = role === 'host' || role === 'in';
  const { quote } = x.money;
  out.legs = quote.legs.map((l, i) => ({
    from: l.from, to: l.to, km: l.km, minutes: l.minutes,
    on: x.riders.map((r, k) => (aboard(r, i, quote) ? k : -1)).filter((k) => k >= 0),
  }));
  out.parts = quote.parts;
  out.extras = x.c.extras || {};
  out.finalFare = x.booking?.final_fare != null;
  out.riders = x.riders.map((r) => ({
    ...(inside ? { ...card(r), spot: r.spot, me: r.member_id === me.id, row: role === 'host' ? r.id : undefined, bags: r.bags, paid: r.paid } : { name: null }),
    hub: r.hub, seats: r.seats, host: r.member_id === x.c.host_id, leaving: r.leaving,
    amount: inside ? x.money.byId[r.member_id].amount : undefined,
  }));
  if (inside) {
    out.waLink = x.c.wa_link;
    if (['confirmed', 'completed'].includes(x.state) && x.booking) {
      out.driver = { name: x.booking.driver_name, phone: x.booking.driver_phone, car: x.booking.vehicle_number };
    }
    if (x.booking?.admin_note) out.teamNote = x.booking.admin_note;
  }
  if (role === 'host') {
    out.bookingId = x.c.booking_id;
    out.asks = x.asks.map((r) => ({
      row: r.id, ...card(r), hub: r.hub, spot: r.spot, seats: r.seats, bags: r.bags, note: r.note, askedAt: ms(r.asked_at),
      preview: hostPreview(x, previewJoin(x, toSplit(r))),
    }));
  }
  if (role === 'asked') {
    const r = x.asks.find((a) => a.member_id === me.id);
    out.myAsk = { hub: r.hub, seats: r.seats, preview: previewJoin(x, toSplit(r)) };
    delete out.myAsk.preview.others;
  }
  return out;
}

// The host sees effects per name, not member ids
function hostPreview(x, p) {
  const others = x.riders.filter((r) => p.others[r.member_id]).map((r) => ({ name: card(r).name, ...p.others[r.member_id] }));
  return { ...p, others };
}
export { toSplit };
