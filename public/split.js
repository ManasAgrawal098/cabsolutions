// Carpool maths: which order to pick people up in, what the cab costs, and who pays what.
// Used by the server (the prices that count) and by the page (live previews), so both always agree.
import { HUBS, METRES100, MINUTES } from './hubs.js';

export const CAMPUS = 'campus';
const INDEX = Object.fromEntries(HUBS.map((h, i) => [h.id, i]));
export const hub = (id) => HUBS[INDEX[id]] || null;
export const isPickup = (id) => id !== CAMPUS && id in INDEX;
const km = (a, b) => METRES100[INDEX[a]][INDEX[b]] / 10;
const sum = (list, f = (x) => x) => list.reduce((t, x) => t + f(x), 0);

/** Every order the stops could be visited in. A cab holds 6, so this is 720 at most. */
function* orders(list) {
  if (list.length < 2) { yield list; return; }
  for (let i = 0; i < list.length; i++) {
    for (const rest of orders([...list.slice(0, i), ...list.slice(i + 1)])) yield [list[i], ...rest];
  }
}

/** Full path including campus. dir 'in' = to Pilani, 'out' = from Pilani. */
const pathOf = (order, dir) => (dir === 'in' ? [...order, CAMPUS] : [CAMPUS, ...order]);

/** Shortest road order for a set of meeting points. */
export function bestOrder(hubs, dir) {
  const list = [...new Set(hubs)].sort((a, b) => INDEX[a] - INDEX[b]);
  let best = null, bestKm = Infinity;
  for (const o of orders(list)) {
    const p = pathOf(o, dir);
    let d = 0;
    for (let i = 1; i < p.length; i++) d += km(p[i - 1], p[i]);
    if (d < bestKm - 1e-9) { best = o; bestKm = d; }
  }
  return best;
}

function fixedFare(id, dir, vehicle, cfg) {
  const f = cfg.carpool.fixed[id];
  if (!f) return null;
  const routeId = f[dir] || (cfg.carpool.sameFareBothWays ? f.in || f.out : null);
  const fare = cfg.routes.find((r) => r.id === routeId)?.[vehicle];
  return fare == null ? null : { fare, trunk: f.trunk };
}

/**
 * Route and price of a whole cab.
 * A fixed fare covers the direct road, tolls and parking between that place and Pilani.
 * Anything beyond it (earlier stops, detours) is charged per km plus tolls.
 */
export function quote(hubs, dir, vehicle, cfg) {
  const order = bestOrder(hubs, dir);
  const path = pathOf(order, dir);
  const rate = cfg.perKmRates[vehicle] * (cfg.chargeReturnKm ? 2 : 1);
  const legs = path.slice(1).map((to, i) => ({
    from: path[i], to, km: km(path[i], to),
    minutes: Math.round(MINUTES[INDEX[path[i]]][INDEX[to]] * cfg.carpool.trafficFactor),
    road: 0, toll: 0,
  }));

  // The fixed fare that reaches furthest from Pilani along this route
  const outward = dir === 'in' ? order : [...order].reverse();
  let anchor = null;
  outward.forEach((id, i) => {
    if (anchor) return;
    const f = fixedFare(id, dir, vehicle, cfg);
    if (f && (f.trunk || i === 0)) anchor = { id, fare: f.fare };
  });
  const at = anchor ? order.indexOf(anchor.id) : -1;
  const inside = (i) => anchor && (dir === 'in' ? i >= at : i <= at);

  const insideKm = sum(legs.filter((_, i) => inside(i)), (l) => l.km);
  const directKm = anchor ? (dir === 'in' ? km(anchor.id, CAMPUS) : km(CAMPUS, anchor.id)) : 0;
  const detourKm = anchor ? Math.max(0, insideKm - directKm) : 0;
  const parking = {};
  legs.forEach((l, i) => {
    if (inside(i)) l.road = ((anchor.fare + detourKm * rate) * l.km) / insideKm;
    else { l.road = l.km * rate; l.toll = l.km * cfg.carpool.tollPerKm; }
  });
  order.forEach((id, i) => {
    const covered = anchor && (dir === 'in' ? i >= at : i <= at);
    if (!covered && cfg.carpool.parking[id]) parking[id] = cfg.carpool.parking[id];
  });

  const outsideKm = sum(legs.filter((_, i) => !inside(i)), (l) => l.km);
  // Trips with no fixed fare start from the same base fare as an ordinary booking
  const base = anchor ? 0 : cfg.baseFare || 0;
  if (base) for (const l of legs) l.road += (base * l.km) / outsideKm;
  const exact = sum(legs, (l) => l.road + l.toll) + sum(Object.values(parking));
  const step = cfg.roundFareTo || 1;
  const total = Math.max(step, Math.round(exact / step) * step);
  const scale = total / exact;
  for (const l of legs) { l.road *= scale; l.toll *= scale; l.cost = l.road + l.toll; }
  for (const id of Object.keys(parking)) parking[id] *= scale;
  return {
    order, legs, parking, total, dir, vehicle,
    km: sum(legs, (l) => l.km), minutes: sum(legs, (l) => l.minutes),
    parts: {
      base, fixed: anchor ? { hub: anchor.id, fare: anchor.fare } : null,
      extraKm: outsideKm + detourKm, extraFare: (outsideKm + detourKm) * rate, rate,
      toll: outsideKm * cfg.carpool.tollPerKm, parking: sum(Object.values(parking)) / scale,
    },
  };
}

