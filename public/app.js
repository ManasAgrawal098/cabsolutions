// TagAlong (shared cabs), flight matching, alerts and forum. One script, one address per view:
//   #rides  #new  #flights  #ride-CPXXXXXX  #alerts  #forum  #topic-12
// $, esc, rupees, niceDate, niceTime, api, getConfig, waLink, store and the page pieces
// (icon, note, choice, stepper, dayAndSun, shareFall) come from common.js. Looks live in golden-hour.css.
import { HUBS } from './hubs.js';
import { hub, quote, CAMPUS } from './split.js';

const view = $('#view'), hero = $('#hero'), band = $('#band'), scene = $('#scene'), box = $('#box');
const PICKUPS = HUBS.filter((h) => h.id !== CAMPUS);
const place = (id) => (id === CAMPUS ? 'Pilani' : hub(id)?.name || '');
const TOPICS = { rides: 'Looking for a ride', lost: 'Lost and found', tips: 'Travel tips', feedback: 'Feedback for us', general: 'Everything else' };
const AIRPORTS = ['airport', 'jaipurairport'];
const WOMEN = '<span class="gh-tag gh-tag--women">Women only</span>';
const STATE = { open: ['Open', 'open'], requested: ['Waiting for our team', 'wait'], confirmed: ['Cab confirmed', 'ok'], completed: ['Done', ''], cancelled: ['Cancelled', 'off'], missed: ['Not requested in time', 'off'] };
const tag = (text, kind = '') => `<span class="gh-tag ${kind ? `gh-tag--${kind}` : ''}">${text}</span>`;
const stateTag = (s) => tag(...STATE[s]);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

let cfg, session = { member: null };
const find = { dir: 'in', hub: '', date: '', seats: 1, women: false, ...(store.get('sc_find') || {}) };
let picked = new Set();
let shown = 0; // goes up with every navigation, so slow answers for an old view are dropped

/* ── Small helpers ── */
const clock = (ms) => niceTime(nowIST(ms).time);
const day = (ms) => niceDate(nowIST(ms).date);
const isoDay = (ms) => nowIST(ms).date;
const ago = (ms) => {
  const m = Math.round((Date.now() - ms) / 60e3);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : day(ms);
};
const send = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });
const ride = (action, body) => send('/api/carpools', { action, ...body });
const forum = (action, body) => send('/api/forum', { action, ...body });
const first = (name) => String(name || '').split(' ')[0];
const by = (c) => (c ? `${esc(c.name)}${c.team ? ` ${tag('Team', 'host')}` : ''}${c.batch ? `, ${esc(c.batch)}` : ''}` : '');
const face = (name, kind = '') => `<span class="gh-face ${kind ? `gh-face--${kind}` : ''}" aria-hidden="true">${esc(String(name || '?')[0].toUpperCase())}</span>`;
const go = (name) => { if (location.hash === `#${name}`) route(); else location.hash = name; };
const btn = (label, act, data = {}, cls = '') => `<button type="button" class="gh-btn ${cls}" data-act="${act}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${label}</button>`;
const text = (label, act, data = {}) => btn(label, act, data).replace('class="gh-btn "', 'class="gh-text"');
const input = (id, label, attrs = '', { opt = false, hint = '' } = {}) => `<div class="gh-field"><label for="${id}">${label}${opt ? ' <span class="opt">(optional)</span>' : ''}</label><input class="gh-input" id="${id}" ${attrs}>${hint ? `<div class="gh-hint">${hint}</div>` : ''}</div>`;
const select = (id, label, name, options) => `<div class="gh-field"><label for="${id}">${label}</label><select class="gh-input" id="${id}" name="${name}">${options}</select></div>`;
const phoneField = (id) => input(id, 'WhatsApp number', 'name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="10-digit mobile" required', { hint: 'For our team and your alerts. Other students never see it.' });
const womanTick = (id, lead = '') => `<label class="gh-check gh-check--women" id="${id}" hidden><input type="checkbox" name="woman"><span>${lead}I am a woman</span></label>`;
const hubOptions = (sel, blank) => (blank ? `<option value="">${blank}</option>` : '')
  + [...new Set(PICKUPS.map((h) => h.area))].map((a) => `<optgroup label="${a}">${PICKUPS.filter((h) => h.area === a).map((h) => `<option value="${h.id}" ${h.id === sel ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</optgroup>`).join('');
const DIRS = [['in', 'To Pilani'], ['out', 'From Pilani']];
/** "Noida and Delhi Airport to Pilani" */
const routeName = (r) => { const names = r.stops.map((s) => esc(place(s.hub))); return r.stops[0].hub === CAMPUS ? `Pilani to ${list(names.slice(1))}` : `${list(names.slice(0, -1))} to Pilani`; };
const paint = (id) => ['sun', 'coral', 'teal', 'blue'][[...id].reduce((t, c) => t + c.charCodeAt(0), 0) % 4];

/** The sky behind a page heading. Its time, car and people always match what the page is about. */
function sky({ size = 'side', time = 17.6, car = 'sedan', people = 0, plane = false, color = '' } = {}) {
  const fresh = band.classList.contains('plain');
  band.className = `gh-band gh-band--${size}`;
  const want = { time, car, people };
  for (const [k, v] of Object.entries(want)) if (scene.getAttribute(k) !== String(v)) scene.setAttribute(k, v);
  if ((scene.getAttribute('color') || '') !== color) { if (color) scene.setAttribute('color', color); else scene.removeAttribute('color'); }
  scene.toggleAttribute('plane', plane);
  if (fresh) scene.boost?.(1.6);
}
function plain() { band.className = 'gh-band plain'; hero.innerHTML = ''; }
const cabSky = (r, more = {}) => sky({ time: hours(nowIST(r.you?.at ?? r.first ?? r.departAt).time), car: r.vehicle, people: r.seats.taken, color: paint(r.id), ...more });

let toastTimer;
function toast(words) {
  $('.toast')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<div class="toast" role="status">${esc(words)}</div>`);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('.toast')?.remove(), 5000);
}
function openBox(html) { box.innerHTML = html; if (!box.open) box.showModal(); box.scrollTop = 0; }
const closeBox = () => { if (box.open) box.close(); };
/** Ask before anything that can't be undone. Resolves true only on the main button. */
function sure(title, words, yes, kind = 'stop') {
  openBox(`<h1 id="box-title">${title}</h1><p>${words}</p><div class="gh-row"><button class="gh-btn gh-btn--quiet fill" value="no" type="button">Go back</button><button class="gh-btn ${kind ? `gh-btn--${kind}` : ''} fill" value="yes" type="button">${yes}</button></div>`);
  return new Promise((done) => {
    const finish = (v) => { box.removeEventListener('close', no); closeBox(); done(v); };
    const no = () => finish(false);
    box.addEventListener('close', no);
    box.querySelectorAll('button').forEach((b) => { b.onclick = () => finish(b.value === 'yes'); });
  });
}
/** Run something from a button: no double taps, errors shown where they happen. */
async function run(button, work) {
  const at = button?.closest('form, .gh-stack, .gh-card') || (box.open ? box : view);
  at.querySelector(':scope > .gh-note--bad[role=alert]')?.remove();
  if (button) button.disabled = true;
  try { await work(); } catch (e) {
    if (at.isConnected && at !== view) at.insertAdjacentHTML('beforeend', note('bad', esc(e.message), '', 'role="alert"'));
    else toast(e.message);
  } finally { if (button?.isConnected) button.disabled = false; }
}
const broken = (e, more = '') => `<div class="gh-stack">${note('bad', "This didn't load", esc(e.message), 'role="alert"')}${more}</div>`;
const signedOut = (title, words) => `<section class="gh-card gh-card--ask"><h1>${title}</h1><p>${words}</p>${btn('Sign in with BITS', 'signin')}<p class="gh-hint">Only BITS Pilani accounts work.</p></section>`;

