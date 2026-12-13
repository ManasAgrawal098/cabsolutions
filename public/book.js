(async function () {
  const form = $('#booking-form');
  const routeSel = $('#routeId');
  const errBox = $('#form-error');
  let cfg;
  let joining = null; // carpool ride being joined

  try {
    cfg = await getConfig();
  } catch (e) {
    errBox.textContent = 'Could not load fares. Please refresh the page.';
    errBox.classList.add('show');
    return;
  }

  // Fares table
  $('#fares-table tbody').innerHTML = cfg.routes
    .map((r) => `<tr><td>${esc(r.label)}</td>
      <td class="num">${r.sedan == null ? '<span class="na">On request</span>' : rupees(r.sedan)}</td>
      <td class="num">${r.ertiga == null ? '<span class="na">On request</span>' : rupees(r.ertiga)}</td></tr>`)
    .join('');
  $('#perkm-rate').textContent = `₹${cfg.perKmRate} / km`;

  // Route dropdown
  routeSel.innerHTML =
    '<option value="">Choose where you are going</option>' +
    cfg.routes.map((r) => `<option value="${r.id}">${esc(r.label)}</option>`).join('') +
    `<option value="${cfg.otherRouteId}">Other destination (₹${cfg.perKmRate}/km)</option>`;

  // Vehicle cards
  $('#vehicle-pick').innerHTML = Object.entries(cfg.vehicles)
    .map(([key, v], i) => `
      <div>
        <input type="radio" name="vehicle" id="v-${key}" value="${key}" ${i === 0 ? 'checked' : ''}>
        <label for="v-${key}">
          <div class="v-name">${esc(v.label)}</div>
          <div class="v-meta">${esc(v.seatsLabel)} · up to ${v.maxPassengers} passengers</div>
          <div class="v-price" id="vp-${key}">—</div>
        </label>
      </div>`)
    .join('');

  const dateInput = $('#travelDate');
  dateInput.min = cfg.minDate;
  dateInput.max = cfg.maxDate;

  // Remember details from last time
  const saved = store.get('sc_student');
  if (saved) for (const k of ['name', 'bitsId', 'phone', 'email']) if (saved[k]) form.elements[k].value = saved[k];

  const vehicle = () => form.elements.vehicle.value;

  function update() {
    const routeId = routeSel.value;
    const isOther = routeId === cfg.otherRouteId;
    $('#other-fields').classList.toggle('hidden', !isOther);
    const route = cfg.routes.find((r) => r.id === routeId);

    // Vehicle prices + availability
    for (const key of Object.keys(cfg.vehicles)) {
      const el = $(`#vp-${key}`);
      const input = $(`#v-${key}`);
      if (isOther) { el.textContent = `₹${cfg.perKmRate}/km`; input.disabled = false; }
      else if (route) {
        el.textContent = route[key] == null ? 'On request' : rupees(route[key]);
        input.disabled = false;
      } else { el.textContent = '—'; input.disabled = false; }
    }

    const max = cfg.vehicles[vehicle()]?.maxPassengers || 4;
    const pax = $('#passengers');
    pax.max = max;
    if (Number(pax.value) > max) pax.value = max;

    // Fare
    let amt = '—', note = 'Choose a route and vehicle';
    if (isOther) {
      const km = Number($('#distanceKm').value);
      amt = km > 0 ? `≈ ${rupees(Math.round(km * cfg.perKmRate))}` : `₹${cfg.perKmRate}/km`;
      note = 'Final fare is based on actual distance';
    } else if (route) {
      const f = route[vehicle()];
      amt = rupees(f);
      note = f == null ? 'We will share the fare when we confirm' : 'Fixed fare for the whole cab';
    }
    if (joining) note = 'Shared ride: your share is confirmed by our team';
    $('#fare-amt').textContent = amt;
    $('#fare-note').textContent = note;
  }

  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();

  // ── Carpool board ──
  async function loadRides() {
    const box = $('#rides');
    try {
      const { rides } = await api('/api/carpool');
      if (!rides.length) {
        box.innerHTML = '<div class="empty" style="grid-column:1/-1">No open carpools right now. Tick “open to carpooling” when you book and yours will show up here.</div>';
        return;
      }
      box.innerHTML = rides.map((r) => `
        <div class="card ride">
          <div class="r-route">${esc(r.route_label)}</div>
          <div class="r-when">${niceDate(r.travel_date)} · ${niceTime(r.travel_time)} · ${esc(cfg.vehicles[r.vehicle]?.label || r.vehicle)}</div>
          <div class="seats" title="${r.seats_free} of ${r.capacity} seats free">
            ${Array.from({ length: r.capacity }, (_, i) => `<span class="seat ${i >= r.seats_taken ? 'free' : ''}"></span>`).join('')}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <span class="muted" style="font-size:13px">${r.seats_free} seat${r.seats_free === 1 ? '' : 's'} free</span>
            <button class="btn btn-navy btn-sm" data-join='${esc(JSON.stringify(r))}'>Join ride</button>
          </div>
        </div>`).join('');
    } catch (e) {
      box.innerHTML = `<div class="empty" style="grid-column:1/-1">${esc(e.message)}</div>`;
    }
  }
  loadRides();

  $('#rides').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-join]');
    if (!btn) return;
    const r = JSON.parse(btn.dataset.join);
    joining = r;
    if (cfg.routes.some((x) => x.id === r.route_id)) routeSel.value = r.route_id;
    else {
      routeSel.value = cfg.otherRouteId;
      const [from, to] = r.route_label.split(' → ');
      $('#pickup').value = from || '';
      $('#dropoff').value = to || '';
    }
    dateInput.value = r.travel_date;
    $('#travelTime').value = r.travel_time;
    const vInput = $(`#v-${r.vehicle}`);
    if (vInput) vInput.checked = true;
    $('#passengers').max = r.seats_free;
    $('#passengers').value = 1;
    for (const el of [routeSel, dateInput, $('#travelTime')]) el.disabled = true;
    $$('input[name=vehicle]').forEach((i) => (i.disabled = true));
    $('#carpool-wrap').classList.add('hidden');
    $('#join-text').textContent = `Joining ride ${r.id}: ${niceDate(r.travel_date)}, ${niceTime(r.travel_time)}`;
    $('#join-banner').classList.add('show');
    update();
    $('#book').scrollIntoView({ behavior: 'smooth' });
  });

  function leaveJoin() {
    joining = null;
    for (const el of [routeSel, dateInput, $('#travelTime')]) el.disabled = false;
    $$('input[name=vehicle]').forEach((i) => (i.disabled = false));
    $('#passengers').removeAttribute('max');
    $('#carpool-wrap').classList.remove('hidden');
    $('#join-banner').classList.remove('show');
    update();
  }
  $('#join-cancel').addEventListener('click', leaveJoin);

  // ── Submit ──
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.remove('show');
    const f = form.elements;
    const routeId = routeSel.value;
    const isOther = routeId === cfg.otherRouteId;
    const route = cfg.routes.find((r) => r.id === routeId);

    const fail = (msg, el) => {
      errBox.textContent = msg;
      errBox.classList.add('show');
      if (el) el.focus();
    };
    if (!routeId) return fail('Please choose a route.', routeSel);
    if (isOther && (!f.pickup.value.trim() || !f.dropoff.value.trim())) return fail('Please enter pickup and drop locations.', f.pickup);
    if (!f.travelDate.value) return fail('Please choose a date.', f.travelDate);
    if (!f.travelTime.value) return fail('Please choose a pickup time.', f.travelTime);
    if (f.name.value.trim().length < 2) return fail('Please enter your name.', f.name);
    if (f.phone.value.replace(/\D/g, '').length < 10) return fail('Please enter your 10-digit WhatsApp number.', f.phone);

    const pickupNote = f.pickupNote.value.trim();
    let pickup = isOther ? f.pickup.value.trim() : route.from;
    let notes = f.notes.value.trim();
    if (pickupNote) {
      if (isOther) notes = `Pickup details: ${pickupNote}${notes ? `\n${notes}` : ''}`;
      else pickup = `${route.from} – ${pickupNote}`;
    }

    const payload = {
      routeId,
      pickup,
      dropoff: isOther ? f.dropoff.value.trim() : route.to,
      distanceKm: isOther ? f.distanceKm.value : null,
      travelDate: f.travelDate.value,
      travelTime: f.travelTime.value,
      vehicle: vehicle(),
      passengers: f.passengers.value,
      carpool: f.carpool.checked,
      carpoolWith: joining ? joining.id : null,
      name: f.name.value.trim(),
      bitsId: f.bitsId.value.trim(),
      phone: f.phone.value.trim(),
      email: f.email.value.trim(),
      notes,
      website: f.website.value,
    };

    const btn = $('#submit-btn');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Booking…';
    try {
      const { booking } = await api('/api/bookings', { method: 'POST', body: JSON.stringify(payload) });
      store.set('sc_student', { name: payload.name, bitsId: payload.bitsId, phone: payload.phone, email: payload.email });
      store.set('sc_last', { id: booking.id, phone: booking.phone });
      showSuccess(booking);
    } catch (err) {
      fail(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Request booking';
    }
  });

  function showSuccess(b) {
    const v = cfg.vehicles[b.vehicle];
    const fareText = b.carpool_with ? 'Shared, confirmed by our team' : b.est_fare != null ? rupees(b.est_fare) : b.fare_basis === 'per_km' ? `₹${cfg.perKmRate}/km` : 'On request';
    const msg = [
      `Hi! I just booked a cab on the Students' Connect site.`,
      `Booking ID: ${b.id}`,
      `${b.route_label}`,
      `${niceDate(b.travel_date)} at ${niceTime(b.travel_time)}`,
      `${v.label}, ${b.passengers} passenger${b.passengers > 1 ? 's' : ''}`,
      `Name: ${b.name}`,
    ].join('\n');

    form.classList.add('hidden');
    $('#join-banner').classList.remove('show');
    const s = $('#success');
    s.classList.remove('hidden');
    s.innerHTML = `
      <div class="tick">✓</div>
      <h2 style="margin:0;color:var(--navy)">Booking requested!</h2>
      <p class="muted" style="margin:6px 0 0">Save your booking ID. You'll need it to check or cancel.</p>
      <div class="booking-id">${esc(b.id)}</div>
      <div class="summary">
        <div><span>Route</span><span>${esc(b.route_label)}</span></div>
        <div><span>When</span><span>${niceDate(b.travel_date)}, ${niceTime(b.travel_time)}</span></div>
        <div><span>Vehicle</span><span>${esc(v.label)} · ${b.passengers} passenger${b.passengers > 1 ? 's' : ''}</span></div>
        ${b.carpool_with ? `<div><span>Carpool</span><span>Joining ${esc(b.carpool_with)}</span></div>` : b.carpool ? '<div><span>Carpool</span><span>Open to sharing</span></div>' : ''}
        <div><span>Fare</span><span>${fareText}</span></div>
        <div><span>Status</span><span><span class="badge pending">Pending</span></span></div>
      </div>
      <p style="font-size:14px;max-width:420px;margin:0 auto 16px">We'll confirm and send your driver's details on WhatsApp. For a faster confirmation, send us your booking now:</p>
      <div class="btn-row" style="justify-content:center">
        <a class="btn btn-wa" href="${waLink(cfg.contactPhone, msg)}" target="_blank" rel="noopener">Send on WhatsApp</a>
        <a class="btn btn-ghost" href="/status?id=${encodeURIComponent(b.id)}">Track booking</a>
      </div>
      <p class="mt"><a href="/" style="font-size:14px">Book another cab</a></p>`;
    $('#book').scrollIntoView({ behavior: 'smooth' });
    loadRides();
  }
})();