/** Is this rider in the cab on leg i? */
export function aboard(rider, i, q) {
  const at = q.order.indexOf(rider.hub);
  return q.dir === 'in' ? at <= i : at >= i;
}

/** Whole rupees that add up to the total exactly. Spare rupees go to the later joiners. */
function wholeRupees(values, total) {
  const out = values.map((v) => Math.floor(v + 1e-6));
  let left = Math.round(total) - sum(out);
  const by = values.map((v, i) => [v - out[i], i]).sort((a, b) => (Math.abs(b[0] - a[0]) > 1e-6 ? b[0] - a[0] : b[1] - a[1]));
  for (let i = 0; left > 0; i++, left--) out[by[i % by.length][1]]++;
  return out;
}

/**
 * Who pays what: the whole cab divided equally per seat, wherever people get in.
 * riders: [{ id, hub, seats }] in the order they joined.
 * finalTotal: the team's real fare. extras: { stop: amount }, real waiting costs paid by the people at that stop.
 */
export function shares(riders, { dir, vehicle }, cfg, { finalTotal = null, extras = {} } = {}) {
  if (!riders.length) return { total: 0, quote: null, byId: {} };
  const q = quote(riders.map((r) => r.hub), dir, vehicle, cfg);
  const seats = sum(riders, (r) => r.seats);
  let total = finalTotal ?? q.total;
  const pay = wholeRupees(riders.map((r) => (total * r.seats) / seats), total);
  for (const [id, amount] of Object.entries(extras)) {
    const here = riders.map((r) => (r.hub === id ? r.seats : 0));
    const who = sum(here) ? here : riders.map((r) => r.seats);
    wholeRupees(who.map((w) => (amount * w) / sum(who)), amount).forEach((add, i) => { pay[i] += add; });
    total += Number(amount);
  }
  return { total, quote: q, byId: Object.fromEntries(riders.map((r, i) => [r.id, { amount: pay[i] }])) };
}

/** What a cab of your own from this place would cost. */
export const soloFare = (id, dir, cfg, seats = 1) =>
  quote([id], dir, seats > cfg.vehicles.sedan.maxPassengers ? 'ertiga' : 'sedan', cfg).total;

/**
 * When the cab reaches each stop, in ms. The host's own time never moves: earlier pickups
 * happen before it, later ones after it. For trips from Pilani everyone leaves at that time.
 */
export function schedule(q, departAt, hostHub, cfg) {
  const stop = cfg.carpool.stopMinutes * 60e3;
  const times = {};
  if (q.dir === 'in') {
    const h = q.order.indexOf(hostHub);
    let t = departAt;
    times[hostHub] = t;
    for (let i = h - 1; i >= 0; i--) { t -= q.legs[i].minutes * 60e3 + stop; times[q.order[i]] = t; }
    t = departAt;
    for (let i = h; i < q.legs.length; i++) { t += stop + q.legs[i].minutes * 60e3; times[q.legs[i].to] = t; }
  } else {
    let t = departAt;
    times[CAMPUS] = t;
    q.legs.forEach((l, i) => { t += (i ? stop : 0) + l.minutes * 60e3; times[l.to] = t; });
  }
  return times;
}
export const firstPickup = (q, times) => times[q.dir === 'in' ? q.order[0] : CAMPUS];