/* ── Sign in ── */
function drawWho() {
  const el = $('#who'), m = session.member;
  el.hidden = false;
  el.className = `gh-me ${m ? '' : 'in'}`;
  el.textContent = m ? m.name[0].toUpperCase() : 'Sign in';
  el.title = m ? m.name : '';
  if (m) el.setAttribute('aria-label', `Your account, ${m.name}`); else el.removeAttribute('aria-label');
  showCount(m ? session.unseen : 0);
}
let afterSignIn = null;
function signIn(why = 'Sign in with your BITS account') {
  const m = session.member;
  const sw = (key, title, words, on) => `<div><div class="fill"><b>${title}</b><div class="gh-small gh-muted">${words}</div></div><button type="button" class="gh-switch" role="switch" aria-checked="${Boolean(on)}" aria-label="${title}" data-pref="${key}"></button></div>`;
  openBox(`<h1 id="box-title">${why}</h1>
    ${session.people ? `<p>${session.demo ? 'This is a preview, so pick a sample student. Switch between them to see each side.' : 'Test sign-in on this computer. Pick a student.'}</p>
      <div class="gh-row">${session.people.map((p) => btn(esc(p.name), 'person', { id: p.id }, `gh-btn--s ${m?.id === p.id ? 'gh-btn--sun' : 'gh-btn--quiet'}`)).join('')}</div>`
    : session.clientId && session.ready ? (m ? '' : '<p>Only BITS Pilani accounts work, so everyone here is a student. We never see your Google password. <a href="/privacy">What we keep and who sees it</a></p><div id="g"></div>')
      : note('wait', "Sign-in isn't on yet", 'Check back soon, or message us on WhatsApp.')}
    ${m ? `<p>Signed in as <b>${esc(m.fullName)}</b>.</p>
      <div class="gh-list">${sw('alertWhatsapp', 'Alerts on WhatsApp', m.phone ? `To ${esc(m.phone)}` : 'Add your number when you post or ask for a seat', m.alertWhatsapp)}${sw('alertEmail', 'Alerts by email', `To ${esc(m.email)}`, m.alertEmail)}</div>
      ${m.woman ? '<label class="gh-check gh-check--women"><input type="checkbox" data-pref="woman" checked><span>I am a woman<br><span class="gh-small gh-muted">Lets you use women-only cabs</span></span></label>' : ''}` : ''}
    <div class="gh-row">${btn('Close', 'close', {}, 'gh-btn--quiet')}${m ? text('Sign out', 'out') : ''}</div>`);
  if ($('#g')) {
    const start = () => {
      google.accounts.id.initialize({ client_id: session.clientId, callback: ({ credential }) => signedIn({ credential }) });
      google.accounts.id.renderButton($('#g'), { size: 'large', text: 'continue_with', width: 280 });
    };
    if (window.google?.accounts) start();
    else {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = start;
      s.onerror = () => { $('#g').textContent = "Google sign-in didn't load. Check your connection and try again."; };
      document.head.append(s);
    }
  }
}
async function signedIn(body) {
  await run(null, async () => {
    const r = await send('/api/session', body);
    session = await api('/api/session');
    drawWho();
    closeBox();
    const next = afterSignIn; afterSignIn = null;
    if (next) next(); else route();
  });
}
/** Do this now if signed in, otherwise right after signing in. */
function need(fn, why) {
  if (session.member) return fn();
  afterSignIn = fn;
  signIn(why);
}
$('#who').onclick = () => { afterSignIn = null; signIn(session.member ? 'Your account' : undefined); };

/* ── The route as a road ── */
/** people: [{ name, hub, host, me }]. Your stop is marked in sun. */
function road({ stops, legs, people, dir }) {
  return `<ol class="gh-road">${stops.map((s, i) => {
    const h = hub(s.hub), here = people.filter((p) => p.hub === s.hub), last = i === stops.length - 1;
    return `<li class="${here.some((p) => p.me) ? 'me' : last ? 'end' : ''}"><div class="gh-row"><h3 class="fill">${esc(s.hub === CAMPUS ? 'BITS Pilani' : h.name)}</h3><b>${s.at ? clock(s.at) : ''}</b></div>
      <p class="gh-small gh-muted">${esc(h.spot)}${legs[i] ? `. ${Math.round(legs[i].km)} km to the next stop` : ''}</p>
      ${here.length ? `<div class="gh-row" style="margin-top:6px">${here.map((p) => tag(esc(p.me ? 'You' : p.name), p.host ? 'host' : 'open')).join('')}<span class="gh-small gh-muted">${dir === 'in' ? 'in here' : 'out here'}</span></div>` : ''}</li>`;
  }).join('')}</ol>`;
}
/** Who is in and what each pays. */
const payList = (people) => `<div class="gh-list pays">${people.map((p) => `<div class="pay">${face(p.name, p.host ? 'host' : '')}<div class="fill"><b>${esc(p.name)}${p.me ? ', you' : ''}</b> ${p.host ? tag('Host', 'host') : ''}<div class="gh-small gh-muted">${esc(place(p.hub))}${p.seats > 1 ? `, ${p.seats} seats` : ''}${p.tag ? `, ${esc(p.tag)}` : ''}</div></div><span class="end" style="font-size:20px">${rupees(p.amount)}</span></div>`).join('')}</div>`;
/** Where the total comes from. */
function sumUp(parts, total, { extras = {}, final } = {}) {
  const rows = [];
  if (parts.fixed) rows.push([`Our fixed fare for ${esc(place(parts.fixed.hub))}<div class="gh-small gh-muted">Covers the direct road, its tolls and parking</div>`, parts.fixed.fare]);
  if (parts.base) rows.push(['Base fare', parts.base]);
  if (parts.extraKm >= 0.1) rows.push([`${parts.extraKm.toFixed(1)} km ${parts.fixed ? 'more ' : ''}at ₹${parts.rate} a km`, parts.extraFare]);
  if (parts.toll >= 1) rows.push(['Tolls, roughly', parts.toll]);
  if (parts.parking >= 1) rows.push(['Parking', parts.parking]);
  if (final) { rows.length = 0; rows.push(['Final cab fare from our team', total - Object.values(extras).reduce((t, v) => t + Number(v), 0)]); }
  for (const [h, v] of Object.entries(extras)) rows.push([`Extra waiting at ${esc(place(h))}<div class="gh-small gh-muted">Paid by the people picked up there</div>`, Number(v)]);
  return `<dl class="gh-list tight">${rows.map(([a, v]) => `<div><dt>${a}</dt><dd>${rupees(Math.round(v))}</dd></div>`).join('')}<div class="total"><dt>Whole cab${final ? '' : ', to the nearest ₹10'}</dt><dd>${rupees(total)}</dd></div></dl>`;
}

