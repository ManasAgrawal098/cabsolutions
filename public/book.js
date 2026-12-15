(async function () {
  const form = $('#booking-form');
  // Never let the browser submit the form itself (even before fares load)
  form.addEventListener('submit', (e) => e.preventDefault());
  const routeSel = $('#routeId');
  const errBox = $('#form-error');
  let cfg;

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
  for (const [v, r] of Object.entries(cfg.perKmRates)) { const el = $(`#perkm-${v}`); if (el) el.textContent = `₹${r}/km`; }
  $('#perkm-sub').textContent = cfg.tollsExtra ? 'per km, plus tolls' : 'per km';

  // Route dropdown
  routeSel.innerHTML =
    '<option value="">Choose where you are going</option>' +
    cfg.routes.map((r) => `<option value="${r.id}">${esc(r.label)}</option>`).join('') +
    `<option value="${cfg.otherRouteId}">Other destination (from ₹${Math.min(...Object.values(cfg.perKmRates))}/km${tollsText(cfg)})</option>`;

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

  // Pickup must be at least N hours from now (India time)
  const noticeHours = cfg.minNoticeHours || 0;
  const istParts = (ms) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
  };
  const earliest = () => istParts(Date.now() + noticeHours * 3600e3);
  function tooSoonMessage(date, time) {
    if (!noticeHours || !date) return '';
    const e = earliest();
    if (date > e.date || (date === e.date && (!time || time >= e.time))) return '';
    return `Bookings need at least ${noticeHours} hours' notice. The earliest pickup you can book now is ${niceDate(e.date)}, ${niceTime(e.time)}.`;
  }
  function showEarliest() {
    if (!noticeHours) return;
    const e = earliest();
    if (dateInput.min < e.date) dateInput.min = e.date;
    $('#time-hint').textContent = `Earliest pickup: ${niceDate(e.date)}, ${niceTime(e.time)} (${noticeHours} hours from now)`;
  }
  showEarliest();
  setInterval(showEarliest, 60_000);

  // Days the team has closed for new bookings
  const closedDays = new Map((cfg.blockedDates || []).map((x) => [x.travel_date, x.reason]));
  function closedMessage(date) {
    if (!closedDays.has(date)) return '';
    const reason = closedDays.get(date);
    return `Sorry, bookings are closed for ${niceDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}.${reason ? ` ${reason}` : ''} Please pick another date or message us on WhatsApp.`;
  }
  const checkWhen = () => {
    const msg = closedMessage(dateInput.value) || tooSoonMessage(dateInput.value, $('#travelTime').value);
    errBox.textContent = msg;
    errBox.classList.toggle('show', Boolean(msg));
  };
  $('#travelTime').addEventListener('change', checkWhen);
  dateInput.addEventListener('change', () => {
    const msg = closedMessage(dateInput.value) || tooSoonMessage(dateInput.value, $('#travelTime').value);
    errBox.textContent = msg;
    errBox.classList.toggle('show', Boolean(msg));
  });

  // Remember details from last time
  const saved = store.get('sc_student');
  if (saved) for (const k of ['name', 'bitsId', 'phone', 'email']) if (saved[k]) form.elements[k].value = saved[k];

  const vehicle = () => form.elements.vehicle.value;

  // ── "Other destination": Google Maps place search + distance estimate ──
  const est = { state: 'idle', data: null, token: 0 };
  const picked = { pickup: null, dropoff: null }; // { label, placeId } chosen from suggestions

  function fareForKm(km, v) {
    const step = cfg.roundFareTo || 1;
    return Math.round((km * (cfg.chargeReturnKm ? 2 : 1) * cfg.perKmRates[v]) / step) * step;
  }

  function placeFor(key) {
    const text = $(`#${key}`).value.trim();
    const p = picked[key];
    return p && p.label === text ? { text, placeId: p.placeId } : { text, placeId: '' };
  }

  function fmtDuration(min) {
    if (!min) return '';
    const h = Math.floor(min / 60), m = min % 60;
    return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
  }

  function renderEstimate() {
    const box = $('#estimate');
    box.className = 'full estimate';
    if (est.state === 'idle') { box.classList.add('hidden'); return; }
    if (est.state === 'loading') { box.classList.add('loading'); box.textContent = 'Finding the distance on Google Maps…'; return; }
    if (est.state === 'err') { box.classList.add('err'); box.textContent = est.error; return; }
    const d = est.data;
    box.innerHTML = `
      <div class="e-route">
        <span class="e-kicker">BY ROAD</span>
        <b>${esc($('#pickup').value.split(',')[0])} → ${esc($('#dropoff').value.split(',')[0])}</b>
        <div class="e-stats">
          <div><span>Distance</span><b>${d.km} km</b></div>
          ${d.minutes ? `<div><span>Drive time</span><b>${fmtDuration(d.minutes)}</b></div>` : ''}
        </div>
      </div>
      <div class="e-price">
        <span>Approx. fare · ${esc(cfg.vehicles[vehicle()].label)}</span>
        <b>${rupees(d.fares[vehicle()])}${cfg.tollsExtra ? '<small> + tolls</small>' : ''}</b>
      </div>
      <p class="e-note">This is an estimate. We'll confirm the exact price on WhatsApp after you request, based on demand and availability with our cab partners.</p>`;
  }

  let estTimer;
  function requestEstimate(delay = 400) {
    clearTimeout(estTimer);
    if (!cfg.mapsEnabled || routeSel.value !== cfg.otherRouteId) return;
    const from = placeFor('pickup'), to = placeFor('dropoff');
    if (from.text.length < 3 || to.text.length < 3) { est.state = 'idle'; renderEstimate(); update(); return; }
    const key = JSON.stringify([from, to]);
    if ((est.state === 'ok' || est.state === 'loading') && est.key === key) return; // nothing changed
    estTimer = setTimeout(async () => {
      const token = ++est.token;
      est.key = key;
      est.state = 'loading'; renderEstimate(); update();
      try {
        const q = new URLSearchParams({ from: from.text, fromId: from.placeId, to: to.text, toId: to.placeId });
        const data = await api(`/api/estimate?${q}`);
        if (token !== est.token) return;
        Object.assign(est, { state: 'ok', data });
      } catch (e) {
        if (token !== est.token) return;
        Object.assign(est, { state: 'err', data: null, error: e.message });
      }
      renderEstimate(); update();
    }, delay);
  }

  function setupAutocomplete(key) {
    const input = $(`#${key}`);
    const list = $(`#${key}-list`);
    let items = [], active = -1, timer, reqNo = 0;

    const close = () => { list.classList.remove('show'); input.setAttribute('aria-expanded', 'false'); active = -1; };
    let note = '';
    const draw = () => {
      list.innerHTML = items.length
        ? items.map((p, i) => `<li role="option" data-i="${i}" aria-selected="${i === active}"><b>${esc(p.main)}</b><span>${esc(p.secondary)}</span></li>`).join('')
        : `<li class="ac-note">${esc(note || 'No matches. Check the spelling, or carry on: we will still try to find the distance.')}</li>`;
      list.classList.add('show');
      input.setAttribute('aria-expanded', 'true');
    };
    const showNote = (text) => { items = []; note = text; draw(); };
    const choose = (i) => {
      const p = items[i];
      if (!p) return;
      input.value = p.label;
      picked[key] = { label: p.label, placeId: p.placeId };
      close();
      requestEstimate(0);
    };

    input.addEventListener('input', () => {
      picked[key] = null;
      est.state = 'idle'; est.key = null; est.token++; renderEstimate();
      clearTimeout(timer);
      if (!cfg.mapsEnabled) return;
      const q = input.value.trim();
      if (q.length < 3) { close(); return; }
      showNote('Searching…');
      timer = setTimeout(async () => {
        const n = ++reqNo;
        try {
          const { places, hint } = await api(`/api/places?q=${encodeURIComponent(q)}`);
          if (n !== reqNo || document.activeElement !== input) return;
          items = places; active = -1; note = places.length ? '' : hint || ''; draw();
        } catch {
          if (n !== reqNo) return;
          showNote("Couldn't load suggestions right now. Type the full place name and we'll still work out the distance.");
        }
      }, 250);
    });
    input.addEventListener('keydown', (e) => {
      if (!list.classList.contains('show') || !items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        draw();
      } else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(active); }
      else if (e.key === 'Escape') close();
    });
    list.addEventListener('mousedown', (e) => {
      const li = e.target.closest('li[data-i]');
      if (li) { e.preventDefault(); choose(Number(li.dataset.i)); }
    });
    input.addEventListener('blur', () => { setTimeout(close, 120); requestEstimate(200); });
  }
  setupAutocomplete('pickup');
  setupAutocomplete('dropoff');

  function update() {
    const routeId = routeSel.value;
    const isOther = routeId === cfg.otherRouteId;
    $('#other-fields').classList.toggle('hidden', !isOther);
    if (isOther && !$('#pickup').value) $('#pickup').value = cfg.defaultPickup || '';
    // Manual km box: always without Google Maps, otherwise only if the lookup failed
    $('#km-wrap').classList.toggle('hidden', !isOther || (cfg.mapsEnabled && est.state !== 'err'));
    const route = cfg.routes.find((r) => r.id === routeId);

    // Vehicle prices + availability
    for (const key of Object.keys(cfg.vehicles)) {
      const el = $(`#vp-${key}`);
      const input = $(`#v-${key}`);
      if (isOther) {
        el.textContent = est.state === 'ok' ? `≈ ${rupees(est.data.fares[key])}${tollsText(cfg)}` : `₹${cfg.perKmRates[key]}/km${tollsText(cfg)}`;
        input.disabled = false;
      }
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
      const manualKm = Number($('#distanceKm').value);
      const per = `₹${cfg.perKmRates[vehicle()]}/km${cfg.chargeReturnKm ? ' (both ways)' : ''}`;
      const tolls = cfg.tollsExtra ? ', plus tolls at actual' : '';
      if (est.state === 'ok') {
        amt = `≈ ${rupees(est.data.fares[vehicle()])}`;
        note = `${est.data.km} km by road × ${per}${tolls}. Estimate: exact price confirmed on WhatsApp`;
      } else if (est.state === 'loading') {
        amt = '…'; note = 'Checking the distance on Google Maps';
      } else if (manualKm > 0) {
        amt = `≈ ${rupees(fareForKm(manualKm, vehicle()))}`;
        note = `${manualKm} km × ${per}${tolls}. Estimate: exact price confirmed on WhatsApp`;
      } else {
        amt = per; note = `Enter pickup and drop to see the price${cfg.tollsExtra ? '. Tolls extra' : ''}`;
      }
      if (cfg.tollsExtra && amt !== '…') amt += ' + tolls';
    } else if (route) {
      const f = route[vehicle()];
      amt = rupees(f);
      note = f == null ? 'We will share the fare on WhatsApp when we confirm' : 'Fixed fare for the whole cab. This price is final';
    }
    $('#fare-amt').textContent = amt;
    $('#fare-note').textContent = note;
    if (est.state === 'ok') renderEstimate();
  }

  form.addEventListener('input', update);
  form.addEventListener('change', update);
  routeSel.addEventListener('change', () => requestEstimate(0));
  update();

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
    if (closedMessage(f.travelDate.value)) return fail(closedMessage(f.travelDate.value), f.travelDate);
    if (!f.travelTime.value) return fail('Please choose a pickup time.', f.travelTime);
    if (tooSoonMessage(f.travelDate.value, f.travelTime.value)) return fail(tooSoonMessage(f.travelDate.value, f.travelTime.value), f.travelTime);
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
      distanceKm: isOther ? (est.state === 'ok' ? est.data.km : f.distanceKm.value) : null,
      pickupPlaceId: isOther ? placeFor('pickup').placeId : null,
      dropoffPlaceId: isOther ? placeFor('dropoff').placeId : null,
      travelDate: f.travelDate.value,
      travelTime: f.travelTime.value,
      vehicle: vehicle(),
      passengers: f.passengers.value,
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
    const fareText = bookingFareText(b, cfg);
    const msg = [
      `Hi! I just booked a cab on the Students' Connect site.`,
      `Booking ID: ${b.id}`,
      `${b.route_label}`,
      `${niceDate(b.travel_date)} at ${niceTime(b.travel_time)}`,
      `${v.label}, ${b.passengers} passenger${b.passengers > 1 ? 's' : ''}`,
      `Name: ${b.name}`,
    ].join('\n');

    form.classList.add('hidden');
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
        <div><span>Fare</span><span>${fareText}</span></div>
        <div><span>Status</span><span><span class="badge pending">Pending</span></span></div>
      </div>
      <p style="font-size:14px;max-width:420px;margin:0 auto 16px">${b.fare_basis === 'fixed'
        ? "This is a fixed-route fare, so the price won't change. We'll confirm and send your driver's details on WhatsApp."
        : "The fare shown is an estimate. We'll confirm the exact price, based on demand and availability with our cab partners, along with your driver's details on WhatsApp."}
        For a faster confirmation, send us your booking now:</p>
      <div class="btn-row" style="justify-content:center">
        <a class="btn btn-wa" href="${waLink(cfg.contactPhone, msg)}" target="_blank" rel="noopener">Send on WhatsApp</a>
        <a class="btn btn-ghost" href="/status?id=${encodeURIComponent(b.id)}">Track booking</a>
      </div>
      <p class="mt"><a href="/" style="font-size:14px">Book another cab</a></p>`;
    $('#book').scrollIntoView({ behavior: 'smooth' });
  }
})();
