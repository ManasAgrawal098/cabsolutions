// Runs the real server against a real (throwaway) Postgres database.
//   DATABASE_URL=postgres://cabs:cabs@localhost:5432/cabs npm test
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!/localhost|127\.0\.0\.1/.test(url || '')) { console.log('Skipped: set DATABASE_URL to a local test database.'); process.exit(0); }
Object.assign(process.env, { ADMIN_PASSWORD: 'pw',
  SMTP_HOST: 'localhost', SMTP_PORT: '2526', SMTP_USER: 'cabs@example.com', SMTP_PASS: 'x' });
const PORT = 3999, base = `http://localhost:${PORT}`;
const db = new pg.Client({ connectionString: url });
let server;
// A pretend mail server that keeps what it is sent
const inbox = [];
const post = net.createServer((c) => {
  let data = false, buf = '', to = '';
  c.on('error', () => {});
  c.write('220 test\r\n');
  c.on('data', (d) => {
    buf += d;
    for (;;) {
      const end = buf.indexOf(data ? '\r\n.\r\n' : '\r\n');
      if (end < 0) return;
      const line = buf.slice(0, end); buf = buf.slice(end + (data ? 5 : 2));
      if (data) { inbox.push({ to, text: line.replace(/=\r\n/g, '') }); data = false; c.write('250 ok\r\n'); } else if (/^EHLO/i.test(line)) c.write('250-test\r\n250 AUTH PLAIN\r\n');
      else if (/^AUTH/i.test(line)) c.write('235 ok\r\n');
      else if (/^RCPT/i.test(line)) { to = /<(.*?)>/.exec(line)[1]; c.write('250 ok\r\n'); } else if (/^DATA/i.test(line)) { data = true; c.write('354 go\r\n'); } else if (/^QUIT/i.test(line)) c.end('221 bye\r\n');
      else c.write('250 ok\r\n');
    }
  });
});
const mailTo = (i) => inbox.filter((m) => m.to === `f2025000${i}@pilani.bits-pilani.ac.in`);
before(async () => {
  await db.connect();
  await new Promise((r) => post.listen(2526, r));
  await db.query('DROP TABLE IF EXISTS alerts, flights, reports, votes, replies, posts, carpool_messages, carpool_riders, carpools, members, bookings, blocked_dates CASCADE');
  // Start from the members table as it was with Google sign-in, so every test also covers the upgrade
  await db.query(`CREATE TABLE members (id TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, phone TEXT, woman BOOLEAN NOT NULL DEFAULT false,
    alert_email BOOLEAN NOT NULL DEFAULT true, alert_whatsapp BOOLEAN NOT NULL DEFAULT true, banned BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    INSERT INTO members (id, email, name) VALUES ('old-1', 'old@example.com', 'Old Student')`);
  server = spawn('node', ['dev-server.js'], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => server.stdout.once('data', r));
});
after(async () => { server.kill(); post.close(); await db.end(); });

