(async function () {
  let cfg = null;
  getConfig().then((c) => { cfg = c; }).catch(() => {});
  let password = null;
  try { password = sessionStorage.getItem('sc_admin'); } catch { /* ignore */ }
  let bookings = [];
  let todayStr = '';
  const openIds = new Set();
  let upcoming = [];   // upcoming uncancelled rides, for the per-day view
  let vendorDay = null; // date whose vendor message is open
  let blocked = [];     // days with bookings stopped
  let cancelledCount = 0;

  const filters = $('#filters');
  const STATUS = { pending: ['Waiting for our team', 'wait'], confirmed: ['Cab confirmed', 'ok'], completed: ['Done', ''], cancelled: ['Cancelled', 'off'] };
  const tag = (text, kind = '') => `<span class="gh-tag ${kind ? `gh-tag--${kind}` : ''}">${text}</span>`;
  const bad = (el, text) => { el.innerHTML = text ? note('bad', esc(text), '', 'role="alert"') : ''; };

  function adminApi(path, options = {}) {
    return api(path, { ...options, headers: { 'x-admin-password': password || '' } });
  }

  function showDash(show) {
    $('#login').hidden = show;
    $('#dash').hidden = !show;
    $('#logout').hidden = !show;
  }

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    password = $('#pw').value;
    const ok = await load(true);
    if (ok) {
      try { sessionStorage.setItem('sc_admin', password); } catch { /* ignore */ }
    }
  });

  $('#logout').addEventListener('click', (e) => {
    e.preventDefault();
    try { sessionStorage.removeItem('sc_admin'); } catch { /* ignore */ }
    password = null;
    showDash(false);
  });

  async function load(fromLogin = false) {
    const err = fromLogin ? $('#login-error') : $('#dash-error');
    bad(err);
    const p = new URLSearchParams();
    for (const [k, v] of new FormData(filters)) if (v) p.set(k, v);
    try {
      const data = await adminApi(`/api/admin?${p}`);
      bookings = data.bookings;
      upcoming = data.upcoming || [];
      todayStr = data.today;
      $('#s-uncancelled').textContent = data.counts.uncancelled;
      $('#s-pending').textContent = data.counts.pending;
      $('#s-today').textContent = data.counts.today;
      $('#s-upcoming').textContent = data.counts.upcoming;
      $('#s-completed').textContent = data.counts.completed;
      cancelledCount = data.counts.cancelled || 0;
      resetClearButton();
      showDash(true);
      loadBlocked();
      loadReports();
      loadAlerts();
      renderDays();
      render();
      return true;
    } catch (e) {
      bad(err, e.message);
      if (/password/i.test(e.message)) showDash(false);
      return false;
    }
  }


  function confirmMessage(b, form) {
    const v = cfg?.vehicles[b.vehicle]?.label || b.vehicle;
    const fare = form.final_fare.value || b.est_fare;
    return [
      `Hi ${b.name.split(' ')[0]}, your cab booking ${b.id} is confirmed ✅`,
      `${b.route_label}`,
      `${niceDate(b.travel_date)} at ${niceTime(b.travel_time)}`,
      `Pickup: ${b.pickup || ''}`,
      `${v}${form.vehicle_number.value ? ` (${form.vehicle_number.value.toUpperCase()})` : ''}`,
      form.driver_name.value ? `Driver: ${form.driver_name.value}${form.driver_phone.value ? `, ${form.driver_phone.value}` : ''}` : '',
      fare ? `Fare: ₹${fare}${b.fare_basis === 'per_km' && cfg?.tollsExtra ? ' + tolls' : ''}` : '',
      `Track it here: ${location.origin}/status?id=${b.id}`,
      `– Students' Connect`,
    ].filter(Boolean).join('\n');
  }

  function render() {
    $('#count').textContent = `${bookings.length} booking${bookings.length === 1 ? '' : 's'}`;
    const list = $('#list');
    if (!bookings.length) {
      list.innerHTML = '<div class="gh-card gh-empty"><h3>No bookings match</h3><p>Change the filters above, or clear them.</p></div>';
      return;
    }
    list.innerHTML = bookings.map((b) => {
      const v = cfg?.vehicles[b.vehicle]?.label || b.vehicle;
      const isToday = b.travel_date === todayStr;
      const fare = `${b.final_fare != null ? rupees(b.final_fare) : b.est_fare != null ? `About ${rupees(b.est_fare)}` : 'Fare not set'}${b.fare_basis === 'per_km' && cfg?.tollsExtra ? ' + tolls' : ''}`;
      const row = (k, val) => `<div><dt>${k}</dt><dd>${val}</dd></div>`, open = openIds.has(b.id);
      const box = (label, inner) => `<label class="gh-field"><span class="gh-lab">${label}</span>${inner}</label>`;
      return `
      <article class="gh-card bk ${open ? 'open' : ''}" data-id="${b.id}">
        <button type="button" class="bk-head" data-toggle aria-expanded="${open}">
          <span class="bk-when"><b>${niceDate(b.travel_date, { day: 'numeric', month: 'short' })}</b>${isToday ? 'Today, ' : ''}${niceTime(b.travel_time)}</span>
          <span><b>${esc(b.route_label.replace(' → ', ' to '))}</b><br><span class="gh-small gh-muted">${esc(b.name)}, ${esc(b.phone)}, ${esc(v)}, ${b.passengers} ${b.passengers === 1 ? 'person' : 'people'}, ${esc(b.id)}</span></span>
          <span class="bk-tags gh-row">${b.carpool_with ? tag('TagAlong', 'open') : ''}<b>${fare}</b>${tag(...STATUS[b.status])}</span>
        </button>
        <div class="bk-body">
          <dl class="gh-grid kv">
            ${row('Booking ID', esc(b.id))}${row('Student', `${esc(b.name)}${b.bits_id ? ` (${esc(b.bits_id)})` : ''}`)}${row('Phone', `<a href="tel:${esc(b.phone)}">${esc(b.phone)}</a>`)}${row('Email', esc(b.email || 'Not given'))}
            ${row('Pickup', esc(b.pickup || 'Not given'))}${row('Drop', esc(b.dropoff || 'Not given'))}${b.distance_km ? row('Road distance', `${b.distance_km} km`) : ''}
            ${row('Booked at', new Date(b.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))}${b.cancelled_by ? row('Cancelled by', esc(b.cancelled_by)) : ''}
          </dl>
          ${b.notes ? `<div class="gh-note"><div><b>From the student</b>${esc(b.notes).replace(/\n/g, '<br>')}</div></div>` : ''}
          ${b.carpool_with ? `<div class="gh-card gh-card--lav gh-stack" data-pool="${esc(b.carpool_with)}"><p>Loading the people in this cab…</p></div>` : ''}
          <form class="gh-stack" data-edit>
            <div class="gh-grid">
              ${box('Status', `<select class="gh-input" name="status">${Object.entries(STATUS).map(([s, [t]]) => `<option value="${s}" ${s === b.status ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}
              ${box('Final fare (₹)', `<input class="gh-input" name="final_fare" type="number" min="0" value="${b.final_fare ?? ''}" placeholder="${b.est_fare ?? ''}">`)}
              ${box('Number plate', `<input class="gh-input" name="vehicle_number" value="${esc(b.vehicle_number || '')}" placeholder="RJ18 CA 1234">`)}
              ${box('Driver name', `<input class="gh-input" name="driver_name" value="${esc(b.driver_name || '')}">`)}
              ${box('Driver phone', `<input class="gh-input" name="driver_phone" type="tel" value="${esc(b.driver_phone || '')}">`)}
              ${box('Note to student <span class="opt">(on their page)</span>', `<input class="gh-input" name="admin_note" value="${esc(b.admin_note || '')}">`)}
            </div>
            <div class="gh-row">
              <button class="gh-btn gh-btn--s" type="submit">Save</button>
              <a class="gh-btn gh-btn--s gh-btn--sun" data-wa target="_blank" rel="noopener" href="#">WhatsApp confirmation</a>
              ${b.status !== 'cancelled' ? '<button class="gh-btn gh-btn--s gh-btn--stopline" type="button" data-cancel>Cancel ride</button>' : ''}
              <span data-saved role="status"></span>
            </div>
          </form>
        </div>
      </article>`;
    }).join('');
    $$('.bk.open [data-pool]', list).forEach((el) => loadPool(el));
  }

  // ── Rides by day + vendor message ──
  const dayLabel = (d) => niceDate(d, { weekday: 'short', day: 'numeric', month: 'short' });

  // One line per ride: "at 5:30 AM, Sedan from Pilani to Delhi Airport (IGI)."
  function vendorLine(b) {
    const v = cfg?.vehicles[b.vehicle]?.label || b.vehicle;
    return `at ${niceTime(b.travel_time)}, ${v} from ${b.pickup || ''} to ${b.dropoff || ''}.`;
  }

  function pendingOn(date) {
    return upcoming.filter((b) => b.travel_date === date && b.status === 'pending');
  }

  function renderDays() {
    const box = $('#days');
    const dates = [...new Set(upcoming.map((b) => b.travel_date))];
    if (!dates.length) {
      box.innerHTML = '<div class="gh-card gh-empty"><h3>No rides coming up</h3></div>';
      return;
    }
    box.innerHTML = dates.map((d) => {
      const need = pendingOn(d).length;
      const confirmed = upcoming.filter((b) => b.travel_date === d && b.status === 'confirmed').length;
      return `<div class="gh-card gh-stack" style="gap:12px"><div class="gh-row"><h3>${dayLabel(d)}</h3>${d === todayStr ? tag('Today', 'wait') : ''}${blocked.some((x) => x.travel_date === d) ? tag('Bookings stopped', 'off') : ''}</div>
          <p>${need ? `<b>${need} ${need === 1 ? 'ride needs' : 'rides need'} confirming</b>` : 'All confirmed'}<br><span class="gh-small gh-muted">${confirmed} confirmed</span></p>
          ${need ? `<button class="gh-btn gh-btn--s gh-btn--sun" type="button" data-day="${d}">Message for vendor</button>` : ''}</div>`;
    }).join('');
    if (vendorDay) openVendor(vendorDay, true);
  }

  function openVendor(date, keepText = false) {
    const rides = pendingOn(date);
    if (!rides.length) { closeVendor(); return; }
    vendorDay = date;
    $('#vendor-bar').hidden = false;
    $('#sel-count').textContent = `${dayLabel(date)}, ${rides.length} ride${rides.length === 1 ? '' : 's'} to confirm`;
    if (!keepText) {
      $('#vb-text').value = [`Rides for ${dayLabel(date)} (${rides.length}):`, '', ...rides.map(vendorLine)].join('\n');
      $('#vb-msg').textContent = '';
    }
  }

  function closeVendor() {
    vendorDay = null;
    $('#vendor-bar').hidden = true;
  }

  // ── Shared cabs: who is in it, what each person owes, who has paid ──
  const pools = {};
  const team = (path, body) => adminApi(path, { method: 'POST', body: JSON.stringify(body) });
  async function loadPool(el, body = { team: 'details' }) {
    const id = el.dataset.pool;
    try { pools[id] = await team('/api/carpools', { ...body, id }); } catch (e) { bad(el, e.message); return; }
    drawPool(el, pools[id]);
  }
  const poolTime = (ms) => new Date(ms).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
  let hubNames = {};
  import('/hubs.js').then((m) => { hubNames = Object.fromEntries(m.HUBS.map((h) => [h.id, h.name])); $$('[data-pool]').forEach((el) => { if (pools[el.dataset.pool]) drawPool(el, pools[el.dataset.pool]); }); });
  function drawPool(el, p) {
    const place = (h) => hubNames[h] || h;
    const paid = p.riders.filter((r) => r.paid).reduce((t, r) => t + r.amount, 0);
    const stops = [...new Set(p.riders.map((r) => r.hub))];
    el.innerHTML = `<div class="gh-row"><h3 class="fill">${p.riders.length} ${p.riders.length === 1 ? 'student' : 'students'}, equal shares</h3>${p.womenOnly ? tag('Women only', 'women') : ''}<b>${rupees(paid)} of ${rupees(p.total)} collected</b></div>
      <div class="gh-list pool-table">${p.riders.map((r) => {
        const msg = `Hi ${r.name.split(' ')[0]}, about your shared cab ${p.id}: pickup ${place(r.hub)}, ${poolTime(r.at)}. Your share is ₹${r.amount}. – Students' Connect`;
        return `<div style="flex-wrap:wrap"><span class="gh-face ${r.host ? 'gh-face--host' : ''}" aria-hidden="true">${esc(r.name[0])}</span><div class="fill" style="flex-basis:200px"><b>${esc(r.name)}</b> ${r.host ? tag('Host', 'host') : ''}${r.leaving ? tag("Can't come, still owes", 'off') : ''}<div class="gh-small gh-muted">${esc(place(r.hub))}, ${poolTime(r.at)}${r.spot ? `, ${esc(r.spot)}` : ''}. ${r.seats} seat${r.seats > 1 ? 's' : ''}, ${r.bags} bag${r.bags === 1 ? '' : 's'}</div><a class="gh-small" href="${waLink(`91${r.phone}`, msg)}" target="_blank" rel="noopener">${esc(r.phone)} on WhatsApp</a></div>
          <b style="font-size:20px">${rupees(r.amount)}</b><label class="gh-check" style="align-items:center"><input type="checkbox" data-paid="${r.row}" ${r.paid ? 'checked' : ''}>Paid</label></div>`;
      }).join('')}</div>
      <div class="gh-grid" style="align-items:end"><label class="gh-field"><span class="gh-lab">Extra waiting or parking at</span><select class="gh-input" data-extra-hub>${stops.map((h) => `<option value="${h}">${esc(place(h))}${p.extras[h] ? ` (₹${p.extras[h]} now)` : ''}</option>`).join('')}</select></label>
        <label class="gh-field"><span class="gh-lab">Amount (₹)</span><input class="gh-input" type="number" min="0" data-extra-amount placeholder="0 removes it"></label><button class="gh-btn gh-btn--s gh-btn--white" style="min-height:52px" type="button" data-extra>Add to their share</button></div>
      <p class="gh-small gh-muted">Set the final fare below and everyone's share follows it. Extra waiting is paid only by the people picked up at that stop, on top of the final fare.</p>`;
  }
  $('#list').addEventListener('change', (e) => {
    if (e.target.dataset.paid) { const el = e.target.closest('[data-pool]'); loadPool(el, { team: 'paid', row: e.target.dataset.paid, paid: e.target.checked }); }
  });
  $('#list').addEventListener('click', (e) => {
    if (!e.target.closest('[data-extra]')) return;
    const el = e.target.closest('[data-pool]');
    loadPool(el, { team: 'extra', hub: $('[data-extra-hub]', el).value, amount: $('[data-extra-amount]', el).value });
  });

  // ── Alerts: is email and WhatsApp working? ──
  async function loadAlerts() {
    try {
      const a = await team('/api/alerts', { team: 'status' });
      const ch = (on, name, n) => (on ? `${name} is on, ${n} sent this week` : `${name} is not set up yet`);
      $('#alerts-state').textContent = `${ch(a.on.email, 'Email', a.week.email)}. ${ch(a.on.whatsapp, 'WhatsApp', a.week.whatsapp)}.${a.week.failed ? ` ${a.week.failed} failed. Latest: ${a.failures[0]?.why || ''}` : ''}${a.on.email && a.on.whatsapp ? '' : ' The README has the steps.'}`;
    } catch (e) { $('#alerts-state').textContent = e.message; }
  }
  $('#alerts-test').addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = $('#alerts-out');
    out.textContent = 'Sending…';
    try {
      const r = await team('/api/alerts', { team: 'test', email: $('#at-email').value, phone: $('#at-phone').value });
      out.textContent = Object.entries(r).map(([k, v]) => `${k === 'email' ? 'Email' : 'WhatsApp'}: ${v}`).join('. ') || 'Enter an email or a number first.';
    } catch (err) { out.textContent = err.message; }
  });

  // ── Reports from TagAlong and the forum ──
  async function loadReports(body = { team: 'reports' }) {
    try {
      const { reports } = await team('/api/forum', body);
      $('#reports-wrap').hidden = !reports.length;
      $('#reports').innerHTML = reports.map((r) => `<div class="gh-card gh-stack"><div><h3>${esc({ post: 'Forum post', reply: 'Forum reply', message: 'Cab chat message', carpool: 'Shared cab' }[r.kind])}</h3><p class="gh-small gh-muted">By ${esc(r.name || 'unknown')} (${esc(r.email || '')}), ${r.count} report${r.count > 1 ? 's' : ''}${r.hidden ? ', hidden now' : ''}</p></div><p class="body">${esc(r.text)}</p>${r.reasons.length ? `<p class="gh-small">Reasons: ${r.reasons.map(esc).join('. ')}</p>` : ''}
        <div class="gh-row" data-report="${esc(r.kind)}" data-id="${esc(r.id)}">${r.kind === 'carpool' ? '' : '<button class="gh-btn gh-btn--s gh-btn--sun" type="button" data-what="hide">Keep hidden</button>'}<button class="gh-btn gh-btn--s gh-btn--quiet" type="button" data-what="keep">Nothing wrong</button><button class="gh-btn gh-btn--s gh-btn--stopline" type="button" data-what="block">Block person</button></div></div>`).join('');
    } catch { /* shown on next refresh */ }
  }
  $('#reports').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-what]');
    if (!btn) return;
    if (btn.dataset.what === 'block' && !btn.dataset.armed) {
      btn.dataset.armed = '1'; btn.textContent = 'Tap again to block';
      setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = 'Block person'; } }, 4000);
      return;
    }
    const at = btn.closest('[data-report]').dataset;
    loadReports({ team: 'decide', kind: at.report, id: at.id, what: btn.dataset.what });
  });

  // ── Stop bookings for a day ──
  async function loadBlocked() {
    try {
      const data = await adminApi('/api/blocked');
      blocked = data.blocked;
      renderBlocked();
      renderDays();
    } catch { /* shown on next action */ }
  }

  function renderBlocked() {
    $('#stop-date').min = todayStr || '';
    $('#stop-list').innerHTML = blocked.length
      ? blocked.map((x) => `<div><div class="fill"><b>${esc(niceDate(x.travel_date, { weekday: 'long', day: 'numeric', month: 'long' }))}</b>${x.reason ? `<div class="gh-small gh-muted">${esc(x.reason)}</div>` : ''}</div><button class="gh-btn gh-btn--s gh-btn--quiet" type="button" data-resume="${esc(x.travel_date)}">Resume bookings</button></div>`).join('')
      : '<p class="gh-muted">Bookings are open on every day.</p>';
  }

  async function changeBlocked(method, body) {
    bad($('#stop-error'));
    try {
      const data = await adminApi('/api/blocked', { method, body: JSON.stringify(body) });
      blocked = data.blocked;
      renderBlocked();
      renderDays();
      return true;
    } catch (e) {
      bad($('#stop-error'), e.message);
      return false;
    }
  }

  $('#stop-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = await changeBlocked('POST', { date: $('#stop-date').value, reason: $('#stop-reason').value });
    if (ok) e.target.reset();
  });
  $('#stop-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-resume]');
    if (btn) changeBlocked('DELETE', { date: btn.dataset.resume });
  });

  $('#days').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-day]');
    if (btn) openVendor(btn.dataset.day);
  });
  $('#vb-clear').addEventListener('click', closeVendor);
  $('#vb-wa').addEventListener('click', (e) => {
    e.currentTarget.href = `https://wa.me/?text=${encodeURIComponent($('#vb-text').value)}`;
  });
  $('#vb-copy').addEventListener('click', async () => {
    const text = $('#vb-text').value;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      $('#vb-text').select();
      document.execCommand('copy');
    }
    $('#vb-msg').textContent = 'Copied. Paste it in your chat with the vendor.';
  });

  $('#list').addEventListener('click', (e) => {
    const card = e.target.closest('.bk');
    if (!card) return;
    if (e.target.closest('[data-toggle]')) {
      card.classList.toggle('open');
      card.querySelector('[data-toggle]').setAttribute('aria-expanded', card.classList.contains('open'));
      if (card.classList.contains('open')) { openIds.add(card.dataset.id); const pool = card.querySelector('[data-pool]'); if (pool) loadPool(pool); }
      else openIds.delete(card.dataset.id);
    }
    const cancelBtn = e.target.closest('[data-cancel]');
    if (cancelBtn) {
      // First tap asks, second tap cancels
      if (!cancelBtn.dataset.armed) {
        cancelBtn.dataset.armed = '1';
        cancelBtn.textContent = 'Tap again to cancel';
        setTimeout(() => { if (cancelBtn.isConnected) { delete cancelBtn.dataset.armed; cancelBtn.textContent = 'Cancel ride'; } }, 4000);
        return;
      }
      cancelRide(card.dataset.id, cancelBtn);
      return;
    }
    const wa = e.target.closest('[data-wa]');
    if (wa) {
      const b = bookings.find((x) => x.id === card.dataset.id);
      const form = card.querySelector('[data-edit]');
      wa.href = waLink(`91${b.phone}`, confirmMessage(b, form.elements));
    }
  });

  $('#list').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const card = form.closest('.bk');
    const saved = form.querySelector('[data-saved]');
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    saved.textContent = 'Saving…';
    try {
      const body = Object.fromEntries(new FormData(form));
      body.id = card.dataset.id;
      const { booking } = await adminApi('/api/admin', { method: 'PATCH', body: JSON.stringify(body) });
      const i = bookings.findIndex((x) => x.id === booking.id);
      bookings[i] = booking;
      openIds.add(booking.id);
      await load();
      const again = document.querySelector(`.bk[data-id="${booking.id}"] [data-saved]`);
      if (again) again.textContent = 'Saved.';
    } catch (err) {
      saved.textContent = err.message;
      btn.disabled = false;
    }
  });

  async function cancelRide(id, btn) {
    const b = bookings.find((x) => x.id === id);
    btn.disabled = true;
    btn.textContent = 'Cancelling…';
    try {
      await adminApi('/api/admin', {
        method: 'PATCH',
        body: JSON.stringify({
          id, status: 'cancelled', final_fare: b.final_fare ?? '', driver_name: b.driver_name || '',
          driver_phone: b.driver_phone || '', vehicle_number: b.vehicle_number || '', admin_note: b.admin_note || '',
        }),
      });
      await load();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = err.message;
    }
  }

  // ── Clear cancelled rides from this page ──
  function resetClearButton() {
    const btn = $('#clear-cancelled');
    delete btn.dataset.armed;
    btn.disabled = cancelledCount === 0;
    btn.textContent = cancelledCount ? `Clear cancelled (${cancelledCount})` : 'Clear cancelled';
  }
  $('#clear-cancelled').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (!btn.dataset.armed) {
      btn.dataset.armed = '1';
      btn.textContent = `Remove ${cancelledCount} cancelled? Tap to confirm`;
      setTimeout(() => { if (btn.dataset.armed) resetClearButton(); }, 4000);
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Clearing…';
    try {
      await adminApi('/api/admin', { method: 'POST', body: JSON.stringify({ action: 'clear_cancelled' }) });
    } catch (err) {
      bad($('#dash-error'), err.message);
    }
    await load();
  });

  let t;
  filters.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 300); });
  $('#clear').addEventListener('click', () => { filters.reset(); load(); });
  $('#reload').addEventListener('click', () => load());

  $('#export').addEventListener('click', () => {
    const cols = ['id', 'status', 'travel_date', 'travel_time', 'route_label', 'pickup', 'dropoff', 'vehicle', 'passengers', 'name', 'bits_id', 'phone', 'email', 'est_fare', 'final_fare', 'driver_name', 'driver_phone', 'vehicle_number', 'notes', 'admin_note', 'created_at'];
    const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.join(','), ...bookings.map((b) => cols.map((c) => csvCell(b[c])).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `cab-bookings-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  });

  // Keep the list fresh while the page is open (skips while a booking is being edited)
  setInterval(() => {
    if (password && !document.hidden && openIds.size === 0 && !vendorDay) load();
  }, 60_000);

  if (password) load(true);
})();
