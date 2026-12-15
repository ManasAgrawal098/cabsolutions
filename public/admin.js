(async function () {
  let cfg = null;
  getConfig().then((c) => { cfg = c; }).catch(() => {});
  let password = null;
  try { password = sessionStorage.getItem('sc_admin'); } catch { /* ignore */ }
  let bookings = [];
  let todayStr = '';
  const openIds = new Set();
  const selected = new Set(); // ride IDs ticked for the vendor message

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
      todayStr = data.today;
      $('#s-uncancelled').textContent = data.counts.uncancelled;
      $('#s-pending').textContent = data.counts.pending;
      $('#s-today').textContent = data.counts.today;
      $('#s-upcoming').textContent = data.counts.upcoming;
      $('#s-completed').textContent = data.counts.completed;
      showDash(true);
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
      <div class="card bk ${openIds.has(b.id) ? 'open' : ''} ${selected.has(b.id) ? 'picked' : ''}" data-id="${b.id}">
        <div class="bk-head" data-toggle>
          <label class="bk-pick" title="Select for vendor message"><input type="checkbox" data-pick ${selected.has(b.id) ? 'checked' : ''} aria-label="Select ride ${esc(b.id)}"></label>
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
              <span class="muted" data-saved style="font-size:13px"></span>
            </div>
          </form>
        </div>
      </div>`;
    }).join('');
    syncSelectAll();
  }

  // ── Vendor message ──
  // One line per ride: "at 5:30 AM, Sedan from Pilani to Delhi Airport (IGI)."
  function vendorLine(b) {
    const v = cfg?.vehicles[b.vehicle]?.label || b.vehicle;
    return `at ${niceTime(b.travel_time)}, ${v} from ${b.pickup || ''} to ${b.dropoff || ''}.`;
  }

  function vendorText() {
    const rides = bookings.filter((b) => selected.has(b.id));
    const dates = [...new Set(rides.map((b) => b.travel_date))];
    if (dates.length <= 1) return rides.map(vendorLine).join('\n');
    // Rides on different days: add the date above each day's rides
    return dates
      .map((d) => `${niceDate(d, { weekday: 'short', day: 'numeric', month: 'short' })}\n${rides.filter((b) => b.travel_date === d).map(vendorLine).join('\n')}`)
      .join('\n\n');
  }

  function syncSelectAll() {
    for (const id of [...selected]) if (!bookings.some((b) => b.id === id)) selected.delete(id);
    const pickable = bookings.filter((b) => b.status !== 'cancelled');
    const box = $('#select-all');
    box.checked = pickable.length > 0 && pickable.every((b) => selected.has(b.id));
    box.indeterminate = !box.checked && pickable.some((b) => selected.has(b.id));
    updateVendorBar();
  }

  function updateVendorBar() {
    const n = selected.size;
    $('#vendor-bar').classList.toggle('hidden', n === 0);
    $('#sel-count').textContent = `${n} ride${n === 1 ? '' : 's'} selected`;
    $('#vb-text').value = vendorText();
    $('#vb-msg').textContent = '';
  }

  $('#select-all').addEventListener('change', (e) => {
    for (const b of bookings) if (b.status !== 'cancelled') e.target.checked ? selected.add(b.id) : selected.delete(b.id);
    render();
  });
  $('#vb-clear').addEventListener('click', () => { selected.clear(); render(); });
  $('#vb-wa').addEventListener('click', (e) => {
    e.currentTarget.href = `https://wa.me/?text=${encodeURIComponent($('#vb-text').value)}`;
  });
  $('#vb-copy').addEventListener('click', async () => {
    const text = $('#vb-text').value;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = $('#vb-text');
      ta.select();
      document.execCommand('copy');
    }
    $('#vb-msg').textContent = 'Copied ✓ Paste it in your chat with the vendor.';
  });

  $('#list').addEventListener('click', (e) => {
    const card = e.target.closest('.bk');
    if (!card) return;
    const pick = e.target.closest('.bk-pick');
    if (pick) {
      if (e.target.matches('[data-pick]')) {
        const id = card.dataset.id;
        e.target.checked ? selected.add(id) : selected.delete(id);
        card.classList.toggle('picked', e.target.checked);
        syncSelectAll();
      }
      return; // ticking a ride doesn't open it
    }
    if (e.target.closest('[data-toggle]')) {
      card.classList.toggle('open');
      if (card.classList.contains('open')) openIds.add(card.dataset.id);
      else openIds.delete(card.dataset.id);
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
    if (password && !document.hidden && openIds.size === 0) load();
  }, 60_000);

  if (password) load(true);
})();