/* ── #rides: find a cab ── */
let board = { rides: [], solo: null };
async function ridesView(token) {
  picked = new Set();
  if (find.date && find.date < cfg.minDate) find.date = '';
  sky({ time: 14.8 });
  hero.innerHTML = `<form class="gh-card gh-card--ask" id="finder"><h1>Who's already going?</h1>
      ${choice('dir', DIRS, find.dir, { label: 'Direction', id: 'f-dir' })}
      ${select('f-hub', '<span id="hub-label"></span>', 'hub', hubOptions(find.hub, 'Choose a place'))}
      ${input('f-date', 'Date', `type="date" name="date" value="${esc(find.date)}" min="${cfg.minDate}" max="${cfg.maxDate}"`, { opt: true })}
      ${stepper('seats', 'Seats', find.seats, 1, 6, 'f-seats')}
      <label class="gh-check gh-check--women"><input type="checkbox" name="women" id="f-women" ${find.women ? 'checked' : ''}><span>Only show women-only cabs</span></label></form>`;
  view.innerHTML = `<div class="gh-cols"><div class="gh-stack l wide"><div id="mine" hidden></div><div id="list" class="gh-stack l">${loading}</div></div>
      <aside class="gh-stack l">
        <section class="gh-card gh-stack"><h2>Going anyway?</h2><p>Be the host. Post your cab, let people fill the other seats, and say yes to each one yourself.</p>${btn('Post a cab', 'new', {}, 'gh-btn--sun')}</section>
        <section class="gh-card gh-card--sky gh-stack"><h2>Flying?</h2><p>Add your flight and see who lands or takes off around the same time.</p><a class="gh-btn gh-btn--white" href="#flights">${icon('plane')}Match my flight</a></section>
        <section class="gh-card gh-stack l"><h2>How it works</h2><ol class="gh-road">
          <li><h3>Ask up to ${cfg.carpool.maxAsks} hosts</h3><p class="gh-muted">The first to say yes gets you. Your other requests close.</p></li>
          <li><h3>The host requests the cab</h3><p class="gh-muted">At least ${cfg.minNoticeHours} hours before. Our team confirms it and adds the driver.</p></li>
          <li class="end"><h3>Everyone pays the same</h3><p class="gh-muted">One equal share for each seat, wherever you get in.</p></li></ol></section>
      </aside></div>
    <div class="gh-bar" id="askbar" role="region" aria-label="Picked cabs" hidden><div class="fill"><b id="ask-n"></b><div class="gh-small" id="ask-who"></div></div>${text('Clear', 'unpick')}<button type="button" class="gh-btn gh-btn--s" data-act="ask" id="ask-go"></button></div>`;
  const label = () => { $('#hub-label').textContent = find.dir === 'in' ? 'Getting in at' : 'Getting out at'; };
  label();
  $('#finder').onsubmit = (e) => e.preventDefault();
  $('#finder').onchange = () => {
    const f = $('#finder').elements;
    Object.assign(find, { dir: f.dir.value, hub: f.hub.value, date: f.date.value, seats: Number(f.seats.value), women: f.women.checked });
    store.set('sc_find', find); label(); picked.clear(); drawAsk(); load(true);
  };
  async function load(roll) {
    const mineReq = session.member ? api('/api/carpools?view=mine') : { rides: [] };
    try {
      const [got, mine] = await Promise.all([api(`/api/carpools?${new URLSearchParams({ view: 'board', ...find, women: find.women ? 1 : '' })}`), mineReq]);
      if (token !== shown) return;
      $('#mine').hidden = !mine.rides.length;
      $('#mine').innerHTML = mine.rides.length ? `<div class="gh-stack"><h2>Your cabs</h2>${mine.rides.map(mineCard).join('')}</div>` : '';
      board = got;
      drawBoard();
      const top = board.rides.find((r) => !r.mine && (!r.you || r.you.ok));
      if (top && !picked.size) cabSky(top); else if (!top) sky({ time: 14.8 });
      if (roll) scene.boost?.(0.9);
    } catch (e) { if (token === shown) $('#list').innerHTML = broken(e, `<div>${btn('Try again', 'reload', {}, 'gh-btn--s')}</div>`); }
  }
  await load();
  timer = setInterval(() => { if (!document.hidden && !picked.size && !box.open && !hero.contains(document.activeElement)) load(); }, 45000);
}
let timer;
function mineCard(r) {
  const todo = r.asks ? tag(`${plural(r.asks, 'request')} to answer`, 'host') : r.mine === 'asked' ? tag('Waiting for the host', 'wait')
    : r.state === 'cancelled' && r.mine === 'in' ? `<a href="#ride-${r.id}">Find a backup cab</a>` : r.mine === 'host' && r.state === 'open' ? `<span class="gh-small gh-muted">Request it by ${clock(r.lockBy)}, ${day(r.lockBy)}</span>` : '';
  return `<article class="gh-card gh-row"><div class="gh-stack s fill" style="flex-basis:240px"><h3><a href="#ride-${r.id}">${routeName(r)}</a></h3><span>${day(r.first)}, ${clock(r.first)}</span><div class="gh-row">${stateTag(r.state)}${todo}</div></div>${r.share != null && r.state !== 'cancelled' ? `<span class="gh-price">${rupees(r.share)}</span>` : ''}</article>`;
}
const cabTime = (r) => r.you?.at ?? r.departAt;
function rideCard(r) {
  const y = r.you, ok = !y || y.ok, on = picked.has(r.id), v = cfg.vehicles[r.vehicle].label;
  return `<article class="gh-card gh-ride ${ok ? '' : 'no'} ${on ? 'on' : ''}" data-cab="${r.id}"><div class="gh-stack s">
      <div class="gh-row"><time datetime="${new Date(cabTime(r)).toISOString()}">${clock(cabTime(r))}</time><span class="gh-muted" style="font-weight:600">${y ? (find.dir === 'in' ? `at ${esc(place(find.hub))}` : 'at your stop') : day(cabTime(r))}</span>${r.womenOnly ? WOMEN : ''}${r.state !== 'open' ? stateTag(r.state) : ''}</div>
      <h3><a href="#ride-${r.id}">${routeName(r)}</a></h3>
      <div class="gh-row"><gh-car kind="${r.vehicle}" people="${r.seats.taken}" color="${paint(r.id)}"></gh-car><span class="gh-small"><b>${r.seats.taken} of ${r.seats.max} seats filled</b><br><span class="gh-muted">${esc(v)}</span></span></div></div>
    <div class="you">${!y ? `Whole cab<span class="gh-price">${rupees(r.total)}</span><span class="gh-small">split ${plural(r.seats.taken, 'way')} now</span>` : ok ? `You'd pay<span class="gh-price">${rupees(y.share)}</span><span class="gh-small">${rupees(board.solo)} alone</span>` : "Can't take you"}</div>
    <div class="foot">${r.host ? `${face(r.host.name, 'host')}<span class="fill"><b>${esc(first(r.host.name))}</b><br><span class="gh-small gh-muted">Host${r.host.batch ? `, ${esc(r.host.batch)}` : ''}</span></span>` : '<span class="fill gh-small gh-muted">Sign in to see who is hosting</span>'}
      ${ok ? `<a href="#ride-${r.id}" class="gh-text">See cab</a><button type="button" class="gh-btn gh-btn--s ${on ? 'gh-btn--sun' : 'gh-btn--quiet'}" data-act="pick" data-id="${r.id}" aria-pressed="${on}">${on ? 'Picked' : 'Pick'}</button>` : `<span class="gh-small">${esc(y.problems[0])}</span>`}</div></article>`;
}
function drawBoard() {
  const { rides, solo } = board, others = rides.filter((r) => !r.mine);
  const yes = others.filter((r) => !r.you || r.you.ok), no = others.filter((r) => r.you && !r.you.ok);
  const days = [...new Set(yes.map((r) => day(cabTime(r))))];
  const none = `<div class="gh-card gh-empty"><gh-car kind="sedan" people="0"></gh-car><h2>No one is going ${find.hub ? `${find.dir === 'in' ? 'from' : 'to'} ${esc(place(find.hub))} ` : ''}yet${find.date ? ` on ${niceDate(find.date)}` : ''}</h2>
    <p>Be the host.${find.hub && solo ? ` A Sedan of your own is ${rupees(solo)}, and each person who joins cuts your share.` : ' Post your cab and it shows up here.'}${find.women ? ' You are only looking at women-only cabs.' : ''}</p>
    ${btn('Post a cab', 'new')}${find.date ? text('Show every date', 'anydate') : ''}</div>`;
  $('#list').innerHTML = `${days.map((d) => `<section class="gh-stack"><h2>${d}</h2>${yes.filter((r) => day(cabTime(r)) === d).map(rideCard).join('')}</section>`).join('') || none}
    ${no.length ? `<details><summary>${plural(no.length, 'cab')} going this way can't take you</summary><div class="gh-stack">${no.map(rideCard).join('')}</div></details>` : ''}`;
}
function drawAsk() {
  const bar = $('#askbar'); if (!bar) return;
  bar.hidden = !picked.size;
  const cabs = board.rides.filter((r) => picked.has(r.id));
  $('#ask-n').textContent = `${picked.size} of ${cfg.carpool.maxAsks} picked`;
  $('#ask-who').textContent = list(cabs.map((r) => `${r.host ? `${first(r.host.name)}, ` : ''}${clock(cabTime(r))}`));
  $('#ask-go').textContent = `Ask ${plural(picked.size, 'host')}`;
}

/* ── Asking for a seat ── */
function askBox(ids, start = {}) {
  const me = session.member, dir = start.dir || find.dir;
  openBox(`<form class="gh-stack" id="ask-form"><h1 id="box-title">${ids.length > 1 ? `Ask ${ids.length} hosts` : 'Ask for a seat'}</h1>
    ${select('a-hub', dir === 'in' ? 'Getting in at' : 'Getting out at', 'hub', hubOptions(start.hub ?? find.hub, 'Choose a place'))}
    ${stepper('seats', 'Seats', start.seats ?? find.seats, 1, 6, 'a-seats')}${stepper('bags', 'Big bags', start.bags ?? 1, 0, 6, 'a-bags')}
    <div id="a-out" class="gh-stack s" aria-live="polite"></div>
    ${input('a-limit', dir === 'in' ? 'Not ready before' : 'Must be there by', `type="time" name="limit" value="${esc(start.limit || '')}"`, { opt: true })}
    ${input('a-spot', 'Flight, train or exact spot', `name="spot" maxlength="120" value="${esc(start.spot || '')}" placeholder="e.g. AI 473, lands 1:20 PM"`, { opt: true, hint: 'Only the host and people in the cab see this.' })}
    ${me.phone ? '' : phoneField('a-phone')}
    ${womanTick('a-woman', `${ids.length > 1 ? 'One of these cabs' : 'This cab'} is for women only. `)}
    <div class="gh-row">${btn('Go back', 'close', {}, 'gh-btn--quiet fill')}<button class="gh-btn fill">Ask ${ids.length > 1 ? plural(ids.length, 'host') : 'for a seat'}</button></div></form>`);
  const f = $('#ask-form');
  let turn = 0;
  async function look() {
    const t = ++turn, out = $('#a-out');
    if (!f.elements.hub.value) { out.innerHTML = ''; return; }
    out.innerHTML = '<span class="gh-sk" style="height:58px"></span>';
    const q = { view: 'ride', hub: f.elements.hub.value, seats: f.elements.seats.value };
    const got = await Promise.all(ids.map((id) => api(`/api/carpools?${new URLSearchParams({ ...q, id })}`).then((r) => r.ride).catch(() => null)));
    if (t !== turn) return;
    $('#a-woman').hidden = me.woman || !got.some((r) => r?.womenOnly);
    out.innerHTML = got.map((r) => (!r?.you ? '' : r.you.ok
      ? `<div class="gh-note" data-price><div class="fill"><b>${r.host ? `${esc(first(r.host.name))}, ` : ''}${clock(r.you.at)}, ${day(r.you.at)}</b>${r.womenOnly ? 'Women only. ' : ''}${r.dir === 'in' ? `Pilani by about ${clock(r.you.arrive)}` : 'When it reaches you'}. ${r.you.share < r.you.solo ? `${rupees(r.you.solo)} alone.` : `<b>A cab of your own is only ${rupees(r.you.solo)}.</b>`}</div><span class="gh-price">${rupees(r.you.share)}</span></div>`
      : note('bad', `${clock(r.departAt)}, ${day(r.departAt)}`, esc(r.you.problems[0])))).join('');
  }
  f.onchange = (e) => { if (['hub', 'seats'].includes(e.target.name)) look(); };
  look();
  f.onsubmit = (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f));
    run(e.submitter, async () => {
      if (!v.hub) throw new Error(`Choose where you get ${dir === 'in' ? 'in' : 'out'}.`);
      const { results } = await ride('ask', { ids, ...v, woman: v.woman === 'on' });
      if (v.woman === 'on') session.member.woman = true;
      if (v.phone) session.member.phone = v.phone;
      const ok = results.filter((r) => r.ok), bad = results.filter((r) => !r.ok);
      picked.clear(); closeBox();
      toast(`${plural(ok.length, 'host has', 'hosts have')} your request.${bad.length ? ` ${bad[0].error}` : ' We will alert you when one says yes.'}`);
      route();
    });
  };
}

/* ── #new: post a cab ── */
let draft = null; // filled in from a flight
function newView() {
  if (!session.member) { sky({ time: 6.5 }); hero.innerHTML = signedOut('Post a cab', "Sign in first, so people know they're riding with a BITSian."); view.innerHTML = ''; return; }
  const d = draft || {}; draft = null;
  const dir = d.dir || find.dir, tie = 'form="new-form"', time = d.time || '09:00';
  sky({ time: hours(time), people: find.seats });
  hero.innerHTML = `<section class="gh-card gh-card--ask" id="n-top"><h1>Post your cab</h1>
    ${choice('dir', DIRS, dir, { label: 'Direction', id: 'n-dir' }).replace('<input ', `<input ${tie} `)}
    ${select('n-hub', '<span id="n-hub-l"></span>', 'hub', hubOptions(d.hub || find.hub, 'Choose a place')).replace('<select ', `<select ${tie} `)}
    <div class="gh-stack" id="n-when"></div></section>`;
  view.innerHTML = `<form class="gh-cols" id="new-form" novalidate><div class="gh-stack l wide">
      <section class="gh-card gh-stack"><h2>Which car?</h2>${choice('vehicle', Object.entries(cfg.vehicles).map(([k, v]) => [k, `<b>${esc(v.label)}</b><strong data-fare="${k}"></strong>Up to ${v.maxPassengers} people, about ${cfg.carpool.bigBags[k]} big bags`]), 'sedan', { cls: 'gh-grid', item: 'gh-pick', label: 'Car' })}
        ${stepper('seats', 'Seats for you', find.seats, 1, 6, 'n-seats')}${stepper('bags', 'Big bags', 1, 0, 6, 'n-bags')}</section>
      <section class="gh-card gh-stack"><h2>For the people joining</h2>
        ${input('n-spot', 'Flight, train or exact spot', `name="spot" maxlength="120" value="${esc(d.spot || '')}"`, { opt: true, hint: 'Only people in the cab see this.' })}
        ${input('n-note', 'Note', 'name="note" maxlength="300" placeholder="e.g. Leaving on time, no long food stop"', { opt: true })}
        ${session.member.phone ? '' : phoneField('n-phone')}
        <label class="gh-check gh-check--women"><input type="checkbox" name="womenOnly" id="n-women"><span>${WOMEN}<br><span class="gh-small gh-muted">Only students who tell us they are women can ask. We can't check it, so look at each name before you say yes.</span></span></label>
        ${womanTick('n-woman')}</section></div>
    <aside class="gh-stack l"><section class="gh-card gh-stack" id="n-side"></section><section class="gh-stack"><button class="gh-btn">Post this cab</button><p class="gh-hint">Nothing is booked yet. When you're happy with who's in it, you request the cab from our team.</p></section></aside></form>`;
  const when = dayAndSun($('#n-when'), cfg, { date: d.date || find.date, time, timeLabel: 'Leaving at', form: 'new-form' });
  const f = $('#new-form'), e = f.elements;
  const draw = () => {
    const into = e.dir.value === 'in';
    $('#n-hub-l').textContent = into ? 'Getting in at' : 'Getting out at';
    $('label[for="pick-time"]').textContent = into ? 'Cab at your stop at' : 'Leaving campus at';
    const h = e.hub.value, vehicle = e.vehicle.value, max = cfg.vehicles[vehicle].maxPassengers;
    e.seats.dataset.max = max; if (Number(e.seats.value) > max) setValue(e.seats, max);
    const seats = Number(e.seats.value), cost = (v) => quote([h], e.dir.value, v, cfg).total;
    $$('[data-fare]').forEach((el) => { el.textContent = h ? rupees(cost(el.dataset.fare)) : ''; });
    sky({ time: hours(when.time), car: vehicle, people: seats });
    $('#n-side').innerHTML = !h ? '<h2>Your share</h2><p>Choose a place to see it.</p>'
      : `<div><div class="gh-lab">You pay</div><span class="gh-pay">${rupees(cost(vehicle))}</span><p class="gh-muted" style="margin-top:8px">${seats < max ? `${rupees(Math.round((cost(vehicle) * seats) / max))} if every seat fills.` : 'You have the whole cab.'}</p></div>
        ${seats < max ? `<h3>Your share as people join</h3>${shareFall(cost(vehicle), Array.from({ length: max - seats + 1 }, (_, i) => seats + i), { mine: seats, on: seats })}<p class="gh-small gh-muted">The same for each seat. A stop further away can raise it, and you see the new amount before you say yes to anyone.</p>` : ''}`;
  };
  const changed = (ev) => { if (['dir', 'hub', 'vehicle', 'seats', 'time'].includes(ev.target.name)) draw(); if (['hub', 'vehicle', 'seats'].includes(ev.target.name)) scene.boost?.(0.6); $('#n-woman').hidden = !e.womenOnly.checked || session.member.woman; };
  f.onchange = changed; $('#n-top').onchange = changed;
  draw();
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const v = Object.fromEntries(new FormData(f));
    run(ev.submitter, async () => {
      const wrong = !v.hub ? 'Choose a place.' : when.problem() || (!session.member.phone && String(v.phone).replace(/\D/g, '').length < 10 ? 'Add your 10-digit WhatsApp number.' : '');
      if (wrong) throw new Error(wrong);
      const { id } = await ride('create', { ...v, womenOnly: v.womenOnly === 'on', woman: v.woman === 'on' });
      if (v.woman === 'on' && v.womenOnly === 'on') session.member.woman = true;
      if (v.phone) session.member.phone = v.phone;
      toast('Your cab is posted. Share the link to fill it faster.');
      go(`ride-${id}`);
    });
  };
}

/* ── #flights: who else is flying around then ── */
let mineFlights = [];
async function flightsView(token) {
  const win = cfg.carpool.flightWindow;
  sky({ time: 13, people: session.member ? 1 : 0, plane: true });
  if (!session.member) { hero.innerHTML = signedOut('Who lands with you?', `Add your flight and see which students land or take off within ${win} minutes of you, and which cabs fit.`); view.innerHTML = ''; return; }
  hero.innerHTML = `<section class="gh-card gh-card--ask"><h1>Who lands with you?</h1><p>See who lands or takes off within ${win} minutes of you, and share the cab.</p>
    <button type="button" class="gh-btn gh-btn--sun" id="fl-more" hidden>Add another flight</button>
    <form class="gh-stack" id="f-form" novalidate>
      ${choice('dir', [['in', 'Landing'], ['out', 'Taking off']], 'in', { label: 'Landing or taking off', id: 'fl-dir' })}
      ${select('fl-hub', 'Airport', 'hub', AIRPORTS.map((a) => `<option value="${a}">${esc(place(a))}</option>`).join(''))}
      ${input('fl-no', 'Flight number', 'name="flightNo" maxlength="9" autocapitalize="characters" autocomplete="off" placeholder="e.g. 6E 2134"')}
      <div class="gh-grid" style="--min:150px">${input('fl-date', 'Date', `type="date" name="date" min="${cfg.minDate}" max="${cfg.maxDate}"`)}${input('fl-time', '<span id="fl-time-l">Lands at</span>', 'type="time" name="time"')}</div>
      <label class="gh-check gh-check--women"><input type="checkbox" name="womenOnly" id="fl-women"><span>${WOMEN}<br><span class="gh-small gh-muted">Match me with women only</span></span></label>${womanTick('fl-woman')}
      <button class="gh-btn">Find matches</button>
      <p class="gh-hint">Copy the time from your ticket. We don't follow delays. Matches see your first name and flight time.</p></form></section>`;
  view.innerHTML = `<div class="gh-stack l" id="f-list">${loading}</div>`;
  const f = $('#f-form');
  $('#fl-more').onclick = () => { f.hidden = false; $('#fl-more').hidden = true; $('#fl-no').focus(); };
  f.onchange = (e) => {
    $('#fl-time-l').textContent = f.elements.dir.value === 'in' ? 'Lands at' : 'Takes off at'; $('#fl-woman').hidden = !f.elements.womenOnly.checked || session.member.woman;
    if (e.target.name === 'time' && e.target.value) sky({ time: hours(e.target.value), people: 1, plane: true });
  };
  f.onsubmit = (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f));
    run(e.submitter, async () => {
      if (!v.flightNo.trim()) throw new Error('Add your flight number.');
      if (!v.date || !v.time) throw new Error('Add the date and time from your ticket.');
      await ride('addFlight', { ...v, womenOnly: v.womenOnly === 'on', woman: v.woman === 'on' });
      if (v.womenOnly === 'on' && v.woman === 'on') session.member.woman = true;
      toast("Flight added. We'll alert you when someone matches.");
      route();
    });
  };
  try {
    const { flights } = await api('/api/carpools?view=flights');
    if (token !== shown) return;
    mineFlights = flights;
    if (flights.length) { sky({ time: hours(nowIST(flights[0].at).time), people: 1, plane: true }); f.hidden = true; $('#fl-more').hidden = false; }
    $('#f-list').innerHTML = flights.map(flightCard).join('') || `<div class="gh-card gh-empty">${icon('plane', 64)}<h2>No flights yet</h2><p>Add yours and see who you could share a cab with.</p></div>`;
  } catch (e) { if (token === shown) $('#f-list').innerHTML = broken(e); }
}
function flightCard(f) {
  const inn = f.dir === 'in', verb = inn ? 'lands' : 'takes off', win = cfg.carpool.flightWindow, n = f.people.length;
  const gap = (t) => { const m = Math.round(Math.abs(t - f.at) / 60e3); return m ? `${m} min ${t < f.at ? 'before' : 'after'} you` : `${inn ? 'Lands' : 'Takes off'} with you`; };
  const line = [...f.people.map((p) => ({ ...p, who: esc(p.name) })), { at: f.at, me: true }].sort((a, b) => a.at - b.at || (a.me ? -1 : 1));
  const next = f.mine ? `<a class="gh-btn" href="#ride-${f.mine}">Open your cab</a>`
    : f.canPost ? btn(`Post a cab for ${clock(f.suggest)}`, 'postflight', { id: f.id }, f.cabs.length ? 'gh-btn--sun' : '') : note('bad', 'Too late to request a shared cab', `Our team needs ${cfg.minNoticeHours} hours.`);
  return `<section class="gh-stack" data-flight="${f.id}"><div class="gh-row"><div class="fill"><h2>${esc(f.flightNo)} ${verb} at ${clock(f.at)}</h2><p class="gh-row">${day(f.at)}, ${esc(place(f.hub))} ${f.womenOnly ? WOMEN : ''}</p></div>${text('Remove', 'dropflight', { id: f.id })}</div>
    <div class="gh-cols"><div class="gh-stack wide"><h3>${n ? `${plural(n, 'student')} within ${win} minutes` : `Nobody within ${win} minutes yet`}</h3>
      <ul class="gh-sky">${line.map((p) => `<li class="${p.me ? 'me' : ''}"><span class="pl">${icon('plane', 30)}</span><div class="gh-card" style="padding:14px 20px${p.me ? ';background:var(--sun-tint)' : ''}"><div class="gh-row"><b>${clock(p.at)} ${p.me ? 'You' : p.who}</b>${p.same ? tag('Same flight', 'same') : ''}</div><div class="gh-small gh-muted">${p.me ? esc(f.flightNo) : `${p.batch ? `${esc(p.batch)}. ` : ''}${gap(p.at)}`}</div></div></li>`).join('')}</ul>${n ? '' : "<p>We'll alert you when someone matches.</p>"}</div>
    <div class="gh-stack">${f.cabs.length ? `<section class="gh-card gh-stack"><h3>${f.cabs.length > 1 ? 'Cabs that fit' : 'A cab that fits'}</h3><div class="gh-list">${f.cabs.map((r) => `<div><div class="fill"><a href="#ride-${r.id}"><b>${clock(r.you.at)}</b> ${inn ? 'from the airport' : 'at the airport'}</a> ${r.womenOnly ? WOMEN : ''}<div class="gh-small gh-muted">${esc(first(r.host?.name))} is hosting. ${rupees(r.you.share)}</div></div>${btn('Ask', 'askflight', { id: f.id, cab: r.id }, 'gh-btn--s')}</div>`).join('')}</div></section>` : ''}
      ${next}${!f.mine && f.canPost ? `<p class="gh-hint">${inn ? `Gives ${n ? 'the last person' : 'you'} ${cfg.carpool.afterLanding} minutes after landing.` : `Gets ${n ? 'the first person' : 'you'} there ${cfg.carpool.beforeTakeoff / 60} hours before take-off.`}${n ? ' Matches get an alert when you post.' : ''}</p>` : ''}</div></div></section>`;
}

