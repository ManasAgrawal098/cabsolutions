import test from 'node:test';
import assert from 'node:assert/strict';
import { HUBS } from '../public/hubs.js';
import { bestOrder, quote, shares, preview, schedule, CAMPUS } from '../public/split.js';
import { publicConfig } from '../lib/settings.js';

const cfg = publicConfig();
const R = (id, hub, seats = 1, more = {}) => ({ id, hub, seats, bags: 1, ...more });
const trio = [R('sohum', 'airport'), R('manas', 'noida'), R('priyanshi', 'gurugram')];
const IN = { dir: 'in', vehicle: 'sedan' };
const total = (s) => Object.values(s.byId).reduce((t, x) => t + x.amount, 0);

test('the worked example picks up Noida, then the airport, then Gurugram', () => {
  assert.deepEqual(bestOrder(['airport', 'noida', 'gurugram'], 'in'), ['noida', 'airport', 'gurugram']);
  assert.deepEqual(bestOrder(['airport', 'noida', 'gurugram'], 'out'), ['gurugram', 'airport', 'noida']);
});
test('the worked example: one equal split that adds up exactly', () => {
  const s = shares(trio, IN, cfg);
  assert.equal(s.total, 3470);
  assert.deepEqual(Object.values(s.byId).map((x) => x.amount).sort(), [1156, 1157, 1157]);
  assert.equal(total(s), s.total);
});
test('a single rider on a fixed route pays the listed fare', () => {
  for (const [h, dir, v, fare] of [['airport', 'in', 'sedan', 3000], ['airport', 'out', 'ertiga', 3500], ['gurugram', 'out', 'sedan', 2800], ['jaipur', 'out', 'ertiga', 3700], ['loharu', 'out', 'sedan', 800]]) {
    assert.equal(quote([h], dir, v, cfg).total, fare);
  }
});
test('a place with no fixed fare costs the same per km as an ordinary booking', () => {
  const q = quote(['noida'], 'in', 'sedan', cfg);
  assert.equal(q.parts.base, 0); assert.equal(q.parts.fixed, null);
  assert.equal(q.total, Math.round((q.km * 12 + q.km * 1.5) / 10) * 10);
  assert.ok(Math.abs(q.legs.reduce((t, l) => t + l.cost, 0) - q.total) < 0.01);
});
test('5,000 random cabs: shares are whole rupees, equal per seat, and add up exactly', () => {
  const ids = HUBS.map((h) => h.id).filter((x) => x !== CAMPUS);
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let k = 0; k < 5000; k++) {
    const riders = Array.from({ length: 1 + rnd(4) }, (_, i) => R(`r${i}`, ids[rnd(ids.length)], 1 + (rnd(5) === 0)));
    const ride = { dir: rnd(2) ? 'in' : 'out', vehicle: rnd(2) ? 'sedan' : 'ertiga' };
    const b = shares(riders, ride, cfg), seats = riders.reduce((t, r) => t + r.seats, 0);
    assert.equal(total(b), b.total);
    for (const r of riders) assert.ok(Number.isInteger(b.byId[r.id].amount) && Math.abs(b.byId[r.id].amount - (b.total * r.seats) / seats) < 2);
    const f = shares(riders, ride, cfg, { finalTotal: 3333, extras: { [riders[0].hub]: 101 } });
    assert.equal(total(f), 3434); assert.equal(f.total, 3434);
  }
});
test('extra waiting at a stop is paid by the people picked up there', () => {
  const plain = shares(trio, IN, cfg), s = shares(trio, IN, cfg, { extras: { airport: 350 } });
  assert.equal(s.byId.sohum.amount - plain.byId.sohum.amount, 350);
  assert.equal(s.byId.manas.amount, plain.byId.manas.amount);
});
test('the host keeps their time; earlier stops come before it', () => {
  const q = quote(['airport', 'noida', 'gurugram'], 'in', 'sedan', cfg);
  const at = Date.parse('2027-01-05T14:00:00+05:30');
  const t = schedule(q, at, 'airport', cfg);
  assert.equal(t.airport, at);
  assert.ok(t.noida < at && t.gurugram > at && t.campus > t.gurugram);
});
test('preview refuses what should be refused', () => {
  const at = Date.now() + 48 * 3600e3;
  const ride = { ...IN, departAt: at, hostHub: 'airport', locked: false };
  const me = trio.slice(0, 1);
  assert.ok(preview(ride, me, R('x', 'gurugram'), cfg).ok);
  assert.match(preview(ride, me, R('x', 'gurugram', 4), cfg).problems[0], /Only 3 seats/);
  assert.match(preview(ride, me, R('x', 'gurugram', 1, { limitAt: at + 5 * 3600e3 }), cfg).problems[0], /before you are ready/);
  assert.match(preview({ ...ride, locked: true }, me, R('x', 'gurugram'), cfg).problems[0], /already requested/);
  assert.ok(preview({ ...ride, locked: true }, me, R('x', 'airport'), cfg).ok);
  assert.match(preview({ ...ride, departAt: Date.now() + 12.5 * 3600e3 }, me, R('x', 'noida'), cfg).problems.join(), /12 hours/);
  assert.match(preview({ ...ride, hostHub: 'jaipur' }, [R('sohum', 'jaipur')], R('x', 'gurugram'), cfg).problems.join(), /Too far off/);
  // Cheaper alone is a warning, not a refusal
  assert.match(preview(ride, me, R('x', 'chirawa'), cfg).warnings.join(), /of your own is ₹800/);
  // From Pilani: b must reach the airport within 15 minutes of the direct time, so an extra stop is refused
  const out = { dir: 'out', vehicle: 'sedan', departAt: at, hostHub: 'airport' };
  const direct = schedule(quote(['airport'], 'out', 'sedan', cfg), at, 'airport', cfg).airport;
  const b = R('b', 'airport', 1, { limitAt: direct + 15 * 60e3 });
  assert.match(preview(out, [me[0], b], R('x', 'rewari'), cfg).problems.join(), /makes someone already in the cab late/);
  assert.ok(preview(out, [me[0], b], R('x', 'airport'), cfg).ok);
});
