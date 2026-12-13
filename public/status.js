(async function () {
  const form = $('#lookup');
  const errBox = $('#lookup-error');
  const result = $('#result');
  let current = null;

  const STEPS = ['pending', 'confirmed', 'completed'];
  const STATUS_TEXT = {
    pending: 'We have your request and will confirm it soon on WhatsApp.',
    confirmed: 'Your cab is confirmed. Driver details are below.',
    completed: 'Ride completed. Thanks for riding with us!',
    cancelled: 'This booking was cancelled.',
  };

  // Prefill from link or last booking
  const params = new URLSearchParams(location.search);
  const last = store.get('sc_last');
  const id = (params.get('id') || last?.id || '').toUpperCase();
  if (id) $('#bid').value = id;
  if (last && last.id === id) $('#bphone').value = last.phone;

  async function lookup() {
    errBox.classList.remove('show');
    const btn = $('#lookup-btn');
    btn.disabled = true;
    try {
      const q = new URLSearchParams({ id: $('#bid').value.trim(), phone: $('#bphone').value.trim() });
      const { booking } = await api(`/api/status?${q}`);
      current = booking;
      store.set('sc_last', { id: booking.id, phone: $('#bphone').value.trim() });
      render(booking);
    } catch (e) {
      result.classList.add('hidden');
      errBox.textContent = e.message;
      errBox.classList.add('show');
    } finally {
      btn.disabled = false;
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); lookup(); });
  if ($('#bid').value && $('#bphone').value) lookup();

  async function render(b) {
    const cfg = await getConfig();
    const v = cfg.vehicles[b.vehicle];
    const fare = b.final_fare ?? b.est_fare;
    const fareLabel = b.final_fare != null ? 'Fare' : 'Estimated fare';
    const fareText = fare != null ? rupees(fare) : b.carpool_with ? 'Shared, to be confirmed' : b.fare_basis === 'per_km' ? `₹${cfg.perKmRate}/km` : 'On request';
    const stepIdx = STEPS.indexOf(b.status);

    result.classList.remove('hidden');
    result.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
        <div>
          <div class="muted" style="font-size:13px">Booking</div>
          <div style="font-family:ui-monospace,Menlo,monospace;font-size:22px;font-weight:800;color:var(--navy)">${esc(b.id)}</div>
        </div>
        <span class="badge ${b.status}">${b.status}</span>
      </div>
      ${b.status !== 'cancelled' ? `
        <div class="timeline">
          ${['Requested', 'Confirmed', 'Completed'].map((t, i) => `<div class="t ${i <= stepIdx ? 'done' : ''}">${t}</div>`).join('')}
        </div>` : '<div style="height:12px"></div>'}
      <p style="margin:0 0 16px">${STATUS_TEXT[b.status]}${b.status === 'cancelled' && b.cancelled_by === 'team' ? ' Please message us on WhatsApp if you have questions.' : ''}</p>

      ${b.driver_name || b.driver_phone ? `
        <div class="driver">
          <div class="av">🚗</div>
          <div style="flex:1">
            <b>${esc(b.driver_name || 'Your driver')}</b>
            <div class="muted" style="font-size:14px">${esc(v.label)}${b.vehicle_number ? ` · ${esc(b.vehicle_number)}` : ''}</div>
          </div>
          ${b.driver_phone ? `<a class="btn btn-navy btn-sm" href="tel:${esc(b.driver_phone)}">Call</a>` : ''}
        </div>` : ''}

      ${b.admin_note ? `<div class="alert ok show" style="margin:0 0 16px">Note from our team: ${esc(b.admin_note)}</div>` : ''}

      <div class="summary" style="max-width:none">
        <div><span>Route</span><span>${esc(b.route_label)}</span></div>
        <div><span>Pickup</span><span>${esc(b.pickup || '')}</span></div>
        <div><span>When</span><span>${niceDate(b.travel_date, { weekday: 'long', day: 'numeric', month: 'long' })}, ${niceTime(b.travel_time)}</span></div>
        <div><span>Vehicle</span><span>${esc(v.label)} · ${b.passengers} passenger${b.passengers > 1 ? 's' : ''}</span></div>
        ${b.carpool_with ? `<div><span>Carpool</span><span>Sharing ride ${esc(b.carpool_with)}</span></div>` : b.carpool ? '<div><span>Carpool</span><span>Open to sharing</span></div>' : ''}
        <div><span>${fareLabel}</span><span>${fareText}</span></div>
        <div><span>Payment</span><span>After the ride, cash or UPI</span></div>
      </div>

      ${b.payment ? `
        <div class="card pad" style="background:var(--ok-soft);border-color:#bfe3cd;box-shadow:none;margin-bottom:16px">
          <b>Pay ${rupees(b.payment.amount)} by UPI</b>
          <div class="muted" style="font-size:14px;margin:4px 0 12px">UPI ID: ${esc(b.payment.upiId)} (or scan the QR your driver shows you)</div>
          <a class="btn btn-primary" href="${esc(b.payment.link)}">Pay with a UPI app</a>
        </div>` : ''}

      <div class="btn-row">
        <a class="btn btn-wa" href="${waLink(cfg.contactPhone, `Hi! About my cab booking ${b.id} (${b.route_label}, ${niceDate(b.travel_date)} ${niceTime(b.travel_time)}):`)}" target="_blank" rel="noopener">Message us</a>
        <button class="btn btn-ghost" id="refresh">Refresh</button>
        ${b.can_cancel ? '<button class="btn btn-danger" id="cancel">Cancel booking</button>' : ''}
      </div>
      <div class="alert err" id="cancel-error"></div>
      <div id="cancel-confirm" class="hidden mt" style="padding:14px;border-radius:12px;background:var(--bad-soft)">
        <b>Cancel this booking?</b>
        <p style="margin:4px 0 12px;font-size:14px">This can't be undone. You can always book again.</p>
        <div class="btn-row">
          <button class="btn btn-danger" id="cancel-yes" style="background:var(--bad);color:#fff;border:0">Yes, cancel it</button>
          <button class="btn btn-ghost" id="cancel-no">Keep booking</button>
        </div>
      </div>`;

    $('#refresh').onclick = lookup;
    const cancelBtn = $('#cancel');
    if (cancelBtn) {
      cancelBtn.onclick = () => $('#cancel-confirm').classList.remove('hidden');
      $('#cancel-no').onclick = () => $('#cancel-confirm').classList.add('hidden');
      $('#cancel-yes').onclick = async () => {
        $('#cancel-yes').disabled = true;
        try {
          const { booking } = await api('/api/status', {
            method: 'POST',
            body: JSON.stringify({ id: current.id, phone: $('#bphone').value.trim(), action: 'cancel' }),
          });
          current = booking;
          render(booking);
        } catch (e) {
          const box = $('#cancel-error');
          box.textContent = e.message;
          box.classList.add('show');
          $('#cancel-yes').disabled = false;
        }
      };
    }
  }
})();