/* ── #alerts ── */
async function alertsView(token) {
  if (!session.member) { sky({ time: 20 }); hero.innerHTML = signedOut('Your alerts', 'Sign in to see who asked for a seat, who said yes and which flights match.'); view.innerHTML = ''; return; }
  plain();
  view.innerHTML = `<div class="gh-stack narrow" style="width:100%;margin:0 auto"><h1>Alerts</h1><div id="al" class="gh-stack" style="gap:12px">${loading}</div><p class="gh-row">${text('Choose where alerts go', 'account')}</p></div>`;
  try {
    const { alerts } = await api('/api/alerts');
    if (token !== shown) return;
    session.unseen = 0; drawWho();
    $('#al').innerHTML = alerts.map((a) => `<a class="gh-alert ${a.seen ? '' : 'new'}" href="#${a.open === 'flights' ? 'flights' : `ride-${esc(a.open)}`}"><span class="gh-face ${a.seen ? '' : 'gh-face--host'}">${icon(a.open === 'flights' || /flight/i.test(a.title) ? 'plane' : 'car')}</span><span><b>${esc(a.title)}</b><br>${esc(a.body)}<br><span class="gh-small gh-muted">${ago(a.at)}</span></span>${a.seen ? '<span></span>' : '<span class="dot" role="img" aria-label="New"></span>'}</a>`).join('')
      || `<div class="gh-card gh-empty">${icon('bell', 64)}<h2>No alerts yet</h2><p>Requests, answers, dropouts and flight matches show up here, on WhatsApp and by email.</p></div>`;
  } catch (e) { if (token === shown) $('#al').innerHTML = broken(e); }
}

