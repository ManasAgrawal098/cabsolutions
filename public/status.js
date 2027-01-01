// Look up a booking, then show where it stands, the fare, the driver and the number plate.
(async function () {
  const form = $('#lookup'), box = $('#box'), scene = $('#scene');
  const STATE = {
    pending: ['Waiting for our team', 'wait', 'We have your request and will confirm it on WhatsApp soon.'],
    confirmed: ['Cab confirmed', 'ok', 'Your cab is confirmed.'],
    completed: ['Done', '', 'Thanks for riding with us.'],
    cancelled: ['Cancelled', 'off', 'This booking was cancelled.'],
  };
  api('/api/session').then((s) => showCount(s.unseen)).catch(() => {});
  const last = store.get('sc_last');
  const id = (new URLSearchParams(location.search).get('id') || last?.id || '').toUpperCase();
  if (id) $('#bid').value = id;
  if (last && last.id === id) $('#bphone').value = last.phone;
  const show = (on) => { $('#lookup-card').hidden = on; $('#found').hidden = !on; $('#result').hidden = !on; };

  async function lookup() {
    const btn = $('#lookup-btn'), err = $('#lookup-error');
    err.innerHTML = '';
    btn.disabled = true;
    try {
      const phone = $('#bphone').value.trim();
      const { booking } = await api(`/api/status?${new URLSearchParams({ id: $('#bid').value.trim(), phone })}`);
      store.set('sc_last', { id: booking.id, phone });
      render(booking, await getConfig());
    } catch (e) { show(false); err.innerHTML = note('bad', esc(e.message), '', 'role="alert"'); } finally { btn.disabled = false; }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); lookup(); });
  if ($('#bid').value && $('#bphone').value) lookup();

  function render(b, cfg) {
    const v = cfg.vehicles[b.vehicle], [label, kind, line] = STATE[b.status], people = `${b.passengers} ${b.passengers === 1 ? 'person' : 'people'}`;
    const at = ['pending', 'confirmed', 'completed'].indexOf(b.status), guess = b.final_fare == null && b.fare_basis !== 'fixed';
    const steps = [['Requested', 'We have your booking.'], ['Cab confirmed', "Your driver's details show up here and on WhatsApp."], ['Done', 'You ride.']];
    const [from, to] = b.route_label.split(' → ');
    for (const [k, x] of Object.entries({ time: hours(b.travel_time), car: b.vehicle, people: b.passengers })) scene.setAttribute(k, x);
    $('#found').innerHTML = `<div class="gh-row"><span class="gh-tag ${kind ? `gh-tag--${kind}` : ''}">${label}</span><span class="gh-plate gh-plate--id">${esc(b.id)}</span></div>
      <h1 tabindex="-1">${esc(from)}${to ? ` to ${esc(to)}` : ''}</h1><p><b>${niceDate(b.travel_date, { weekday: 'long', day: 'numeric', month: 'long' })}, ${niceTime(b.travel_time)}</b></p>
      <div><div class="gh-lab">${guess ? 'About' : 'Your cab'}</div>${(b.final_fare ?? b.est_fare) == null ? '<p>We share the fare on WhatsApp when we confirm.</p>' : `<span class="gh-pay">${rupees(b.final_fare ?? b.est_fare)}</span>`}
      <p class="gh-muted" style="margin-top:8px">${esc(v.label)}, ${people}.${b.fare_basis === 'per_km' && cfg.tollsExtra ? ' Tolls are extra.' : ''}${guess ? ' An estimate: we confirm the exact price on WhatsApp.' : ''}</p></div>
      <button type="button" class="gh-text" id="another">Look up another</button>`;
    $('#result').innerHTML = `<div class="gh-cols"><div class="gh-stack l wide">
        ${b.driver_name || b.driver_phone || b.vehicle_number ? `<section class="gh-card gh-stack"><h2>Your driver</h2><div class="gh-row">${b.vehicle_number ? `<span class="gh-plate">${esc(b.vehicle_number)}</span>` : ''}<b class="fill" style="font-size:20px">${esc(b.driver_name || '')}</b>${b.driver_phone ? `<a class="gh-btn gh-btn--ok" href="tel:${esc(b.driver_phone)}">${icon('phone')}Call ${esc(b.driver_phone)}</a>` : ''}</div></section>` : ''}
        ${b.admin_note ? note('wait', 'From our team', esc(b.admin_note)) : ''}
        <section class="gh-card gh-stack"><h2>${line}</h2>${b.status === 'cancelled' ? `<p>${b.cancelled_by === 'team' ? 'Message us on WhatsApp if you have questions.' : 'You can book again any time.'}</p>` : `<ol class="gh-road">${steps.map(([t, x], i) => `<li class="${i === at ? 'me' : i === 2 ? 'end' : ''}" ${i === at ? 'aria-current="step"' : ''}><h3>${t}</h3><span class="gh-muted">${x}</span></li>`).join('')}</ol>`}</section></div>
      <div class="gh-stack l"><section class="gh-card gh-stack"><h2>Your trip</h2><dl class="gh-list tight"><div><dt>Pickup</dt><dd>${esc(b.pickup || '')}</dd></div><div><dt>Drop</dt><dd>${esc(b.dropoff || '')}</dd></div><div><dt>Name</dt><dd>${esc(b.name)}</dd></div></dl>
        ${b.carpool_with ? `<p>This is a shared cab. <a href="/tagalong#ride-${esc(b.carpool_with)}">See who is in it and what each person pays</a></p>` : ''}</section>
        <section class="gh-stack"><a class="gh-btn" href="${waLink(cfg.contactPhone, `Hi! About my cab booking ${b.id} (${b.route_label}, ${niceDate(b.travel_date)} ${niceTime(b.travel_time)}):`)}" target="_blank" rel="noopener">Message our team</a><button type="button" class="gh-btn gh-btn--quiet" id="refresh">Check again</button>${b.can_cancel ? '<button type="button" class="gh-btn gh-btn--stopline" id="cancel">Cancel booking</button>' : ''}</section></div></div>`;
    show(true);
    $('#another').onclick = () => { show(false); $('#bid').value = ''; $('#bid').focus(); };
    $('#refresh').onclick = lookup;
    if ($('#cancel')) $('#cancel').onclick = () => {
      box.innerHTML = `<h1 id="box-title">Cancel this booking?</h1><p>${esc(from)}${to ? ` to ${esc(to)}` : ''}, ${niceDate(b.travel_date)}. This can't be undone, but you can book again.${b.carpool_with ? ' Everyone else in the cab loses their seat and gets an alert.' : ''}</p><div id="cancel-err"></div><div class="gh-row"><button type="button" class="gh-btn gh-btn--quiet fill" id="cancel-no">Keep booking</button><button type="button" class="gh-btn gh-btn--stop fill" id="cancel-yes">Cancel booking</button></div>`;
      box.showModal();
      $('#cancel-no').onclick = () => box.close();
      $('#cancel-yes').onclick = async () => {
        $('#cancel-yes').disabled = true;
        try { const r = await api('/api/status', { method: 'POST', body: JSON.stringify({ id: b.id, phone: $('#bphone').value.trim(), action: 'cancel' }) }); box.close(); render(r.booking, cfg); } catch (e) { $('#cancel-err').innerHTML = note('bad', esc(e.message), '', 'role="alert"'); $('#cancel-yes').disabled = false; }
      };
    };
  }
})();
