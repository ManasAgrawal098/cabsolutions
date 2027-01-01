// Booking a whole cab: one card on the sky, four short steps. The sky follows the time you pick.
(async function () {
  // Only true things here. Keep the number of completed trips up to date.
  const DEAL = '<div class="pitch"><p class="deal">25% cheaper than other vendors</p><p class="trust">Run by BITS students. Verified drivers. 80&nbsp;trips completed.</p></div>';
  const form = $('#booking-form'), scene = $('#scene');
  form.addEventListener('submit', (e) => e.preventDefault()); // never let the browser submit it itself
  form.innerHTML = `<h1>Hop in. Where are we going?</h1>${DEAL}<div class="gh-stack" role="status" aria-label="Loading"><span class="gh-sk" style="height:62px"></span><span class="gh-sk" style="height:62px"></span><span class="gh-sk" style="height:62px"></span></div>`;
  api('/api/session').then((s) => showCount(s.unseen)).catch(() => {});
  let cfg;
  try { cfg = await getConfig(); } catch {
    form.innerHTML = `<h1>The fares didn't load</h1>${note('bad', 'Check your connection', 'Then load the page again.')}<a class="gh-btn" href="/">Try again</a>`;
    return;
  }

  /* ── Fares and sharing, under the sky ── */
  const price = (r, v) => (r[v] == null ? 'On request' : rupees(r[v]));
  // Same price there and back: one row for both directions
  const wayBack = (r) => cfg.routes.find((x) => x.from === r.to && x.to === r.from && x.sedan === r.sedan && x.ertiga === r.ertiga);
  const bothWays = cfg.routes.every(wayBack);
  if (bothWays) $('#fares-note').textContent = 'For the whole cab. Prices for the places listed are fixed, and the same in both directions.';
  $('#fares-table tbody').innerHTML = cfg.routes.filter((r) => !wayBack(r) || cfg.routes.indexOf(r) < cfg.routes.indexOf(wayBack(r))).map((r) => `<tr><th>${esc(r.from)} to ${esc(r.to)}${wayBack(r) && !bothWays ? ', or back' : ''}</th><td class="num">${price(r, 'sedan')}</td><td class="num">${price(r, 'ertiga')}</td></tr>`).join('')
    + `<tr><th>Anywhere else${cfg.tollsExtra ? '<br><span class="gh-small gh-muted">plus tolls</span>' : ''}</th>${['sedan', 'ertiga'].map((v) => `<td class="num" style="white-space:normal">${cfg.baseFare ? `₹${cfg.baseFare} + ` : ''}<span style="white-space:nowrap">₹${cfg.perKmRates[v]} a km</span></td>`).join('')}</tr>`;
  const sample = cfg.routes.find((r) => r.sedan != null);
  if (sample) {
    $('#fall-text').textContent = `${sample.from} to ${sample.to} in a Sedan, for each number of people in it.`;
    $('#fall').innerHTML = shareFall(sample.sedan, [1, 2, 3, 4]);
  }

  /* ── The card ── */
  const saved = store.get('sc_student') || {};
  const field = (id, label, attrs = '', opt = false, hint = '') => `<div class="gh-field"><label for="${id}">${label}${opt ? ' <span class="opt">(optional)</span>' : ''}</label><input class="gh-input" name="${id}" id="${id}" value="${esc(saved[id] || '')}" ${attrs}>${hint ? `<div class="gh-hint">${hint}</div>` : ''}</div>`;
  const placeField = (id, label, attrs) => `<div class="gh-field ac"><label for="${id}">${label}</label><input class="gh-input" name="${id}" id="${id}" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-list" ${attrs}><ul class="ac-list" id="${id}-list" role="listbox"></ul></div>`;
  const back = (n) => `<div class="back"><button type="button" class="gh-round gh-round--s" data-go="${n}" aria-label="Back">${icon('back')}</button><span class="gh-muted" data-so-far></span></div>`;
  const SOONER = 'Need it sooner? <a data-sooner href="#" target="_blank" rel="noopener">Ask us on WhatsApp</a>';
  form.innerHTML = `
    <section class="gh-stack" data-s="1"><h1 tabindex="-1">Hop in. Where are we going?</h1>${DEAL}
      ${choice('way', [['out', 'From Pilani'], ['in', 'To Pilani']], 'out', { label: 'Direction' })}
      <div class="gh-stack" id="signs" style="gap:12px"></div>
      <p class="gh-hint">Book at least ${cfg.minNoticeHours} hours ahead. ${SOONER}</p></section>
    <section class="gh-stack" data-s="other" hidden>${back(1)}<h1 tabindex="-1">Where to?</h1>
      ${placeField('pickup', 'From', 'placeholder="e.g. BITS Pilani"')}${placeField('dropoff', 'To', 'placeholder="Start typing, e.g. Hisar"')}
      <div id="estimate" aria-live="polite"></div>
      <div class="gh-field" id="km-wrap"><label for="distanceKm">About how many km?</label><input class="gh-input" name="distanceKm" id="distanceKm" type="number" min="1" max="2000" inputmode="numeric" placeholder="e.g. 95"><div class="gh-hint">We confirm the exact fare.</div></div>
      <div data-err></div><button class="gh-btn">Pick a time</button></section>
    <section class="gh-stack" data-s="2" hidden>${back(1)}<h1 tabindex="-1" id="when-h">When do you leave?</h1>
      <div class="gh-stack" id="when"></div><div data-err></div><button class="gh-btn">Pick a car</button></section>
    <section class="gh-stack" data-s="3" hidden>${back(2)}<h1 tabindex="-1">Which car?</h1>
      <div id="cars"></div>${stepper('passengers', 'People going', 1, 1, 4, 'passengers')}
      <p class="gh-hint" id="each"></p><div data-err></div><button class="gh-btn">Add your details</button></section>
    <section class="gh-stack" data-s="4" hidden>${back(3)}
      <div><div class="gh-lab" id="fare-lab">Your cab</div><span class="gh-pay" id="fare-amt"></span><p class="gh-muted" id="fare-note" style="margin-top:8px"></p></div>
      <h2 tabindex="-1">Who's travelling?</h2>
      ${field('name', 'Full name', 'autocomplete="name"')}
      ${field('phone', 'WhatsApp number', 'type="tel" inputmode="tel" autocomplete="tel" placeholder="10-digit mobile"', false, 'Only our team sees this. We confirm your cab here.')}
      ${field('pickupNote', 'Exact pickup spot or flight', 'placeholder="e.g. Bhagirath Bhawan, or AI 473 at 2:20 PM"', true)}
      <details ${saved.bitsId || saved.email ? 'open' : ''}><summary>Add an email, BITS ID or a note</summary><div class="gh-stack">
        ${field('email', 'Email', 'type="email" autocomplete="email"', true)}${field('bitsId', 'BITS ID', 'placeholder="2024A7PS0123P"', true)}
        <div class="gh-field"><label for="notes">Anything else? <span class="opt">(optional)</span></label><textarea class="gh-input" name="notes" id="notes" placeholder="Luggage, stops on the way"></textarea></div></div></details>
      <div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
      <div data-err></div><button class="gh-btn" id="submit-btn">Request this cab</button>
      <p class="gh-hint">Our team confirms every booking on WhatsApp, with your driver's details and how to pay.</p></section>`;

  const f = form.elements;
  const now = { step: '1', routeId: '', vehicle: 'sedan' };
  const isOther = () => now.routeId === cfg.otherRouteId;
  const route = () => cfg.routes.find((r) => r.id === now.routeId);
  const when = dayAndSun($('#when'), cfg);
  const short = (place) => place.split(',')[0].trim();
  $('#when [data-soon]').insertAdjacentHTML('beforeend', ` ${SOONER}`);
  // Less than the notice we need: the team can still be asked, with the trip already written out
  form.addEventListener('click', (e) => {
    const a = e.target.closest('[data-sooner]');
    if (!a) return;
    const trip = now.step === '1' || !now.routeId ? '' : isOther() ? [f.pickup.value.trim(), f.dropoff.value.trim()].filter(Boolean).join(' to ') : `${route().from} to ${route().to}`;
    a.href = waLink(cfg.contactPhone, [`Hi! I need a cab in less than ${cfg.minNoticeHours} hours. Is one free?`, trip && `Trip: ${trip}`, now.step !== '1' && when.date && `When: ${niceDate(when.date)}, ${niceTime(when.time)}`].filter(Boolean).join('\n'));
  });

  /* Step 1: road signs */
  function drawSigns() {
    const way = f.way.value, list = cfg.routes.filter((r) => (way === 'in' ? /pilani/i.test(r.to) : /pilani/i.test(r.from)));
    $('#signs').innerHTML = list.map((r) => `<button type="button" class="gh-sign" data-route="${r.id}"><span>${esc(way === 'in' ? r.from : r.to)}<small>${r.sedan == null ? 'We share the fare on WhatsApp' : `${rupees(Math.round(r.sedan / cfg.vehicles.sedan.maxPassengers))} each for ${cfg.vehicles.sedan.maxPassengers}`}</small></span><b>${price(r, 'sedan')}</b></button>`).join('')
      + `<button type="button" class="gh-sign gh-sign--other" data-route="${cfg.otherRouteId}"><span>Anywhere else<small>${cfg.baseFare ? `₹${cfg.baseFare} + ` : ''}₹${cfg.perKmRates.sedan} a km${cfg.tollsExtra ? ', plus tolls' : ''}</small></span><b>${icon('next')}</b></button>`;
  }
  f.way.addEventListener('change', drawSigns);
  drawSigns();
  $('#signs').onclick = (e) => {
    const b = e.target.closest('[data-route]');
    if (!b) return;
    now.routeId = b.dataset.route;
    if (isOther()) {
      // Swap the ends when the direction changes, but keep what the student typed
      const home = cfg.defaultPickup || '', a = $('#pickup'), z = $('#dropoff');
      if (f.way.value === 'in' && a.value === home) { a.value = z.value; z.value = home; } else if (f.way.value === 'out' && z.value === home) { z.value = a.value; a.value = home; } else if (!a.value && !z.value) (f.way.value === 'in' ? z : a).value = home;
      requestEstimate(0);
    }
    scene.boost?.(0.9);
    go(isOther() ? 'other' : '2');
  };

  /* Moving between steps */
  function soFar() {
    const bits = [];
    if (now.routeId) bits.push(isOther() ? `${short(f.pickup.value) || '…'} to ${short(f.dropoff.value) || '…'}` : `${route().from} to ${route().to}`);
    if (['3', '4'].includes(now.step)) bits.push(`${niceDate(when.date)}, ${niceTime(when.time)}`);
    if (now.step === '4') bits.push(`${cfg.vehicles[now.vehicle].label}, ${plural(Number(f.passengers.value))}`);
    $$('[data-so-far]').forEach((el) => { el.textContent = bits.join('. '); });
  }
  const plural = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;
  // Every step is an entry in the browser's history, so the phone's back button goes back one step
  // and keeps what was typed. `trail` is the steps behind you, ending with the one you're on.
  let trail = ['1'], arrived = null;
  const unwind = (n) => { if (n > 0) history.go(-n); };
  // Loaded again in the middle of a booking: the choices are gone, so start from the first step
  if (history.state?.trail) unwind(history.state.trail.length - 1); else history.replaceState({ trail }, '');
  function go(step, then) {
    const at = trail.indexOf(String(step));
    if (at >= 0 && at < trail.length - 1) { arrived = then; unwind(trail.length - 1 - at); return; }
    trail = [...trail, String(step)];
    history.pushState({ trail }, '');
    show(step);
  }
  window.addEventListener('popstate', (e) => {
    if (!e.state?.trail || form.hidden) return;
    if (e.state.trail.length > 1 && !now.routeId) { unwind(e.state.trail.length - 1); return; }
    trail = e.state.trail;
    show(trail.at(-1));
    arrived?.(); arrived = null;
  });
  function show(step) {
    now.step = String(step);
    $$('[data-s]', form).forEach((s) => { s.hidden = s.dataset.s !== now.step; });
    $$('[data-err]', form).forEach((el) => { el.innerHTML = ''; });
    $('[data-s="2"] [data-go]', form).dataset.go = isOther() ? 'other' : '1';
    $('#when-h').textContent = !isOther() && /airport/i.test(route()?.from || '') ? 'When should we pick you up?' : 'When do you leave?';
    draw();
    $(`[data-s="${now.step}"] [tabindex="-1"]`, form).focus({ preventScroll: true });
    if (form.getBoundingClientRect().top < 0) form.scrollIntoView({ block: 'start' });
  }
  form.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); });
  const fail = (msg, el) => {
    $(`[data-s="${now.step}"] [data-err]`, form).innerHTML = note('bad', esc(msg), now.step === '2' && when.tooSoon() ? SOONER : '', 'role="alert"');
    if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); el.addEventListener('input', () => el.removeAttribute('aria-invalid'), { once: true }); }
  };

  /* ── "Anywhere else": place search and distance ── */
  const est = { state: 'idle', data: null, token: 0 };
  const picked = { pickup: null, dropoff: null }; // { label, placeId } chosen from suggestions
  const fareForKm = (km, v) => { const step = cfg.roundFareTo || 1; return Math.round(((cfg.baseFare || 0) + km * (cfg.chargeReturnKm ? 2 : 1) * cfg.perKmRates[v]) / step) * step; };
  const placeFor = (key) => { const text = $(`#${key}`).value.trim(), p = picked[key]; return p && p.label === text ? { text, placeId: p.placeId } : { text, placeId: '' }; };
  const fmtDuration = (min) => { const h = Math.floor(min / 60), m = min % 60; return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`; };
  function renderEstimate() {
    const d = est.data;
    $('#estimate').innerHTML = est.state === 'loading' ? note('wait', 'Finding the distance…') : est.state === 'err' ? note('bad', esc(est.error), 'Type the distance below and carry on.')
      : est.state === 'ok' ? note('', `${d.km} km by road${d.minutes ? `, about ${fmtDuration(d.minutes)}` : ''}`, `About ${rupees(d.fares.sedan)} in a Sedan or ${rupees(d.fares.ertiga)} in an Ertiga${cfg.tollsExtra ? ', plus tolls' : ''}.`) : '';
    // The km box shows without Google Maps, or when the lookup failed
    $('#km-wrap').hidden = cfg.mapsEnabled && est.state !== 'err';
  }
  let estTimer;
  function requestEstimate(delay = 400) {
    clearTimeout(estTimer);
    if (!cfg.mapsEnabled || !isOther()) return;
    const from = placeFor('pickup'), to = placeFor('dropoff');
    if (from.text.length < 3 || to.text.length < 3) { est.state = 'idle'; renderEstimate(); return; }
    const key = JSON.stringify([from, to]);
    if ((est.state === 'ok' || est.state === 'loading') && est.key === key) return; // nothing changed
    estTimer = setTimeout(async () => {
      const token = ++est.token;
      Object.assign(est, { key, state: 'loading' }); renderEstimate();
      try {
        const data = await api(`/api/estimate?${new URLSearchParams({ from: from.text, fromId: from.placeId, to: to.text, toId: to.placeId })}`);
        if (token !== est.token) return;
        Object.assign(est, { state: 'ok', data });
      } catch (e) {
        if (token !== est.token) return;
        Object.assign(est, { state: 'err', data: null, error: e.message });
      }
      renderEstimate(); draw();
    }, delay);
  }
  function setupAutocomplete(key) {
    const input = $(`#${key}`), list = $(`#${key}-list`);
    let items = [], active = -1, timer, reqNo = 0, hint = '';
    const close = () => { list.classList.remove('show'); input.setAttribute('aria-expanded', 'false'); active = -1; };
    const show = () => {
      list.innerHTML = items.length ? items.map((p, i) => `<li role="option" data-i="${i}" aria-selected="${i === active}"><b>${esc(p.main)}</b><span>${esc(p.secondary)}</span></li>`).join('')
        : `<li class="ac-note">${esc(hint || 'No matches. Check the spelling, or carry on and we will still try to find the distance.')}</li>`;
      list.classList.add('show'); input.setAttribute('aria-expanded', 'true');
    };
    const say = (text) => { items = []; hint = text; show(); };
    const choose = (i) => { const p = items[i]; if (!p) return; input.value = p.label; picked[key] = { label: p.label, placeId: p.placeId }; close(); requestEstimate(0); };
    input.addEventListener('input', () => {
      picked[key] = null;
      Object.assign(est, { state: 'idle', key: null }); est.token += 1; renderEstimate();
      clearTimeout(timer);
      if (!cfg.mapsEnabled) return;
      const q = input.value.trim();
      if (q.length < 3) { close(); return; }
      say('Searching…');
      timer = setTimeout(async () => {
        const n = ++reqNo;
        try {
          const r = await api(`/api/places?q=${encodeURIComponent(q)}`);
          if (n !== reqNo || document.activeElement !== input) return;
          items = r.places; active = -1; hint = items.length ? '' : r.hint || ''; show();
        } catch { if (n === reqNo) say("Suggestions didn't load. Type the full place name and we'll still work out the distance."); }
      }, 250);
    });
    input.addEventListener('keydown', (e) => {
      if (!list.classList.contains('show') || !items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; show(); } else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(active); } else if (e.key === 'Escape') close();
    });
    list.addEventListener('mousedown', (e) => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); choose(Number(li.dataset.i)); } });
    input.addEventListener('blur', () => { setTimeout(close, 120); requestEstimate(200); });
  }
  setupAutocomplete('pickup'); setupAutocomplete('dropoff');
  renderEstimate();

  /* ── What it costs ── */
  const kmNow = () => (est.state === 'ok' ? est.data.km : Number(f.distanceKm.value) || 0);
  const fareNow = (v) => (!isOther() ? route()?.[v] ?? null : est.state === 'ok' ? est.data.fares[v] : kmNow() > 0 ? fareForKm(kmNow(), v) : null);
  function draw() {
    if (!now.routeId) return;
    const cap = cfg.vehicles[now.vehicle].maxPassengers, n = Math.min(cap, Number(f.passengers.value));
    f.passengers.dataset.max = cap;
    setValue(f.passengers, n);
    $('#cars').innerHTML = choice('vehicle', Object.entries(cfg.vehicles).map(([k, v]) => [k, `<b>${esc(v.label)}</b><strong>${fareNow(k) == null ? (isOther() ? `₹${cfg.perKmRates[k]} a km` : 'On request') : `${isOther() ? '≈ ' : ''}${rupees(fareNow(k))}`}</strong>Up to ${v.maxPassengers} people`]), now.vehicle, { cls: 'gh-grid', item: 'gh-pick', label: 'Car' });
    $('#cars > div').style.setProperty('--min', '150px');
    const fare = fareNow(now.vehicle), tolls = isOther() && cfg.tollsExtra ? ', plus tolls' : '';
    $('#each').textContent = fare != null && n > 1 ? `That's ${rupees(Math.round(fare / n))} each for ${n} people${tolls}.` : '';
    $('#fare-lab').textContent = `${cfg.vehicles[now.vehicle].label} for ${plural(n)}`;
    $('#fare-amt').textContent = fare == null ? 'On request' : `${isOther() ? '≈ ' : ''}${rupees(fare)}`;
    $('#fare-amt').style.fontSize = fare == null ? '44px' : '';
    $('#fare-note').textContent = !isOther() ? (fare == null ? 'We share the fare on WhatsApp when we confirm.' : 'Fixed fare for the whole cab. This price is final.')
      : fare == null ? `We work it out at ${perKmText(cfg, now.vehicle)}${tolls} and confirm it on WhatsApp.` : `${cfg.baseFare ? `₹${cfg.baseFare} + ` : ''}${kmNow()} km at ₹${cfg.perKmRates[now.vehicle]}${tolls}. An estimate: we confirm the exact price on WhatsApp.`;
    scene.setAttribute('car', now.vehicle);
    scene.setAttribute('people', n);
    soFar();
  }
  form.addEventListener('input', clearErr); form.addEventListener('change', clearErr);
  function clearErr() { $$('[data-err]', form).forEach((el) => { el.innerHTML = ''; }); }
  form.addEventListener('change', (e) => {
    if (e.target.name === 'vehicle') now.vehicle = e.target.value;
    if (['vehicle', 'passengers', 'distanceKm'].includes(e.target.name)) { const on = document.activeElement?.dataset?.value; draw(); if (on) $(`#cars [data-value="${on}"]`)?.focus(); }
  });

  /* ── Next, and send ── */
  form.addEventListener('submit', async () => {
    if (now.step === 'other') {
      if (f.pickup.value.trim().length < 2) return fail('Add where you start.', f.pickup);
      if (f.dropoff.value.trim().length < 2) return fail('Add where you are going.', f.dropoff);
      return go('2');
    }
    if (now.step === '2') { const wrong = when.problem(); return wrong ? fail(wrong) : go('3'); }
    if (now.step === '3') return go('4');
    if (now.step !== '4') return undefined;
    const late = when.problem();
    if (late) return go('2', () => fail(late));
    if (f.name.value.trim().length < 2) return fail('Add your name.', f.name);
    if (f.phone.value.replace(/\D/g, '').length < 10) return fail('Add your 10-digit WhatsApp number.', f.phone);
    const r = route(), spot = f.pickupNote.value.trim();
    let notes = f.notes.value.trim();
    if (spot && isOther()) notes = `Pickup details: ${spot}${notes ? `\n${notes}` : ''}`;
    const body = {
      routeId: now.routeId,
      pickup: isOther() ? f.pickup.value.trim() : `${r.from}${spot ? ` – ${spot}` : ''}`,
      dropoff: isOther() ? f.dropoff.value.trim() : r.to,
      distanceKm: isOther() ? kmNow() || '' : null,
      pickupPlaceId: isOther() ? placeFor('pickup').placeId : null, dropoffPlaceId: isOther() ? placeFor('dropoff').placeId : null,
      travelDate: when.date, travelTime: when.time, vehicle: now.vehicle, passengers: f.passengers.value,
      name: f.name.value.trim(), bitsId: f.bitsId.value.trim(), phone: f.phone.value.trim(), email: f.email.value.trim(), notes, website: f.website.value,
    };
    const btn = $('#submit-btn');
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const { booking } = await api('/api/bookings', { method: 'POST', body: JSON.stringify(body) });
      store.set('sc_student', { name: body.name, bitsId: body.bitsId, phone: body.phone, email: body.email });
      store.set('sc_last', { id: booking.id, phone: booking.phone });
      booked(booking);
    } catch (e) { fail(e.message); } finally { btn.disabled = false; btn.textContent = 'Request this cab'; }
    return undefined;
  });

  function booked(b) {
    const v = cfg.vehicles[b.vehicle], [from, to] = b.route_label.split(' → ');
    const msg = ["Hi! I just booked a cab on the Students' Connect site.", `Booking ID: ${b.id}`, b.route_label, `${niceDate(b.travel_date)} at ${niceTime(b.travel_time)}`, `${v.label}, ${plural(b.passengers)}`, `Name: ${b.name}`].join('\n');
    form.hidden = true;
    unwind(trail.length - 1); // booked: back must not lead into a finished form
    const s = $('#success');
    s.hidden = false;
    s.innerHTML = `<div class="gh-row"><span class="gh-tag gh-tag--wait">Waiting for our team</span><span class="gh-plate gh-plate--id">${esc(b.id)}</span></div>
      <h1 tabindex="-1">We have your request</h1>
      <p>Save the booking ID. You need it to check or cancel. Our team confirms on WhatsApp, with your driver's details${b.fare_basis === 'fixed' ? '' : ' and the exact price'}.</p>
      <dl class="gh-list tight"><div><dt>${esc(from)}${to ? ` to ${esc(to)}` : ''}</dt><dd>${niceDate(b.travel_date)}, ${niceTime(b.travel_time)}</dd></div><div><dt>${esc(v.label)}, ${plural(b.passengers)}</dt><dd>${bookingFareText(b, cfg)}</dd></div></dl>
      <a class="gh-btn" href="${waLink(cfg.contactPhone, msg)}" target="_blank" rel="noopener">Send it on WhatsApp</a>
      <p class="gh-hint">Sending it to us gets you a faster answer.</p>
      <div class="gh-row"><a class="gh-btn gh-btn--quiet gh-btn--s" href="/status">See my booking</a><a class="gh-text" href="/">Book another cab</a></div>`;
    scene.setAttribute('stone', b.id);
    scene.boost?.(1.6);
    $('h1', s).focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }
  if (location.hash === '#fares') $('#fares').scrollIntoView();
})();
