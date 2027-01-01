// Flight matching: who lands (or takes off) around the same time, and which shared cabs fit.
import { CARPOOL, SETTINGS } from './settings.js';
import { quote, hub } from '../public/split.js';
import { cfg, previewJoin, joinable, mineOf, publicRide } from './carpool.js';
import { card } from './auth.js';

const MIN = 60e3, H = 3600e3;
export const AIRPORTS = ['airport', 'jaipurairport'];
const time = (d) => new Date(d).getTime();

/** The part of the day a cab must be at the airport to suit a flight. */
export function cabWindow(f) {
  const at = time(f.at);
  return f.dir === 'in'
    ? { from: at + CARPOOL.afterLanding * MIN, to: at + (CARPOOL.afterLanding + CARPOOL.flightWait) * MIN }
    : { from: at - (CARPOOL.beforeTakeoff + CARPOOL.flightWait) * MIN, to: at - CARPOOL.beforeTakeoff * MIN };
}

/** Would this cab suit this flight? Returns the join preview when it does. */
export function fits(x, f) {
  if (x.ride.dir !== f.dir || !joinable(x)) return null;
  const w = cabWindow(f);
  const p = previewJoin(x, { id: f.member_id, hub: f.hub, seats: 1, bags: 1, limitAt: null });
  return p.ok && p.at >= w.from && p.at <= w.to ? p : null;
}

/** Same direction, same airport, close in time. "Women only" on either side needs both to be women. */
export const matches = (a, b) => a.member_id !== b.member_id && a.dir === b.dir && a.hub === b.hub
  && Math.abs(time(a.at) - time(b.at)) <= CARPOOL.flightWindow * MIN
  && ((!a.women_only && !b.women_only) || (a.woman && b.woman));

/** A cab time that suits everyone: after the last landing, or early enough for the first take-off. Rounded to 5 minutes. */
export function suggest(f, others) {
  const all = [f, ...others].map((o) => time(o.at));
  const five = 5 * MIN;
  if (f.dir === 'in') return Math.ceil((Math.max(...all) + CARPOOL.afterLanding * MIN) / five) * five;
  const drive = quote([f.hub], 'out', 'sedan', cfg).minutes * MIN;
  return Math.floor((Math.min(...all) - CARPOOL.beforeTakeoff * MIN - drive) / five) * five;
}

const FLIGHT_SQL = `SELECT f.*, m.name, m.email, m.woman FROM flights f JOIN members m ON m.id = f.member_id AND NOT m.banned
  WHERE NOT f.removed AND f.at > now() - interval '2 hours'`;
export const liveFlights = (q, where = '', params = []) => q(`${FLIGHT_SQL} ${where} ORDER BY f.at`, params);

/** One flight of mine with the people and cabs that fit it. Others' flight numbers stay private. */
export function flightView(f, all, rides, me) {
  const people = all.filter((o) => matches(f, o));
  const at = suggest(f, people);
  return {
    id: f.id, dir: f.dir, hub: f.hub, flightNo: f.flight_no, at: time(f.at), womenOnly: f.women_only,
    people: people.map((o) => ({ ...card(o), at: time(o.at), same: o.flight_no === f.flight_no && Math.abs(time(o.at) - time(f.at)) < 3 * H })),
    cabs: rides.filter((x) => !mineOf(x, me)).map((x) => [x, fits(x, f)]).filter(([x, p]) => p && (!x.c.women_only || f.woman) && (!f.women_only || x.c.women_only))
      .map(([x, { others, ...you }]) => ({ ...publicRide(x, me), you })).slice(0, 5),
    mine: rides.filter((x) => ['host', 'in'].includes(mineOf(x, me)) && x.ride.dir === f.dir && Math.abs(x.ride.departAt - time(f.at)) < 12 * H).map((x) => x.c.id)[0] || null,
    suggest: at, canPost: at >= Date.now() + SETTINGS.minNoticeHours * H,
  };
}
export const flightTrip = (f) => `${f.flight_no}, ${f.dir === 'in' ? 'landing at' : 'taking off from'} ${hub(f.hub).name}`;