/**
 * What changes if one more person joins.
 * ride: { dir, vehicle, departAt, hostHub, locked }, riders: join order with limitAt,
 * who: { id, hub, seats, bags, limitAt }. Returns problems (can't join) and warnings (can, but know this).
 */
export function preview(ride, riders, who, cfg, now = Date.now()) {
  const before = shares(riders, ride, cfg);
  const after = shares([...riders, who], ride, cfg);
  const times = schedule(after.quote, ride.departAt, ride.hostHub, cfg);
  const was = schedule(before.quote, ride.departAt, ride.hostHub, cfg);
  const problems = [], warnings = [];
  const max = cfg.vehicles[ride.vehicle].maxPassengers;
  const taken = sum(riders, (r) => (r.leaving ? 0 : r.seats));
  if (taken + who.seats > max) problems.push(max - taken > 0 ? `Only ${max - taken} seat${max - taken === 1 ? '' : 's'} left.` : 'This cab is full.');
  const newStop = !(ride.stops || before.quote.order).includes(who.hub);
  if (ride.locked && newStop) problems.push('The cab is already requested, so its stops can no longer change.');

  const mine = after.byId[who.id];
  const solo = soloFare(who.hub, ride.dir, cfg, who.seats);
  if (mine.amount >= solo) warnings.push(`A Sedan of your own is ₹${solo}, so this cab costs you more.`);

  // Everyone's time limits: "not before" on the way in, "no later than" on the way out
  const late = (r) => r.limitAt && (ride.dir === 'in' ? times[r.hub] < r.limitAt : times[r.hub] > r.limitAt);
  if (late(who)) problems.push(ride.dir === 'in' ? 'The cab reaches you before you are ready.' : 'The cab reaches your stop later than you need.');
  if (riders.some(late)) problems.push(ride.dir === 'in' ? 'This stop makes the cab too early for someone already in it.' : 'This stop makes someone already in the cab late.');
  const notice = cfg.minNoticeHours * 3600e3;
  if (newStop && firstPickup(after.quote, times) < now + notice) problems.push(`The first pickup would be less than ${cfg.minNoticeHours} hours away.`);

  const bags = sum(riders, (r) => (r.leaving ? 0 : r.bags || 0)) + (who.bags || 0);
  if (bags > cfg.carpool.bigBags[ride.vehicle]) warnings.push(`${bags} big bags may not fit in ${ride.vehicle === 'ertiga' ? 'an Ertiga' : 'a Sedan'}.`);
  const end = (q, t) => (ride.dir === 'in' ? t[CAMPUS] - firstPickup(q, t) : Math.max(...Object.values(t)) - t[CAMPUS]);
  const others = Object.fromEntries(riders.map((r) => [r.id, {
    before: before.byId[r.id].amount, after: after.byId[r.id].amount,
    minutes: Math.round((ride.dir === 'in'
      ? (times[CAMPUS] - times[r.hub]) - (was[CAMPUS] - was[r.hub])
      : (times[r.hub] - times[CAMPUS]) - (was[r.hub] - was[CAMPUS])) / 60e3),
  }]));
  const slower = Math.max(0, ...Object.values(others).map((o) => o.minutes));
  if (slower > cfg.carpool.maxDetourMinutes) problems.push(`Too far off this cab's route: it would add about ${slower >= 90 ? `${Math.round(slower / 60)} hours` : `${slower} minutes`} for the others.`);
  return {
    ok: !problems.length, problems, warnings, share: mine.amount, solo,
    at: times[who.hub], arrive: ride.dir === 'in' ? times[CAMPUS] : times[who.hub],
    others, order: after.quote.order, total: after.total, km: after.quote.km,
    hours: end(after.quote, times) / 3600e3,
  };
}