/* ── #ride-…: one cab ── */
let current = null;
async function rideView(token, id) {
  let opened = false;
  async function load() {
    try {
      const { ride: r } = await api(`/api/carpools?${new URLSearchParams({ view: 'ride', id, ...(find.hub ? { hub: find.hub, seats: find.seats } : {}) })}`);
      if (token !== shown) return;
      const raw = JSON.stringify(r);
      if (opened && current?.raw === raw) return;
      const typed = $('#say')?.value, focus = document.activeElement?.id, before = opened ? current?.seats.taken : null;
      current = { ...r, raw };
      drawRide(r);
      if (before != null && before !== r.seats.taken) scene.boost?.(0.9);
      if (typed && $('#say')) $('#say').value = typed;
      if (focus === 'say') $('#say')?.focus();
      opened = true;
      if (r.state === 'cancelled' && r.mine === 'in') backups(token, id);
    } catch (e) {
      if (token !== shown || opened) return;
      sky({ size: 'low', time: 20 });
      hero.innerHTML = `<section class="gh-card gh-card--ask"><h1>We couldn't open this cab</h1>${note('bad', esc(e.message))}<a class="gh-btn" href="#rides">See other cabs</a></section>`;
      view.innerHTML = '';
    }
  }
  sky({ size: 'low' });
  hero.innerHTML = loading.replace('class="gh-card ', 'class="gh-card gh-card--ask ');
  view.innerHTML = '';
  await load();
  timer = setInterval(() => { if (!document.hidden && !box.open) load(); }, 12000);
}
function drawRide(r) {
  const inside = r.mine === 'host' || r.mine === 'in', host = r.mine === 'host', live = !['cancelled', 'completed', 'missed'].includes(r.state);
  const people = r.riders.map((p, i) => ({ ...p, name: p.name || (p.host ? 'Host' : `Person ${i + 1}`), tag: [p.leaving ? "can't come" : '', p.paid ? 'paid' : ''].filter(Boolean).join(', ') }));
  const me = r.riders.find((p) => p.me), y = r.you, mineAsk = r.myAsk?.preview;
  const share = me?.amount ?? (y?.ok ? y.share : null) ?? mineAsk?.share ?? null;
  const seats = me?.seats ?? r.myAsk?.seats ?? find.seats, more = r.seats.taken + (me ? 1 : 0);
  const then = me && r.state === 'open' && r.seats.free ? `About ${rupees(Math.round((r.total * seats) / more))} if one more person joins on the way.` : y?.ok && !me ? `${rupees(y.solo)} alone. The cab reaches you at ${clock(y.at)}.` : me ? 'The same for each seat.' : '';

  cabSky({ ...r, you: null }, { size: 'low' });
  hero.innerHTML = `<section class="gh-card gh-card--ask">
    <div class="back"><a class="gh-round gh-round--s" href="#rides" aria-label="All cabs" style="text-decoration:none">${icon('back')}</a><div class="gh-row">${stateTag(r.state)}${r.womenOnly ? WOMEN : ''}</div></div>
    <div class="gh-stack s"><h1>${routeName(r)}</h1><p><b>${day(r.first)}, ${clock(r.first)}</b>. There by about ${clock(r.arrive)}.</p>
      <p class="gh-muted">${esc(cfg.vehicles[r.vehicle].label)}, ${r.seats.taken} of ${r.seats.max} seats filled.${r.host ? ` ${by(r.host)}, is hosting.` : ''}</p>${r.note ? `<p>“${esc(r.note)}”</p>` : ''}</div>
    ${share != null ? `<div><div class="gh-lab">${me ? 'You pay' : "You'd pay"}</div><span class="gh-pay">${rupees(share)}</span>${then ? `<p class="gh-muted" style="margin-top:8px">${then}</p>` : ''}</div>` : ''}
    ${!r.mine && r.joinable ? `${y && !y.ok ? note('bad', `It can't take you from ${esc(place(find.hub))}`, esc(y.problems[0])) : y ? '' : '<p>Pick your stop to see your price before you ask.</p>'}${btn('Ask for a seat', 'askone')}` : ''}</section>`;

  let next = '';
  if (host && r.state === 'open') {
    next = `<section class="gh-card gh-stack"><h2>Request the cab by ${clock(r.lockBy)}, ${day(r.lockBy)}</h2><p>Our team needs ${cfg.minNoticeHours} hours. Until then you're only collecting people. After you request it, the stops are fixed and anyone who drops out still pays unless someone takes their seat.</p><div>${btn('Request this cab', 'request')}</div></section>`;
  } else if (r.driver?.name || r.driver?.car) {
    next = `<section class="gh-card gh-stack"><h2>Your driver</h2><div class="gh-row">${r.driver.car ? `<span class="gh-plate">${esc(r.driver.car)}</span>` : ''}<b class="fill" style="font-size:20px">${esc(r.driver.name || '')}</b>${r.driver.phone ? `<a class="gh-btn gh-btn--ok" href="tel:${esc(r.driver.phone)}">${icon('phone')}Call ${esc(r.driver.phone)}</a>` : ''}</div></section>`;
  } else if (r.state === 'requested' && inside) next = note('wait', 'Our team has your request', 'They confirm it on WhatsApp. Your driver shows up here.');
  else if (r.state === 'missed' && inside) next = note('bad', "This cab wasn't requested in time", `Our team needs ${cfg.minNoticeHours} hours, so they don't have it. Message us on WhatsApp now, or <a href="/">book your own</a>.`);
  else if (r.state === 'cancelled' && r.mine === 'in') next = `<div id="backups">${loading}</div>`;
  else if (r.mine === 'asked') next = `<section class="gh-stack">${note('wait', `Waiting for ${esc(first(r.host?.name) || 'the host')} to answer`, `${esc(place(r.myAsk.hub))}, ${plural(r.myAsk.seats, 'seat')}. Nothing to pay yet.${mineAsk.ok ? '' : ` Right now: ${esc(mineAsk.problems[0])}`}`)}<div>${btn('Take back my request', 'withdraw', {}, 'gh-btn--quiet gh-btn--s')}</div></section>`;
  else if (!r.mine && !r.joinable) next = note('', "This cab isn't taking more people", '<a href="#rides">See other cabs</a>');

  const asks = r.asks?.length ? `<section class="gh-stack"><h2>${plural(r.asks.length, 'person wants', 'people want')} a seat</h2>${r.womenOnly ? note('', 'Women only is what people tell us', "We can't check it, so look at each name before you say yes.") : ''}${r.asks.map((a) => {
    const p = a.preview, worse = p.others.some((o) => o.after > o.before), mins = Math.max(0, ...p.others.map((o) => o.minutes));
    return `<div class="gh-card gh-stack"><div class="gh-row">${face(a.name, 'new')}<div class="fill"><h3>${by(a)}</h3><div class="gh-small gh-muted">${esc(place(a.hub))}, ${clock(p.at)}. ${plural(a.seats, 'seat')}, ${plural(a.bags, 'big bag')}.${a.spot ? ` ${esc(a.spot)}` : ''}</div></div><div style="text-align:right"><div class="gh-small">Pays</div><span class="gh-price">${rupees(p.share)}</span></div></div>
      ${a.note ? `<p>“${esc(a.note)}”</p>` : ''}
      ${p.ok ? `<div class="gh-note ${worse ? 'gh-note--wait' : ''}"><div>${p.others.map((o) => `${esc(o.name)} ${rupees(o.before)} → <b style="display:inline">${rupees(o.after)}</b>`).join('<br>')}${mins ? `<br>Adds about ${mins} min to the trip.` : ''}${p.warnings.map((w) => `<br>${esc(w)}`).join('')}</div></div>` : note('bad', esc(p.problems[0]))}
      <div class="gh-row">${btn('Say yes', 'accept', { row: a.row }, 'gh-btn--s gh-btn--sun').replace('<button', `<button ${p.ok ? '' : 'disabled'}`)}${btn('Say no', 'decline', { row: a.row }, 'gh-btn--s gh-btn--quiet')}</div></div>`;
  }).join('')}</section>` : host && r.state === 'open' ? note('', r.seats.free ? (r.riders.length > 1 ? 'Nobody else has asked' : 'No one has asked yet') : 'Your cab is full', r.seats.free ? 'Send the link to your hostel and batch groups.' : 'Request it whenever you are ready.') : '';

  const chat = inside ? `<section class="gh-card gh-stack"><h2>Cab chat</h2><p class="gh-small gh-muted">Only people in this cab can read it.</p>
    <div class="gh-chat" id="chat" tabindex="0" role="log" aria-label="Cab chat">${r.messages.map((m) => (m.auto ? `<div class="auto">${esc(m.body)} ${ago(m.at)}</div>` : `<div class="${m.me ? 'mine' : ''}"><small>${m.me ? 'You' : esc(m.name)}, ${ago(m.at)}</small>${esc(m.body)}${m.me ? '' : ` ${text('Report', 'report', { kind: 'message', id: m.id })}`}</div>`)).join('') || '<div class="auto">Say hi, and agree where exactly to meet.</div>'}</div>
    <form class="gh-stack s" id="say-form"><div class="gh-row"><input class="gh-input fill" id="say" maxlength="500" autocomplete="off" aria-label="Message" placeholder="Message"><button class="gh-btn gh-btn--sun">Send</button></div></form></section>` : '';
  const words = `${r.womenOnly ? 'Women-only cab' : 'Sharing a cab'}: ${routeName(r)}, ${day(r.first)} ${clock(r.first)}. ${plural(r.seats.free, 'seat')} free.${session.demo ? '' : ` Ask here: ${location.origin}/tagalong#ride-${r.id}`}`;
  const shareIt = r.joinable ? `<a class="gh-btn ${host ? 'gh-btn--sun' : 'gh-btn--quiet'}" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(words)}">Share on WhatsApp</a>` : '';
  const tools = live && inside ? `<section class="gh-card gh-stack" style="gap:12px"><h2>${host ? 'Manage this cab' : 'Change of plans'}</h2>${r.waLink ? `<a class="gh-btn gh-btn--ok" href="${esc(r.waLink)}" target="_blank" rel="noopener">Open the WhatsApp group</a>` : ''}${shareIt}
    ${host ? `${btn(r.waLink ? 'Change group link' : 'Add a WhatsApp group link', 'group', {}, 'gh-btn--quiet')}${r.riders.length > 1 ? btn('Hand over or remove someone', 'people', {}, 'gh-btn--quiet') : ''}${btn('Cancel this cab', 'cancel', {}, 'gh-btn--stopline')}` : me.leaving ? note('wait', "You've said you can't come", `You owe ${rupees(me.amount)} unless someone takes your seat.`) : btn("I can't come", 'leave', {}, 'gh-btn--stopline')}</section>` : shareIt;
  view.innerHTML = `<div class="gh-cols"><div class="gh-stack l wide">${next}${r.teamNote ? note('wait', 'From our team', esc(r.teamNote)) : ''}${asks}
      <section class="gh-card gh-stack l"><h2>The route</h2>${road({ stops: r.stops, legs: r.legs, people, dir: r.dir })}<p class="gh-small gh-muted">Times are estimates with traffic.</p></section>${chat}</div>
    <aside class="gh-stack l">${inside ? `<section class="gh-card gh-stack s"><h2>Who pays what</h2>${payList(people)}</section>` : ''}
      <section class="gh-card gh-stack s"><h2>What the cab costs</h2>${sumUp(r.parts, r.total, { extras: r.extras, final: r.finalFare })}<p class="gh-small gh-muted">${r.finalFare ? 'This is final.' : "Our team confirms the final fare on WhatsApp. If it changes, everyone's share changes equally."}</p></section>
      ${tools}${!inside && session.member ? `<div>${text('Report this cab', 'report', { kind: 'carpool', id: r.id })}</div>` : ''}</aside></div>`;
  const c = $('#chat'); if (c) c.scrollTop = c.scrollHeight;
  if ($('#say-form')) {
    $('#say-form').onsubmit = (e) => {
      e.preventDefault();
      const field = $('#say');
      if (!field.value.trim()) return;
      run(e.submitter, async () => { const { messages } = await ride('message', { id: r.id, body: field.value }); field.value = ''; drawRide(Object.assign(current, { messages })); $('#say').focus(); });
    };
  }
}
async function backups(token, id) {
  const b = await api(`/api/carpools?${new URLSearchParams({ view: 'backup', id })}`).catch(() => ({ rides: [] }));
  if (token !== shown || !$('#backups')) return;
  current.backup = b;
  $('#backups').innerHTML = b.rides.length ? `<section class="gh-card gh-stack"><h2>${plural(b.rides.length, 'backup cab')} can take you</h2><div class="gh-list">${b.rides.map((r) => `<div>${face(r.host?.name, 'host')}<div class="fill"><b>${clock(r.you.at)}, ${day(r.you.at)}</b><div class="gh-small gh-muted">${routeName(r)}</div></div><span class="end" style="font-size:20px">${rupees(r.you.share)}</span></div>`).join('')}</div><div>${btn(b.rides.length > 1 ? `Ask all ${b.rides.length}` : 'Ask this host', 'askbackup')}</div></section>`
    : `<section class="gh-card gh-stack"><h2>No other cab fits yet</h2><p>Post one for your time, or book a cab of your own.</p><div class="gh-row">${btn('Post a cab', 'new')}<a class="gh-btn gh-btn--quiet" href="/">Book a cab</a></div></section>`;
}

