// Shared helpers for all pages
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const rupees = (n) => (n == null ? 'On request' : `₹${Number(n).toLocaleString('en-IN')}`);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function niceDate(iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { ...opts, timeZone: 'UTC' });
}

function niceTime(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ampm}`;
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// "₹12/km", or "₹200 + ₹12/km" if a base fare is set
const perKmText = (cfg, v) => `${cfg.baseFare ? `₹${cfg.baseFare} + ` : ''}₹${cfg.perKmRates[v]}/km`;
// "₹12/km Sedan · ₹13/km Ertiga"
function perKmSummary(cfg) {
  return Object.entries(cfg.perKmRates).map(([v]) => `${perKmText(cfg, v)} ${cfg.vehicles[v]?.label || v}`).join(' · ');
}
const tollsText = (cfg) => (cfg.tollsExtra ? ' + tolls' : '');

// Fare to show for a saved booking
function bookingFareText(b, cfg) {
  const fare = b.final_fare ?? b.est_fare;
  if (b.fare_basis === 'per_km') {
    return fare != null ? `${rupees(fare)}${tollsText(cfg)}` : 'Confirmed on WhatsApp';
  }
  return fare != null ? rupees(fare) : 'On request';
}

let _config;
function getConfig() {
  if (!_config) _config = api('/api/config');
  return _config;
}

function waLink(phone, text) {
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

// Small storage helpers (storage can be blocked in some browsers)
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};

// ── Golden Hour page pieces, shared by every page ──
const PATHS = {
  car: '<path d="M3 16v-3l2.500-1L8 7.500h7.500L19 12l2 1v3z"/><circle cx="7.500" cy="16.500" r="1.800"/><circle cx="16.500" cy="16.500" r="1.800"/>',
  plane: '<path d="M3 13l4-1 5-8h2l-2 7 6-1 2-2h1.500l-1 5 1 5H20l-2-2-6-1 2 7h-2l-5-8-4-1z" fill="currentColor"/>',
  chat: '<path d="M4 5h16v11H11l-4 4v-4H4z"/>',
  day: '<rect x="4" y="5.500" width="16" height="15" rx="2"/><path d="M4 10.500h16M8.500 3v4M15.500 3v4"/>',
  bell: '<path d="M5 17h14l-2-3V10a5 5 0 0 0-10 0v4zM10 20h4"/>',
  up: '<path d="M6 14l6-6 6 6"/>', back: '<path d="M14 5l-7 7 7 7"/>', next: '<path d="M10 5l7 7-7 7"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5.500l3.500 2"/>', ok: '<path d="M5 13l5 5 9-11"/>', bad: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500v5.500M12 16.500v.1"/>',
  phone: '<path d="M6 4h3.500l1.500 4.500-2 1.500a11 11 0 0 0 5 5l1.500-2 4.500 1.500V18a2 2 0 0 1-2 2A14.500 14.500 0 0 1 4 6a2 2 0 0 1 2-2z"/>',
};
const icon = (name, size = 24) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;

/** A line of news: bold says what happened, the next line says what to do. kind: '', 'wait', 'ok' or 'bad'. */
const note = (kind, title, text = '', more = '') => `<div class="gh-note ${kind ? `gh-note--${kind}` : ''}" ${more}>${icon({ wait: 'clock', ok: 'ok', bad: 'bad' }[kind] || 'car')}<div>${title ? `<b>${title}</b>` : ''}${text}</div></div>`;
/** What to show while something loads. */
const loading = '<div class="gh-card gh-stack" role="status" aria-label="Loading"><span class="gh-sk" style="width:42%;height:26px"></span><span class="gh-sk" style="width:80%;height:18px"></span><span class="gh-sk" style="width:56%;height:14px"></span></div>';

/** Two or more buttons where one is on. The answer sits in a hidden field, so forms read it like any other. */
const choice = (name, options, value, { cls = 'gh-seg', label = '', item = '', id = '' } = {}) => `<div class="${cls}" role="group" ${label ? `aria-label="${label}"` : ''} data-choice><input type="hidden" name="${name}" ${id ? `id="${id}"` : ''} value="${esc(value)}">${options.map(([v, html]) => `<button type="button" class="${item}" data-value="${esc(v)}" aria-pressed="${String(v) === String(value)}">${html}</button>`).join('')}</div>`;
/** Plus and minus for seats and bags. */
const stepper = (name, label, value, min, max, id = '') => `<div class="gh-step" data-step="${label}"><div class="gh-lab fill">${label}</div><input type="hidden" name="${name}" ${id ? `id="${id}"` : ''} value="${value}" data-min="${min}" data-max="${max}"><button type="button" class="gh-round gh-round--s" data-by="-1" aria-label="Fewer: ${label}">&minus;</button><output>${value}</output><button type="button" class="gh-round gh-round--s gh-round--sun" data-by="1" aria-label="More: ${label}">+</button></div>`;
/** Put a value into a choice or stepper from code. */
function setValue(input, value) {
  input.value = value;
  const box = input.parentElement;
  if (box.hasAttribute('data-choice')) $$('[data-value]', box).forEach((b) => b.setAttribute('aria-pressed', b.dataset.value === String(value)));
  else if (box.dataset.step) $('output', box).textContent = value;
}
document.addEventListener('click', (e) => {
  const pick = e.target.closest('[data-choice] > [data-value]'), by = e.target.closest('[data-step] > [data-by]');
  if (!pick && !by) return;
  const input = $('input', (pick || by).parentElement);
  const v = pick ? pick.dataset.value : Math.min(Number(input.dataset.max), Math.max(Number(input.dataset.min), Number(input.value) + Number(by.dataset.by)));
  if (String(v) === input.value) return;
  setValue(input, v);
  input.dispatchEvent(new Event('change', { bubbles: true }));
});

const nowIST = (ms) => { const t = new Date(ms + 5.5 * 3600e3).toISOString(); return { date: t.slice(0, 10), time: t.slice(11, 16) }; };
const addDay = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const hours = (hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); return (h || 0) + (m || 0) / 60; };
/**
 * Pick a day, then slide the sun to a time. Fields: date and time. The page's sky follows the sun.
 * Days that are closed, or too soon for our team, can't be pressed.
 */
function dayAndSun(box, cfg, { date = '', time = '06:30', timeLabel = 'Slide the sun', form = '' } = {}) {
  const first = nowIST(Date.now() + cfg.minNoticeHours * 3600e3).date, closed = new Map((cfg.blockedDates || []).map((x) => [x.travel_date, x.reason]));
  const days = Array.from({ length: 11 }, (_, i) => addDay(first, i)), tie = form ? `form="${form}"` : '';
  const far = date && !days.includes(date);
  box.innerHTML = `<div class="gh-row"><span class="gh-lab fill">Pick a day</span><b data-day-name></b></div>
    <div class="gh-days">${days.map((d) => { const shut = closed.has(d); return `<button type="button" class="gh-day" data-date="${d}" aria-pressed="false" ${shut ? 'disabled' : ''} aria-label="${niceDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}${shut ? ', no cabs' : ''}">${niceDate(d, d.endsWith('-01') ? { month: 'short' } : { weekday: 'short' })}<b>${Number(d.slice(8))}</b></button>`; }).join('')}<button type="button" class="gh-day" data-later aria-pressed="${Boolean(far)}">Later<b aria-hidden="true">…</b></button></div>
    <div class="gh-field" data-far ${far ? '' : 'hidden'}><label for="pick-date">Another day</label><input class="gh-input" type="date" name="date" id="pick-date" ${tie} min="${first}" max="${cfg.maxDate}" value="${esc(date)}"></div>
    <div class="gh-row"><label class="gh-lab fill" for="pick-time">${timeLabel}</label><input class="gh-input timebox" type="time" name="time" id="pick-time" ${tie} value="${esc(time)}"></div>
    <input class="gh-sun" type="range" min="0" max="23.75" step="0.25" aria-label="${timeLabel}">
    <p class="gh-hint" data-soon>Our team needs ${cfg.minNoticeHours} hours, so the earliest is ${(() => { const e = nowIST(Date.now() + cfg.minNoticeHours * 3600e3); return `${niceTime(e.time)}, ${niceDate(e.date)}`; })()}.</p>`;
  const d = $('#pick-date', box), t = $('#pick-time', box), sun = $('.gh-sun', box);
  const draw = () => {
    $$('[data-date]', box).forEach((b) => b.setAttribute('aria-pressed', b.dataset.date === d.value));
    $('[data-day-name]', box).textContent = d.value ? niceDate(d.value, { weekday: 'short', day: 'numeric', month: 'short' }) : '';
    if (t.value) { sun.value = hours(t.value); sun.setAttribute('aria-valuetext', niceTime(t.value)); $('#scene')?.setAttribute('time', hours(t.value)); }
  };
  box.onclick = (e) => {
    const b = e.target.closest('.gh-day');
    if (!b) return;
    if (b.dataset.date) { d.value = b.dataset.date; $('[data-far]', box).hidden = true; $('[data-later]', box).setAttribute('aria-pressed', 'false'); d.dispatchEvent(new Event('change', { bubbles: true })); } else { $('[data-far]', box).hidden = false; b.setAttribute('aria-pressed', 'true'); d.focus(); }
  };
  sun.oninput = () => { const v = Number(sun.value); t.value = `${String(Math.floor(v)).padStart(2, '0')}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}`; t.dispatchEvent(new Event('change', { bubbles: true })); };
  d.addEventListener('change', draw); t.addEventListener('change', draw);
  draw();
  const earliest = () => nowIST(Date.now() + cfg.minNoticeHours * 3600e3);
  const tooSoon = () => { const e = earliest(); return Boolean(d.value && t.value) && `${d.value}T${t.value}` < `${e.date}T${e.time}`; };
  return {
    tooSoon,
    /** What is wrong with the day and time, if anything. */
    problem() {
      if (!d.value) return 'Pick a day.';
      if (closed.has(d.value)) return `No cabs on ${niceDate(d.value)}.${closed.get(d.value) ? ` ${closed.get(d.value)}` : ''} Pick another day.`;
      if (!t.value) return 'Pick a time.';
      const e = earliest();
      if (tooSoon()) return `Our team needs ${cfg.minNoticeHours} hours. The earliest is ${niceTime(e.time)}, ${niceDate(e.date)}.`;
      return d.value > cfg.maxDate ? `You can book up to ${cfg.maxDaysAhead} days ahead.` : '';
    },
    get date() { return d.value; }, get time() { return t.value; },
  };
}

/** Steps showing the share falling as seats fill. on = the step you're on. */
const shareFall = (total, steps, { mine = 1, on = 0 } = {}) => `<ul class="gh-fall" aria-label="Your share for each number of people">${steps.map((n) => `<li style="--h:${Math.round(84 * mine / n) + 6}" ${n === on ? 'aria-current="true"' : ''}>${rupees(Math.round((total * mine) / n))}<i></i><span>${n}</span></li>`).join('')}</ul>`;

// Header, footer and phone tabs
(function shell() {
  const page = document.body.dataset.page, mark = (k) => (k === page ? 'aria-current="page"' : '');
  const top = $('#top'), foot = $('#foot'), tabs = $('#tabs');
  const links = [['rides', '/tagalong#rides', 'TagAlong', 'car'], ['flights', '/tagalong#flights', 'Flight match', 'plane'], ['forum', '/forum#forum', 'Forum', 'chat'], ['book', '/', 'Book a cab', 'day']];
  if (top) {
    top.innerHTML = `<a class="gh-logo" href="/" aria-label="Students' Connect Cabs, home"><img src="/mark.png" alt=""><span>Students' Connect Cabs</span></a>
      <nav class="gh-nav" aria-label="Main">${links.map(([k, href, name]) => `<a href="${href}" data-nav="${k}" ${mark(k)}>${name}</a>`).join('')}<a href="/tagalong#alerts" data-nav="alerts">Alerts <span class="gh-count" data-count hidden></span></a></nav>
      <a class="gh-bell" href="/tagalong#alerts" aria-label="Alerts">${icon('bell')}<span class="gh-count" data-count hidden></span></a>
      ${page === 'app' ? '<button class="gh-me" id="who" type="button" hidden></button>' : `<a class="gh-btn gh-btn--white gh-btn--s" href="/status" ${mark('status')}>My booking</a>`}`;
  }
  if (tabs) tabs.innerHTML = links.map(([k, href, name, pic]) => `<a href="${href}" data-nav="${k}" ${mark(k)}>${icon(pic, 23)}${{ flights: 'Flights', book: 'Book' }[k] || name}</a>`).join('');
  if (foot) {
    foot.innerHTML = `<div class="gh-wrap"><span class="gh-chip"><img src="/logo.png" alt="Students' Connect" width="104" height="72"></span>
      <div class="gh-stack s"><p>Cabs for BITS Pilani, run by students. <a data-wa-group href="#" target="_blank" rel="noopener">Join our WhatsApp group</a> or message <span data-contacts></span>.</p>
      <p class="gh-small">Road distances © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></p></div>
      <p class="gh-row links"><a href="/status">My booking</a><a href="/#fares">Fares</a><a href="/privacy">Privacy</a></p></div>`;
  }
})();
function showCount(n) {
  $$('[data-count]').forEach((el) => { el.hidden = !n; el.textContent = n; });
  $('.gh-bell')?.setAttribute('aria-label', n ? `Alerts, ${n} unread` : 'Alerts');
}

// Fill footer / contact bits present on every page
getConfig().then((c) => {
  $$('[data-wa-group]').forEach((a) => (a.href = c.whatsappGroup));
  const fmtPhone = (p) => `+${p.slice(0, 2)} ${p.slice(2, 7)} ${p.slice(7)}`;
  const people = c.contacts?.length ? c.contacts : [{ name: c.contactName, phone: c.contactPhone }];
  $$('[data-contacts]').forEach((el) => {
    el.innerHTML = people
      .map((p) => `${esc(p.name)}: <a href="https://wa.me/${esc(p.phone)}" target="_blank" rel="noopener">${fmtPhone(p.phone)}</a>`)
      .join(' or ');
  });
}).catch(() => {});
