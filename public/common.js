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

// "₹11/km Sedan · ₹12/km Ertiga"
function perKmSummary(cfg) {
  return Object.entries(cfg.perKmRates).map(([v, r]) => `₹${r}/km ${cfg.vehicles[v]?.label || v}`).join(' · ');
}
const tollsText = (cfg) => (cfg.tollsExtra ? ' + tolls' : '');

// Fare to show for a saved booking
function bookingFareText(b, cfg) {
  const fare = b.final_fare ?? b.est_fare;
  if (b.fare_basis === 'per_km') {
    return fare != null ? `${rupees(fare)}${tollsText(cfg)}` : `₹${cfg.perKmRates[b.vehicle]}/km${tollsText(cfg)}`;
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