/* ── #forum and #topic-… ── */
const talk = { topic: '', sort: 'new', q: '' };
async function forumView(token) {
  sky({ size: 'low', time: 18, car: 'none' });
  if (!session.member) { hero.innerHTML = signedOut('Ask anyone who rides with us', 'Lost something in a cab? Looking for a ride? Got a complaint? Only BITS accounts can read or post here.'); view.innerHTML = ''; return; }
  hero.innerHTML = `<section class="gh-card gh-card--ask"><h1>Ask anyone who rides with us</h1><p>Rides, lost things, tips and complaints. Everyone here is a BITS student.</p>${btn('Write a post', 'write')}</section>`;
  view.innerHTML = `<div class="gh-stack"><div class="gh-chips" role="group" aria-label="Topic">${[['', 'All'], ...Object.entries(TOPICS)].map(([k, t]) => `<button type="button" class="gh-chipb" data-act="topic" data-topic="${k}" aria-pressed="${talk.topic === k}">${t}</button>`).join('')}</div>
      <div class="gh-row" id="t-bar"><input class="gh-input fill" style="flex-basis:240px" type="search" id="t-q" aria-label="Search posts" placeholder="Search posts" value="${esc(talk.q)}">${choice('sort', [['new', 'Newest'], ['top', 'Most votes']], talk.sort, { label: 'Order', id: 't-sort' })}</div></div>
    <div class="gh-stack" id="posts">${loading}</div>`;
  let turn = 0;
  const load = async () => {
    const t = ++turn;
    try {
      const { posts } = await api(`/api/forum?${new URLSearchParams(talk)}`);
      if (token !== shown || t !== turn) return;
      $('#posts').innerHTML = posts.map((p) => `<article class="gh-card gh-post">${voteBtn(p)}<div class="gh-stack s"><div class="gh-row">${p.pinned ? tag('Pinned', 'host') : ''}${p.solved ? tag('Sorted', 'ok') : ''}${tag(TOPICS[p.topic])}</div><h3><a href="#topic-${p.id}">${esc(p.title)}</a></h3><p class="clip">${esc(p.body)}</p><p class="gh-small gh-muted">${by(p.by)}, ${ago(p.at)}. ${plural(p.replies, 'reply', 'replies')}</p></div></article>`).join('')
        || `<div class="gh-card gh-empty">${icon('chat', 64)}<h2>${talk.q ? 'Nothing matches that' : 'Nothing here yet'}</h2><p>${talk.q ? 'Try a shorter word, or ask it yourself.' : 'Start it off. A question is enough.'}</p>${btn('Write a post', 'write', {}, 'gh-btn--sun')}</div>`;
    } catch (e) { if (token === shown) $('#posts').innerHTML = broken(e); }
  };
  let wait;
  $('#t-q').oninput = (e) => { talk.q = e.target.value; clearTimeout(wait); wait = setTimeout(load, 250); };
  $('#t-sort').onchange = (e) => { talk.sort = e.target.value; load(); };
  await load();
}
const voteBtn = (p) => `<button type="button" class="gh-vote" data-act="vote" data-id="${p.id}" aria-pressed="${p.voted}" aria-label="Upvote, ${plural(p.votes, 'vote')}">${icon('up', 22)}<span>${p.votes}</span></button>`;
function writeBox() {
  openBox(`<form class="gh-stack" id="write"><h1 id="box-title">Write a post</h1>
    ${select('w-topic', 'Topic', 'topic', Object.entries(TOPICS).map(([k, t]) => `<option value="${k}" ${talk.topic === k ? 'selected' : ''}>${t}</option>`).join(''))}
    ${input('w-title', 'Title', 'name="title" maxlength="120" minlength="5" required')}
    <div class="gh-field"><label for="w-body">Details</label><textarea class="gh-input" name="body" id="w-body" maxlength="3000" required></textarea><div class="gh-hint">Everyone with a BITS account can read this. Phone numbers are hidden for you.</div></div>
    <div class="gh-row">${btn('Go back', 'close', {}, 'gh-btn--quiet fill')}<button class="gh-btn fill">Post it</button></div></form>`);
  $('#write').onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); run(e.submitter, async () => { const { post } = await forum('post', v); closeBox(); toast('Posted.'); go(`topic-${post.id}`); }); };
}
let redrawTopic = null;
async function topicView(token, id) {
  if (!session.member) return forumView(token);
  plain();
  const wrap = (html) => `<div class="gh-stack l narrow" style="width:100%;margin:0 auto"><p><a class="gh-text" href="#forum">${icon('back')}All posts</a></p>${html}</div>`;
  view.innerHTML = wrap(loading);
  const draw = ({ post: p, replies }) => {
    view.innerHTML = wrap(`<article class="gh-card gh-post">${voteBtn(p)}<div class="gh-stack"><div class="gh-row">${p.solved ? tag('Sorted', 'ok') : ''}${tag(TOPICS[p.topic])}</div><h1 style="font-size:30px">${esc(p.title)}</h1><p class="gh-small gh-muted">${by(p.by)}, ${ago(p.at)}</p><p class="body">${esc(p.body)}</p>
        <div class="gh-row">${p.mine ? `${btn(p.solved ? 'Open it again' : 'Mark as sorted', 'solved', { id: p.id }, 'gh-btn--s gh-btn--quiet')}${btn('Delete', 'remove', { kind: 'post', id: p.id }, 'gh-btn--s gh-btn--stopline')}` : text('Report', 'report', { kind: 'post', id: p.id })}</div></div></article>
      <section class="gh-stack"><h2>${plural(replies.length, 'reply', 'replies')}</h2>${replies.map((r) => `<div class="gh-card gh-row" style="align-items:flex-start">${face(r.by?.name, r.author ? 'host' : '')}<div class="fill"><p class="gh-small gh-muted">${by(r.by)}${r.author ? ', wrote the post' : ''}, ${ago(r.at)}</p><p class="body">${esc(r.body)}</p>${r.mine ? text('Delete', 'remove', { kind: 'reply', id: r.id }) : text('Report', 'report', { kind: 'reply', id: r.id })}</div></div>`).join('')}</section>
      <form class="gh-card gh-stack" id="r-form"><div class="gh-field"><label for="r-body">Your reply</label><textarea class="gh-input" id="r-body" maxlength="2000" required></textarea></div><div><button class="gh-btn">Reply</button></div></form>`);
    $('#r-form').onsubmit = (e) => { e.preventDefault(); run(e.submitter, async () => draw(await forum('reply', { id, body: $('#r-body').value }))); };
  };
  redrawTopic = draw;
  try { const t = await api(`/api/forum?id=${encodeURIComponent(id)}`); if (token === shown) draw(t); } catch (e) { if (token === shown) view.innerHTML = wrap(broken(e)); }
  return undefined;
}