class Person {
  constructor(i) { this.i = i; }
  async call(path, method = 'GET', body, headers = {}) {
    const res = await fetch(base + path, { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', Origin: base, ...(this.cookie ? { Cookie: this.cookie } : {}), ...headers } });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    return { status: res.status, ...(await res.json()) };
  }
  get(q) { return this.call(`/api/carpools?${new URLSearchParams(q)}`); }
  do(action, b = {}) { return this.call('/api/carpools', 'POST', { action, ...b }); }
  forum(action, b = {}) { return this.call('/api/forum', 'POST', { action, ...b }); }
  team(path, b) { return this.call(path, 'POST', b, { 'x-admin-password': 'pw' }); }
}
const day = (n) => new Date(Date.now() + 5.5 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const people = [];
const NAMES = ['Sohum Chakraborty', 'Manas Agrawal', 'Priyanshi', 'Aarav Mehta', 'Isha Rao', 'Kabir Singh'];
const details = (i) => ({ name: NAMES[i], phone: `98765432${10 + i}`, email: `f2025000${i}@pilani.bits-pilani.ac.in` });
const idOf = async (i) => (await db.query('SELECT id FROM members WHERE phone = $1', [details(i).phone])).rows[0].id;
const ok = (r) => { assert.equal(r.status, 200, r.error); return r; };
const fails = (r, status, re) => { assert.equal(r.status, status, JSON.stringify(r).slice(0, 200)); if (re) assert.match(r.error, re); };
const guest = new Person(9);
const newRide = async (p, b = {}) => ok(await p.do('create', { dir: 'in', hub: 'airport', date: day(5), time: '14:00', vehicle: 'sedan', seats: 1, bags: 1, ...b })).id;
const rowOf = async (host, id, name) => ok(await host.get({ view: 'ride', id })).ride.asks.find((a) => a.name.startsWith(name)).row;

test('a name and number is all it takes, and only this browser is remembered', async () => {
  for (let i = 0; i < 6; i++) { const p = new Person(i); ok(await p.call('/api/session', 'POST', details(i))); people.push(p); }
  const me = (await people[0].call('/api/session')).member;
  assert.equal(me.name, 'Sohum C.'); assert.equal(me.phone, '9876543210');
  assert.equal((await guest.call('/api/session')).member, null);
  const forged = new Person(0); forged.cookie = people[0].cookie.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
  assert.equal((await forged.call('/api/session')).member, null);
  fails(await guest.do('create'), 401, /name and WhatsApp number/);
  fails(await people[0].call('/api/carpools', 'POST', { action: 'create' }, { Origin: 'https://evil.example' }), 403);
  // The key itself is never stored
  const key = people[0].cookie.split('=')[1];
  assert.equal((await db.query('SELECT 1 FROM members m WHERE m::text LIKE $1', [`%${key}%`])).rows.length, 0);
  // Bad details are refused, and links can't be used as a name
  const x = new Person(8);
  for (const bad of [{ name: '' }, { name: 'A' }, { name: 'evil.com' }, { name: 'Call 98765' }, { phone: '12' }, { email: 'nope' }, { email: 'a@b.co,c@d.co' }]) fails(await x.call('/api/session', 'POST', { name: 'S.K. Sharma', phone: '9811111118', ...bad }), 400);
  // Typing somebody's number on another phone never opens their cabs
  ok(await x.call('/api/session', 'POST', { name: 'Someone Else', phone: '9876543210' }));
  const other = await x.call('/api/session');
  assert.equal(other.member.fullName, 'Someone Else'); assert.equal((await people[0].call('/api/session')).member.fullName, 'Sohum Chakraborty');
  fails(await x.call('/api/session', 'POST', { name: 'Again', phone: '9811111118' }), 409);
  // Change details, then be forgotten
  const now = ok(await x.call('/api/session', 'PATCH', { name: 'S.K. Sharma', phone: '9811111118' })).member;
  assert.equal(now.name, 'S.K. S.'); assert.equal(now.email, null);
  ok(await x.call('/api/session', 'DELETE', {})); assert.equal((await x.call('/api/session')).member, null);
  // One number can't be added on endless devices
  let last; for (let i = 0; i < 7; i++) last = await new Person(8).call('/api/session', 'POST', { name: 'Many Devices', phone: '9811111117' });
  fails(last, 429);
});

test('a database from the Google sign-in days is upgraded', async () => {
  const cols = (await db.query(`SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'members' AND column_name IN ('email','key_hash')`)).rows;
  assert.deepEqual(cols.map((c) => c.is_nullable), ['YES', 'YES']);
  assert.equal((await db.query(`SELECT name FROM members WHERE id = 'old-1'`)).rows[0].name, 'Old Student');
});

test('the worked example, from posting to a confirmed cab', async () => {
  const [sohum, manas, priyanshi, aarav] = people;
  const id = await newRide(sohum);
  // A visitor sees the trip but no names, numbers or chat
  const seen = ok(await guest.get({ view: 'ride', id })).ride;
  assert.equal(seen.host, null); assert.equal(seen.riders[0].name, null); assert.equal(seen.messages, undefined); assert.equal(seen.waLink, undefined);
  const board = ok(await manas.get({ view: 'board', dir: 'in', hub: 'noida', date: day(5) }));
  assert.equal(board.rides[0].you.ok, true); assert.equal(board.solo, 2710);

  ok(await manas.do('ask', { ids: [id], hub: 'noida', seats: 1, bags: 1 }));
  fails(await priyanshi.do('accept', { id, row: await rowOf(sohum, id, 'Manas') }), 403);
  ok(await sohum.do('accept', { id, row: await rowOf(sohum, id, 'Manas') }));
  ok(await priyanshi.do('ask', { ids: [id], hub: 'gurugram', seats: 1, bags: 1 }));
  ok(await sohum.do('accept', { id, row: await rowOf(sohum, id, 'Priyanshi') }));

  const ride = ok(await manas.get({ view: 'ride', id })).ride;
  const pay = Object.fromEntries(ride.riders.map((r) => [r.name.split(' ')[0], r.amount]));
  assert.deepEqual(pay, { Sohum: 1156, Manas: 1157, Priyanshi: 1157 });
  assert.equal(ride.total, 3470);
  assert.deepEqual(ride.stops.map((s) => s.hub), ['noida', 'airport', 'gurugram', 'campus']);
  assert.ok(!JSON.stringify(ride).match(/98765432|bits-pilani/), 'no numbers or emails reach other students');
  assert.equal(ride.asks, undefined);

  // Private chat and group link
  fails(await aarav.do('message', { id, body: 'hi' }), 403);
  ok(await manas.do('message', { id, body: 'At gate 4' }));
  fails(await sohum.do('group', { id, url: 'https://evil.example/x' }), 400);
  ok(await sohum.do('group', { id, url: 'https://chat.whatsapp.com/ABCDEFGHIJKLMNO' }));
  assert.equal(ok(await aarav.get({ view: 'ride', id })).ride.waLink, undefined);

  // The host heard about both requests by email, and Manas heard the answer
  assert.ok(mailTo(0).some((m) => /Subject: Manas A\. wants a seat in your cab/.test(m.text) && m.text.includes(`tagalong?cab=3D${id}`)), 'host email');
  assert.ok(mailTo(0).some((m) => /Priyanshi wants a seat/.test(m.text)));
  assert.ok(mailTo(1).some((m) => /You're in the cab/.test(m.text)));
  assert.ok(!mailTo(0).some((m) => /9876543211|f20250001/.test(m.text)), 'no numbers or emails of others in alerts');
  assert.equal((await sohum.call('/api/session')).unseen, 2);
  const list0 = ok(await sohum.call('/api/alerts')).alerts;
  assert.equal(list0[0].open, id); assert.equal((await sohum.call('/api/session')).unseen, 0);

  // Request the cab: becomes a normal booking for the team
  fails(await manas.do('request', { id }), 403);
  const { bookingId } = ok(await sohum.do('request', { id }));
  fails(await sohum.do('request', { id }), 409);
  const list = await guest.call('/api/admin', 'GET', undefined, { 'x-admin-password': 'pw' });
  const b = list.bookings.find((x) => x.id === bookingId);
  assert.equal(b.passengers, 3); assert.equal(b.est_fare, 3470); assert.equal(b.route_label, 'Noida → Delhi Airport → Gurugram → BITS Pilani');
  assert.match(b.pickup, /^Noida \(Botanical Garden metro\) 12:\d\d pm, then Delhi Airport \(Terminal 3 arrivals\) 2:00 pm, then Gurugram/i);
  // The host can still look it up on the normal booking page
  assert.equal((await guest.call(`/api/status?id=${bookingId}&phone=9876543210`)).booking.est_fare, 3470);

  // New stops are refused, existing stops are fine
  fails(await aarav.do('ask', { ids: [id], hub: 'rewari' }), 409, /stops can no longer change/);
  // Priyanshi drops out late: she still owes, and nobody else pays more
  assert.equal(ok(await priyanshi.do('leave', { id })).owes, 1157);
  assert.ok(mailTo(0).some((m) => /Priyanshi can't make it/.test(m.text)));
  let after = ok(await manas.get({ view: 'ride', id })).ride;
  assert.equal(after.riders.find((r) => r.name.startsWith('Manas')).amount, 1157);
  // Aarav takes her seat, and her share goes with it
  ok(await aarav.do('ask', { ids: [id], hub: 'gurugram' }));
  ok(await sohum.do('accept', { id, row: await rowOf(sohum, id, 'Aarav') }));
  after = ok(await manas.get({ view: 'ride', id })).ride;
  assert.deepEqual(after.riders.map((r) => [r.name.split(' ')[0], r.amount]), [['Sohum', 1156], ['Manas', 1157], ['Aarav', 1157]]);

  // The team sets the real fare and a late-flight charge; shares follow and still add up
  const patch = await guest.call('/api/admin', 'PATCH', { id: bookingId, status: 'confirmed', final_fare: 3400, driver_name: 'Ramesh', vehicle_number: 'rj18ta4821' }, { 'x-admin-password': 'pw' });
  assert.equal(patch.status, 200);
  for (const i of [0, 1, 3]) assert.ok(mailTo(i).some((m) => /Your cab is confirmed/.test(m.text) && /Ramesh, RJ18TA4821/.test(m.text)), `confirmation to ${i}`);
  fails(await guest.call('/api/carpools', 'POST', { team: 'details', id }), 401);
  const t = ok(await guest.team('/api/carpools', { team: 'extra', id, hub: 'airport', amount: 350 }));
  assert.equal(t.total, 3750); assert.equal(t.riders.reduce((s, r) => s + r.amount, 0), 3750); assert.equal(t.riders.find((r) => r.hub === 'airport').phone, '9876543210');
  const final = ok(await manas.get({ view: 'ride', id })).ride;
  assert.equal(final.state, 'confirmed'); assert.equal(final.driver.name, 'Ramesh');
  assert.equal(ok(await guest.get({ view: 'ride', id })).ride.driver, undefined);
  ok(await sohum.do('cancel', { id }));
  assert.equal((await guest.call(`/api/status?id=${bookingId}&phone=9876543210`)).booking.status, 'cancelled');
});

test('ask 3 cabs in one tap; two hosts accept at the same moment and only one gets the student', async () => {
  const [a, b, c, d, e] = people;
  const ids = [await newRide(a, { date: day(7) }), await newRide(b, { date: day(7), time: '15:00' }), await newRide(c, { date: day(7), time: '16:00' })];
  const r = ok(await d.do('ask', { ids, hub: 'gurugram' }));
  assert.equal(r.results.filter((x) => x.ok).length, 3);
  const four = await newRide(e, { date: day(7), time: '17:00' });
  fails(await d.do('ask', { ids: [four], hub: 'gurugram' }), 409, /already have 3 requests/);
  const rows = await Promise.all([rowOf(a, ids[0], 'Aarav'), rowOf(b, ids[1], 'Aarav'), rowOf(c, ids[2], 'Aarav')]);
  const res = await Promise.all([a.do('accept', { id: ids[0], row: rows[0] }), b.do('accept', { id: ids[1], row: rows[1] }), c.do('accept', { id: ids[2], row: rows[2] })]);
  assert.deepEqual(res.map((x) => x.status).sort(), [200, 409, 409]);
  const live = await db.query(`SELECT state, count(*)::int n FROM carpool_riders WHERE member_id = $2 AND carpool_id = ANY($1) GROUP BY 1 ORDER BY 1`, [ids, await idOf(3)]);
  assert.deepEqual(live.rows, [{ state: 'in', n: 1 }, { state: 'withdrawn', n: 2 }]);
  // That cab is cancelled → the other cabs come up as backups
  const won = res.findIndex((x) => x.status === 200);
  ok(await [a, b, c][won].do('cancel', { id: ids[won] }));
  const back = ok(await d.get({ view: 'backup', id: ids[won] }));
  assert.equal(back.rides.length, 3); assert.ok(back.rides.every((x) => x.you.ok && x.id !== ids[won]));
  ok(await d.do('ask', { ids: back.rides.map((x) => x.id), hub: back.hub }));
  for (const [p, id] of [[a, ids[0]], [b, ids[1]], [c, ids[2]], [e, four]]) await p.do('cancel', { id });
});

test('the last seat goes to one person even if two are accepted at once', async () => {
  const [a, b, c, d] = people;
  const id = await newRide(a, { date: day(9), seats: 3 });
  ok(await b.do('ask', { ids: [id], hub: 'airport' })); ok(await c.do('ask', { ids: [id], hub: 'airport' }));
  const rows = [await rowOf(a, id, 'Manas'), await rowOf(a, id, 'Priyanshi')];
  const res = await Promise.all(rows.map((row) => a.do('accept', { id, row })));
  assert.deepEqual(res.map((x) => x.status).sort(), [200, 409]);
  fails(await d.do('ask', { ids: [id], hub: 'airport' }), 409);
  // Hand over, then the old host can leave
  const inId = ok(await a.get({ view: 'ride', id })).ride.riders.find((r) => !r.host).row;
  fails(await a.do('leave', { id }), 400);
  ok(await a.do('handover', { id, row: inId }));
  ok(await a.do('leave', { id }));
  assert.equal(ok(await guest.get({ view: 'ride', id })).ride.seats.taken, 1);
});

test('rules at the door', async () => {
  const [a, b, c] = people;
  fails(await a.do('create', { dir: 'in', hub: 'airport', date: day(0), time: '00:01', vehicle: 'sedan' }), 400, /12 hours/);
  fails(await a.do('create', { dir: 'in', hub: 'mars', date: day(3), time: '10:00', vehicle: 'sedan' }), 400, /meeting point/);
  fails(await a.do('create', { dir: 'in', hub: 'airport', date: day(12), time: '14:00', vehicle: 'sedan', womenOnly: true }), 400, /Only women can post/);
  await db.query(`UPDATE carpool_riders SET state = 'withdrawn' WHERE member_id = $1 AND state = 'asked'`, [await idOf(4)]);
  const wid = await newRide(people[4], { date: day(12), womenOnly: true, woman: true });
  fails(await b.do('ask', { ids: [wid], hub: 'airport' }), 409, /women only/);
  assert.equal(ok(await b.get({ view: 'board', dir: 'in', women: 1 })).rides.every((x) => x.womenOnly), true);
  ok(await c.do('ask', { ids: [wid], hub: 'airport', woman: true }));
  assert.equal((await c.call('/api/session')).member.woman, true);
  assert.equal((await c.call('/api/session', 'PATCH', { woman: false })).member.woman, false);
  fails(await people[4].do('create', { dir: 'in', hub: 'airport', date: day(12), time: '15:00', vehicle: 'sedan' }), 409, /already have a seat/);
  // "Not ready before" uses the clock time nearest the pickup
  const night = await newRide(b, { date: day(15), time: '23:30' });
  fails(await c.do('ask', { ids: [night], hub: 'airport', limit: '00:30' }), 409, /before you are ready/);
  ok(await c.do('ask', { ids: [night], hub: 'airport', limit: '23:15' }));
  // Closed days apply to carpools too
  ok(await guest.team('/api/blocked', { date: day(20), reason: 'Fully booked.' }));
  fails(await c.do('create', { dir: 'out', hub: 'airport', date: day(20), time: '10:00', vehicle: 'sedan' }), 400, /closed/);
});

test('flight matching', async () => {
  const [a, b, c, d, e, f] = people;
  const add = (p, flightNo, time, more = {}) => p.do('addFlight', { dir: 'in', hub: 'airport', date: day(30), time, flightNo, ...more });
  fails(await add(a, 'hello', '13:00'), 400, /flight number/);
  fails(await add(a, 'AI473', '13:00', { date: day(-1) }), 400, /still ahead/);
  fails(await guest.do('addFlight'), 401);
  ok(await add(a, 'ai 473', '13:20')); ok(await add(b, 'AI-473', '13:20')); ok(await add(d, '6E 2134', '14:40')); ok(await add(f, '6E 99', '15:30'));
  fails(await add(a, 'AI473', '13:20'), 409, /already/);
  ok(await add(e, 'UK 1', '13:00', { womenOnly: true, woman: true }));
  let [mine] = ok(await a.get({ view: 'flights' })).flights;
  // Same flight and +80 min match; +130 min doesn't; the women-only flight stays hidden from Sohum
  assert.deepEqual(mine.people.map((p) => [p.name, p.same]), [['Manas A.', true], ['Aarav M.', false]]);
  assert.ok(!JSON.stringify(mine.people).includes('6E'), 'flight numbers of others stay private');
  assert.equal(new Date(mine.suggest + 5.5 * 3600e3).toISOString().slice(11, 16), '15:25');
  assert.ok(mailTo(0).some((m) => /Someone is flying around your time/.test(m.text)));
  // Posting a cab at a time that fits tells the people whose flight it suits
  const before = mailTo(1).length, was = mailTo(5).length;
  const id = await newRide(d, { date: day(30), time: '15:25' });
  assert.ok(mailTo(1).slice(before).some((m) => /A cab that fits your flight/.test(m.text)));
  assert.equal(mailTo(5).length, was, 'Kabir lands after the cab leaves, so no alert');
  [mine] = ok(await b.get({ view: 'flights' })).flights;
  assert.equal(mine.cabs[0].id, id); assert.equal(mine.cabs[0].you.share, 1500);
  ok(await b.do('removeFlight', { id: mine.id })); assert.equal(ok(await b.get({ view: 'flights' })).flights.length, 0);
  ok(await b.do('removeFlight', { id: 1 })); assert.equal(ok(await a.get({ view: 'flights' })).flights.length, 1, "can't remove someone else's");
  // Women-only flights match each other
  ok(await add(c, 'UK 1', '13:00', { womenOnly: true, woman: true }));
  assert.deepEqual(ok(await e.get({ view: 'flights' })).flights[0].people.map((p) => p.name), ['Priyanshi']);
});

test('WhatsApp alerts use the approved template; a failure never undoes the action', async () => {
  const real = globalThis.fetch;
  Object.assign(process.env, { WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: '42' });
  const { sendWhatsApp, channels } = await import('../lib/alerts.js');
  let sent;
  globalThis.fetch = async (u, o) => { sent = { u, o, b: JSON.parse(o.body) }; return new Response('{}'); };
  await sendWhatsApp('9876543210', { name: 'Sohum', trip: 'A\nB', text: 'x    y', open: 'CP1' });
  assert.match(sent.u, /^https:\/\/graph\.facebook\.com\/v\d+\.0\/42\/messages$/); assert.equal(sent.b.to, '919876543210');
  assert.deepEqual(sent.b.template.components[0].parameters.map((p) => p.text), ['Sohum', 'A B', 'x y']);
  assert.equal(sent.b.template.components[1].parameters[0].text, 'CP1');
  globalThis.fetch = async () => new Response('{"error":{"message":"Template not approved"}}', { status: 400 });
  await assert.rejects(sendWhatsApp('9876543210', { name: 'a', trip: 'b', text: 'c', open: 'd' }), /Template not approved/);
  globalThis.fetch = real;
  assert.equal(channels().whatsapp, true);
  // Mail server down: the request still goes through and the alert is kept on the site
  await new Promise((r) => post.close(r));
  const [a, b] = people;
  const id = await newRide(a, { date: day(40) });
  ok(await b.do('ask', { ids: [id], hub: 'gurugram' }));
  assert.equal(ok(await a.call('/api/alerts')).alerts[0].title, 'Manas A. wants a seat in your cab');
  const t = ok(await guest.team('/api/alerts', { team: 'status' }));
  assert.equal(t.on.email, true); assert.ok(t.week.email > 5 && t.week.failed >= 1);
  fails(await guest.call('/api/alerts', 'POST', { team: 'status' }), 401);
});

test('forum', async () => {
  const [a, b, c, d, e] = people;
  fails(await guest.forum('post', { topic: 'tips', title: 'hello there', body: 'x' }), 401);
  const { post } = ok(await a.forum('post', { topic: 'lost', title: 'Left a blue bottle in the cab', body: 'Call me on +91 98765 43210\n<script>alert(1)</script>' }));
  assert.match(post.body, /\[number hidden\]/);
  // Anyone can read, without numbers or emails
  const open = ok(await guest.call('/api/forum')).posts; assert.equal(open[0].by.name, 'Sohum C.'); assert.equal(open[0].mine, false);
  assert.ok(!/98765432|bits-pilani/.test(JSON.stringify(ok(await guest.call(`/api/forum?id=${post.id}`)))));
  fails(await guest.forum('vote', { id: post.id }), 401);
  const t = ok(await b.forum('reply', { id: post.id, body: 'I have it!' }));
  assert.equal(t.replies.length, 1);
  assert.equal(ok(await b.forum('vote', { id: post.id })).votes, 1);
  assert.equal(ok(await b.forum('vote', { id: post.id })).votes, 0);
  fails(await b.forum('solved', { id: post.id }), 403);
  ok(await a.forum('solved', { id: post.id }));
  fails(await b.forum('remove', { kind: 'post', id: post.id }), 403);
  assert.equal(ok(await c.call('/api/forum?q=blue')).posts.length, 1);
  assert.equal(ok(await c.call('/api/forum?q=%25')).posts.length, 0);
  assert.equal(ok(await c.call('/api/forum?topic=tips')).posts.length, 0);
  // One person can't hide a post by reporting it many times; three people can
  for (let i = 0; i < 4; i++) ok(await b.forum('report', { kind: 'post', id: post.id, reason: 'spam' }));
  assert.equal(ok(await c.call('/api/forum')).posts.length, 1);
  ok(await c.forum('report', { kind: 'post', id: post.id })); ok(await d.forum('report', { kind: 'post', id: post.id }));
  assert.equal(ok(await e.call('/api/forum')).posts.length, 0);
  fails(await guest.call('/api/forum', 'POST', { team: 'reports' }), 401);
  assert.equal(ok(await guest.team('/api/forum', { team: 'reports' })).reports[0].count, 3);
  assert.equal(ok(await guest.team('/api/forum', { team: 'decide', kind: 'post', id: post.id, what: 'keep' })).reports.length, 0);
  assert.equal(ok(await e.call('/api/forum')).posts.length, 1);
  // Blocking stops the person, and their number on a new device
  ok(await b.forum('report', { kind: 'post', id: post.id }));
  ok(await guest.team('/api/forum', { team: 'decide', kind: 'post', id: post.id, what: 'block' }));
  fails(await a.forum('post', { topic: 'tips', title: 'hello again', body: 'x' }), 401);
  fails(await new Person(0).call('/api/session', 'POST', details(0)), 403, /blocked/);
});

test('ordinary bookings still work', async () => {
  const r = await guest.call('/api/bookings', 'POST', { routeId: 'pilani-delhi-airport', vehicle: 'sedan', travelDate: day(4), travelTime: '08:00', passengers: 2, name: 'Test Student', phone: '9811111111' });
  assert.equal(r.status, 201); assert.equal(r.booking.est_fare, 3000);
  const back = await guest.call('/api/bookings', 'POST', { routeId: 'jaipur-pilani', vehicle: 'ertiga', travelDate: day(4), travelTime: '08:00', passengers: 2, name: 'Test Student', phone: '9811111113' });
  assert.equal(back.booking.est_fare, 3700); assert.equal(back.booking.route_label, 'Jaipur → Pilani'); assert.equal(back.booking.fare_basis, 'fixed');
  const o = await guest.call('/api/bookings', 'POST', { routeId: 'other', vehicle: 'ertiga', pickup: 'BITS Pilani', dropoff: 'Hisar', distanceKm: 100, travelDate: day(4), travelTime: '08:00', passengers: 2, name: 'Test Student', phone: '9811111112' });
  assert.equal(o.booking.est_fare, 1300);
  const cfg = await guest.call('/api/config');
  assert.equal(cfg.minNoticeHours, 12); assert.equal(cfg.routes[0].label, 'Pilani → Delhi Airport (IGI)'); assert.ok(cfg.minDate && cfg.maxDate);
});
