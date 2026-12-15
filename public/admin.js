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

  function adminApi(path, options = {}) {
    return api(path, { ...options, headers: { 'x-admin-password': password || '' } });
  }

  function showDash(show) {
    $('#login').classList.toggle('hidden', show);
    $('#dash').classList.toggle('hidden', !show);
    $('#logout').classList.toggle('hidden', !show);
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
    err.classList.remove('show');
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
      renderDays();
      render();
      return true;
    } catch (e) {
      err.textContent = e.message;
      err.classList.add('show');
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
      list.innerHTML = '<div class="empty">No bookings match these filters.</div>';
      return;
    }
    list.innerHTML = bookings.map((b) => {
      const v = cfg?.vehicles[b.vehicle]?.label || b.vehicle;
      const isToday = b.travel_date === todayStr;
      return `
      <div class="card bk ${openIds.has(b.id) ? 'open' : ''}" data-id="${b.id}">
        <div class="bk-head" data-toggle>
          <div class="bk-date">${niceDate(b.travel_date, { day: 'numeric', month: 'short' })}${isToday ? ' · Today' : ''}<small>${niceTime(b.travel_time)}</small></div>
          <div class="bk-main"><b>${esc(b.route_label)}</b><span>${esc(b.name)} · ${esc(b.phone)} · ${esc(v)} · ${b.passengers} pax · ${esc(b.id)}</span></div>
          <div class="bk-tags">
            <span class="tag">${b.final_fare != null ? rupees(b.final_fare) : b.est_fare != null ? `~${rupees(b.est_fare)}` : 'Fare TBD'}${b.fare_basis === 'per_km' && cfg?.tollsExtra ? ' + tolls' : ''}</span>
            <span class="badge ${b.status}">${b.status}</span>
          </div>
        </div>
        <div class="bk-body">
          <div class="kv">
            <div><span>Booking ID</span>${esc(b.id)}</div>
            <div><span>Student</span>${esc(b.name)}${b.bits_id ? ` (${esc(b.bits_id)})` : ''}</div>
            <div><span>Phone</span><a href="tel:${esc(b.phone)}">${esc(b.phone)}</a></div>
            <div><span>Email</span>${esc(b.email || '–')}</div>
            <div><span>Pickup</span>${esc(b.pickup || '–')}</div>
            <div><span>Drop</span>${esc(b.dropoff || '–')}</div>
            ${b.distance_km ? `<div><span>Road distance</span>${b.distance_km} km</div>` : ''}
            <div><span>Booked at</span>${new Date(b.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</div>
            ${b.cancelled_by ? `<div><span>Cancelled by</span>${esc(b.cancelled_by)}</div>` : ''}
            ${b.notes ? `<div style="grid-column:1/-1"><span>Student notes</span>${esc(b.notes).replace(/\n/g, '<br>')}</div>` : ''}
          </div>
          <form class="edit" data-edit>
            <label>Status
              <select name="status">
                ${['pending', 'confirmed', 'completed', 'cancelled'].map((s) => `<option value="${s}" ${s === b.status ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}
              </select>
            </label>
            <label>Final fare (₹)<input name="final_fare" type="number" min="0" value="${b.final_fare ?? ''}" placeholder="${b.est_fare ?? ''}"></label>
            <label>Vehicle number<input name="vehicle_number" value="${esc(b.vehicle_number || '')}" placeholder="RJ18 CA 1234"></label>
            <label>Driver name<input name="driver_name" value="${esc(b.driver_name || '')}"></label>
            <label>Driver phone<input name="driver_phone" type="tel" value="${esc(b.driver_phone || '')}"></label>
            <label>Note to student <span style="font-weight:500">(shown on their page)</span><input name="admin_note" value="${esc(b.admin_note || '')}"></label>
            <div class="full btn-row" style="align-items:center">
              <button class="btn btn-navy btn-sm" type="submit">Save</button>
              <a class="btn btn-wa btn-sm" data-wa target="_blank" rel="noopener" href="#">WhatsApp confirmation</a>
              ${b.status !== 'cancelled' ? '<button class="btn btn-danger btn-sm" type="button" data-cancel>Cancel ride</button>' : ''}
              <span class="muted" data-saved style="font-size:13px"></span>
            </div>
          </form>
        </div>
      </div>`;
    }).join('');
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
      box.innerHTML = '<div class="empty" style="grid-column:1/-1">No upcoming rides yet.</div>';
      return;
    }
    box.innerHTML = dates.map((d) => {
      const need = pendingOn(d).length;
      const confirmed = upcoming.filter((b) => b.travel_date === d && b.status === 'confirmed').length;
      return `
        <div class="card day ${d === todayStr ? 'today' : ''} ${need ? '' : 'done'}">
          <div class="day-date">${dayLabel(d)}${d === todayStr ? '<small>TODAY</small>' : ''}</div>
          <div class="day-need">${need ? `${need} <span>ride${need === 1 ? '' : 's'} need${need === 1 ? 's' : ''} confirmation</span>` : 'All confirmed ✓'}</div>
          <div class="day-other">${confirmed} confirmed</div>
          ${blocked.some((x) => x.travel_date === d) ? '<span class="day-stopped">Bookings stopped</span>' : ''}
          <button class="btn ${need ? 'btn-navy' : 'btn-ghost'} btn-sm" type="button" data-day="${d}" ${need ? '' : 'disabled'}>Message for vendor</button>
        </div>`;
    }).join('');
    if (vendorDay) openVendor(vendorDay, true);
  }

  function openVendor(date, keepText = false) {
    const rides = pendingOn(date);
    if (!rides.length) { closeVendor(); return; }
    vendorDay = date;
    $('#vendor-bar').classList.remove('hidden');
    $('#sel-count').textContent = `${dayLabel(date)} · ${rides.length} ride${rides.length === 1 ? '' : 's'} to confirm`;
    if (!keepText) {
      $('#vb-text').value = [`Rides for ${dayLabel(date)} (${rides.length}):`, '', ...rides.map(vendorLine)].join('\n');
      $('#vb-msg').textContent = '';
    }
  }

  function closeVendor() {
    vendorDay = null;
    $('#vendor-bar').classList.add('hidden');
  }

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
      ? blocked.map((x) => `
          <div class="stop-item">
            <div><b>${esc(niceDate(x.travel_date, { weekday: 'long', day: 'numeric', month: 'long' }))}</b>${x.reason ? `<br><span>${esc(x.reason)}</span>` : ''}</div>
            <button class="btn btn-ghost btn-sm" type="button" data-resume="${esc(x.travel_date)}">Resume bookings</button>
          </div>`).join('')
      : '<div class="stop-none">Bookings are open on every day.</div>';
  }

  async function changeBlocked(method, body) {
    $('#stop-error').classList.remove('show');
    try {
      const data = await adminApi('/api/blocked', { method, body: JSON.stringify(body) });
      blocked = data.blocked;
      renderBlocked();
      renderDays();
      return true;
    } catch (e) {
      $('#stop-error').textContent = e.message;
      $('#stop-error').classList.add('show');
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
    $('#vb-msg').textContent = 'Copied ✓ Paste it in your chat with the vendor.';
  });

  $('#list').addEventListener('click', (e) => {
    const card = e.target.closest('.bk');
    if (!card) return;
    if (e.target.closest('[data-toggle]')) {
      card.classList.toggle('open');
      if (card.classList.contains('open')) openIds.add(card.dataset.id);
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
      if (again) again.textContent = 'Saved ✓';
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
      $('#dash-error').textContent = err.message;
      $('#dash-error').classList.add('show');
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