/* ── Buttons ── */
const acts = {
  close: closeBox,
  signin: () => { afterSignIn = null; signIn(); },
  person: (d) => signedIn({ person: d.id }),
  out: (d, b) => run(b, async () => { await api('/api/session', { method: 'DELETE', body: '{}' }); session.member = null; drawWho(); closeBox(); route(); }),
  account: () => { afterSignIn = null; signIn('Your account'); },
  pick: (d, b) => {
    const on = !picked.has(d.id);
    if (on && picked.size >= cfg.carpool.maxAsks) { toast(`You can ask ${cfg.carpool.maxAsks} hosts at a time.`); return; }
    picked[on ? 'add' : 'delete'](d.id);
    b.textContent = on ? 'Picked' : 'Pick'; b.setAttribute('aria-pressed', on); b.classList.toggle('gh-btn--sun', on); b.classList.toggle('gh-btn--quiet', !on);
    b.closest('.gh-ride').classList.toggle('on', on);
    const r = board.rides.find((x) => x.id === d.id);
    if (on && r) { cabSky(r); scene.boost?.(0.9); }
    drawAsk();
  },
  new: () => { closeBox(); need(() => go('new'), 'Sign in to post a cab'); },
  reload: () => route(),
  anydate: () => { find.date = ''; store.set('sc_find', find); route(); },
  unpick: () => { picked.clear(); drawBoard(); drawAsk(); },
  ask: () => { const ids = [...picked]; need(() => askBox(ids), 'Sign in to ask for a seat'); },
  askone: () => need(() => askBox([current.id], { dir: current.dir }), 'Sign in to ask for a seat'),
  askbackup: () => { const b = current.backup; askBox(b.rides.map((r) => r.id), { dir: current.dir, hub: b.hub, seats: b.seats, bags: b.bags }); },
  postflight: (d) => {
    const f = mineFlights.find((x) => String(x.id) === d.id), t = new Date(f.suggest + 5.5 * 3600e3).toISOString();
    draft = { dir: f.dir, hub: f.hub, date: t.slice(0, 10), time: t.slice(11, 16), spot: `${f.flightNo}, ${f.dir === 'in' ? 'lands' : 'takes off'} ${clock(f.at)}` };
    go('new');
  },
  askflight: (d) => {
    const f = mineFlights.find((x) => String(x.id) === d.id);
    askBox([d.cab], { dir: f.dir, hub: f.hub, seats: 1, spot: `${f.flightNo}, ${f.dir === 'in' ? 'lands' : 'takes off'} ${clock(f.at)}` });
  },
  dropflight: (d, b) => run(b, async () => { await ride('removeFlight', { id: d.id }); toast('Flight removed.'); route(); }),
  withdraw: (d, b) => run(b, async () => { await ride('withdraw', { id: current.id }); toast('Your request is gone.'); route(); }),
  accept: (d, b) => run(b, async () => { await ride('accept', { id: current.id, row: d.row }); toast("They're in. Shares are updated."); route(); }),
  decline: (d, b) => run(b, async () => { await ride('decline', { id: current.id, row: d.row }); toast('Declined.'); route(); }),
  request: async () => {
    const open = current.asks.length ? ` ${plural(current.asks.length, 'request is', 'requests are')} still unanswered. Anyone asking for a new stop will be declined.` : '';
    if (await sure('Request this cab?', `${plural(current.seats.taken, 'person', 'people')}, ${rupees(current.total)} for the cab. After this the stops are fixed.${open}`, 'Request the cab', '')) run(null, async () => { await ride('request', { id: current.id }); scene.boost?.(1.6); toast('Requested. Our team will confirm on WhatsApp.'); route(); });
  },
  cancel: async () => {
    const n = current.riders.length - 1;
    if (await sure('Cancel this cab?', n ? `${plural(n, 'other person loses', 'other people lose')} their seat. If only you can't come, hand it over instead.` : "This can't be undone.", 'Cancel the cab')) run(null, async () => { await ride('cancel', { id: current.id }); toast('Cab cancelled.'); go('rides'); });
  },
  leave: async () => {
    const mine = current.riders.find((r) => r.me), late = current.state !== 'open';
    if (await sure(late ? 'Drop out this late?' : 'Leave this cab?', late ? `The cab is already requested, so you still owe ${rupees(mine.amount)} unless someone takes your seat from ${esc(place(mine.hub))}.` : 'Leaving is free until the host requests the cab. The others will pay more without you.', late ? "I can't come" : 'Leave')) run(null, async () => { await ride('leave', { id: current.id }); toast(late ? 'The others know. Try to find someone for your seat.' : 'You left the cab.'); route(); });
  },
  people: () => openBox(`<h1 id="box-title">People in this cab</h1><div class="gh-list">${current.riders.filter((r) => !r.me).map((r) => `<div style="flex-wrap:wrap">${face(r.name)}<b class="fill">${by(r)}</b>${r.leaving ? "<span class=\"gh-small\">Can't come</span>" : btn('Make host', 'handover', { row: r.row }, 'gh-btn--s gh-btn--sun')}${current.state === 'open' ? btn('Remove', 'kick', { row: r.row }, 'gh-btn--s gh-btn--stopline') : ''}</div>`).join('')}</div><div>${btn('Close', 'close', {}, 'gh-btn--quiet')}</div>`),
  handover: (d, b) => run(b, async () => { await ride('handover', { id: current.id, row: d.row }); closeBox(); toast('They are the host now.'); route(); }),
  kick: (d, b) => run(b, async () => { await ride('remove', { id: current.id, row: d.row }); closeBox(); toast('Removed. Shares are updated.'); route(); }),
  group: () => {
    openBox(`<form class="gh-stack" id="g-form" novalidate><h1 id="box-title">WhatsApp group</h1><p>Only people you say yes to can see this link.</p>${input('g-url', 'Invite link', `name="url" type="url" placeholder="https://chat.whatsapp.com/…" value="${esc(current.waLink || '')}"`)}<div class="gh-row">${btn('Go back', 'close', {}, 'gh-btn--quiet fill')}<button class="gh-btn fill">Save the link</button></div></form>`);
    $('#g-form').onsubmit = (e) => { e.preventDefault(); run(e.submitter, async () => { await ride('group', { id: current.id, url: $('#g-url').value }); closeBox(); toast('Saved.'); route(); }); };
  },
  write: writeBox,
  topic: (d) => { talk.topic = d.topic; route(); },
  vote: (d, b) => run(null, async () => { const r = await forum('vote', { id: d.id }); b.setAttribute('aria-pressed', r.voted); b.querySelector('span').textContent = r.votes; }),
  solved: (d, b) => run(b, async () => redrawTopic(await forum('solved', { id: d.id }))),
  remove: async (d) => { if (await sure('Delete this?', "It disappears for everyone and can't be brought back.", 'Delete')) run(null, async () => { await forum('remove', { kind: d.kind, id: d.id }); toast('Deleted.'); if (d.kind === 'post') go('forum'); else route(); }); },
  report: (d) => {
    openBox(`<form class="gh-stack" id="rep"><h1 id="box-title">Report this to our team</h1><div class="gh-field"><label for="rep-why">What's wrong?</label><textarea class="gh-input" name="reason" id="rep-why" maxlength="300"></textarea><div class="gh-hint">The person isn't told who reported them. If you feel unsafe right now, call 112.</div></div><div class="gh-row">${btn('Go back', 'close', {}, 'gh-btn--quiet fill')}<button class="gh-btn fill">Send report</button></div></form>`);
    $('#rep').onsubmit = (e) => { e.preventDefault(); run(e.submitter, async () => { await forum('report', { kind: d.kind, id: d.id, reason: $('#rep-why').value }); closeBox(); toast('Thanks. Our team will look at it.'); }); };
  },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) acts[b.dataset.act]?.(b.dataset, b);
  if (e.target === box) closeBox();
});
async function setPref(key, on, el) {
  try { session.member = (await api('/api/session', { method: 'PATCH', body: JSON.stringify({ [key]: on }) })).member; toast('Saved.'); } catch (err) { if (el.type === 'checkbox') el.checked = !on; else el.setAttribute('aria-checked', !on); toast(err.message); }
}
// A switch acts at once
document.addEventListener('click', (e) => {
  const sw = e.target.closest('.gh-switch[data-pref]');
  if (!sw) return;
  const on = sw.getAttribute('aria-checked') !== 'true';
  sw.setAttribute('aria-checked', on);
  setPref(sw.dataset.pref, on, sw);
});
document.addEventListener('change', (e) => { if (e.target.dataset?.pref) setPref(e.target.dataset.pref, e.target.checked, e.target); });

/* ── Which view ── */
let lastHash = null;
function route() {
  const name = decodeURIComponent(location.hash.slice(1)) || document.body.dataset.start;
  const token = ++shown;
  clearInterval(timer);
  const [kind, ...rest] = name.split('-');
  const id = rest.join('-');
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const on = a.dataset.nav === { ride: 'rides', new: 'rides', topic: 'forum' }[kind] || a.dataset.nav === kind;
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (lastHash !== name) { window.scrollTo(0, 0); lastHash = name; }
  hero.onchange = null;
  if (kind === 'ride' && id) return rideView(token, id);
  if (kind === 'topic' && id) return topicView(token, id);
  if (kind === 'new') return newView();
  if (kind === 'flights') return flightsView(token);
  if (kind === 'alerts') return alertsView(token);
  if (kind === 'forum') return forumView(token);
  return ridesView(token);
}
window.addEventListener('hashchange', () => { closeBox(); route(); });

// Links in WhatsApp and email: /tagalong?cab=CPXXXXXX or ?cab=flights
const linked = new URLSearchParams(location.search).get('cab');
if (/^(CP[A-Z0-9]{4,10}|flights)$/.test(linked || '')) history.replaceState(null, '', `${location.pathname}#${linked === 'flights' ? linked : `ride-${linked}`}`);

plain();
view.innerHTML = loading;
try {
  [cfg, session] = await Promise.all([getConfig(), api('/api/session')]);
  drawWho();
  route();
} catch (e) {
  plain();
  view.innerHTML = `<div class="gh-card gh-stack"><h1>This page didn't load</h1>${note('bad', 'Check your connection', esc(e.message))}<div><a class="gh-btn" href="">Try again</a></div></div>`;
}
