// ─────────────────────────────────────────────────────────────
//  EDIT THIS FILE to change fares, contact details and limits.
//  After editing, push to GitHub (or run `vercel --prod`) and
//  the live site updates automatically.
// ─────────────────────────────────────────────────────────────

export const SETTINGS = {
  brand: "Students' Connect Cabs",
  tagline: 'Cab booking for BITS Pilani students',

  // Main WhatsApp number: the "Send on WhatsApp" buttons message this person
  // (country code + number, digits only)
  contactName: 'Sohum Chakraborty',
  contactPhone: '917710934118',
  // Everyone listed in the website footer as a contact
  contacts: [
    { name: 'Sohum Chakraborty', phone: '917710934118' },
    { name: 'Manas Agrawal', phone: '919039816744' },
  ],
  whatsappGroup: 'https://chat.whatsapp.com/Csd3UanYRU3GorChPyB6SO',

  // Fare for destinations not in the list below: Rs. per km for each vehicle. baseFare adds a fixed amount on top (0 = none)
  baseFare: 0,
  perKmRates: { sedan: 12, ertiga: 13 },
  // Tolls are paid on top of the per-km fare
  tollsExtra: true,
  // true = charge the return distance too (km × 2), as many outstation cabs do
  chargeReturnKm: false,
  // Estimates are rounded to the nearest this many rupees
  roundFareTo: 10,

  // Default pickup for "Other destination" and the centre for place search.
  // Distances come from Google Maps when GOOGLE_MAPS_API_KEY is set in Vercel.
  defaultPickup: 'BITS Pilani, Pilani, Rajasthan',
  mapsCenter: { latitude: 28.3636, longitude: 75.5873 },

  // How far ahead students can book (days)
  maxDaysAhead: 60,
  // Pickup must be at least this many hours after the booking is made
  minNoticeHours: 12,
};

// ── TagAlong (shared cabs) ───────────────────────────────────
export const CARPOOL = {
  // Flight matching: people whose flights are this close (minutes) are matched
  flightWindow: 90,
  // Minutes from landing to being at the cab, and how early to reach the airport before take-off
  afterLanding: 45,
  beforeTakeoff: 120,
  // Longest anyone should wait at the airport for a cab to count as a match (minutes)
  flightWait: 180,
  // Your fixed fares, reused for shared cabs. `out` = from Pilani, `in` = to Pilani (ids from ROUTES below).
  // trunk: true means "when the cab passes here on a longer trip, start from this fixed fare".
  // Loharu and Chirawa are false: their short-hop price shouldn't be added to a Delhi cab passing by.
  fixed: {
    airport: { out: 'pilani-delhi-airport', in: 'delhi-airport-pilani', trunk: true },
    gurugram: { out: 'pilani-gurugram', in: 'gurugram-pilani', trunk: true },
    jaipur: { out: 'pilani-jaipur', in: 'jaipur-pilani', trunk: true },
    loharu: { out: 'pilani-loharu', in: 'loharu-pilani', trunk: false },
    chirawa: { out: 'pilani-chirawa', in: 'chirawa-pilani', trunk: false },
  },
  // If a place has a fare in ROUTES for only one direction: true = the other direction costs the same.
  sameFareBothWays: true,
  // Rough toll on roads outside the fixed fares. The team's final fare replaces it.
  tollPerKm: 1.5,
  // Parking paid at a pickup, when it isn't already inside a fixed fare
  parking: { airport: 250 },
  // Drive times are for empty roads: multiply for real traffic
  trafficFactor: 1.5,
  // A new stop can't make anyone else's ride longer than this (minutes)
  maxDetourMinutes: 60,
  // Minutes spent at each stop
  stopMinutes: 10,
  // Big bags the boot takes (students see a warning above this, not a block)
  bigBags: { sedan: 3, ertiga: 4 },
  // How many cabs a student can ask at the same time
  maxAsks: 3,
};

// Passengers allowed per vehicle (not counting the driver)
export const VEHICLES = {
  sedan: { label: 'Sedan', seatsLabel: '5 seater', maxPassengers: 4 },
  ertiga: { label: 'Ertiga', seatsLabel: '7 seater', maxPassengers: 6 },
};

// Fixed fares in rupees, per cab. Use null where a vehicle isn't offered
// on that route (it will show as "On request").
// Each direction has its own line. Same price both ways = one row in the fares table.
export const ROUTES = [
  { id: 'pilani-delhi-airport', from: 'Pilani', to: 'Delhi Airport (IGI)', sedan: 3000, ertiga: 3500 },
  { id: 'delhi-airport-pilani', from: 'Delhi Airport (IGI)', to: 'Pilani', sedan: 3000, ertiga: 3500 },
  { id: 'pilani-gurugram', from: 'Pilani', to: 'Gurugram', sedan: 2800, ertiga: 3100 },
  { id: 'gurugram-pilani', from: 'Gurugram', to: 'Pilani', sedan: 2800, ertiga: 3100 },
  { id: 'pilani-jaipur', from: 'Pilani', to: 'Jaipur', sedan: 3200, ertiga: 3700 },
  { id: 'jaipur-pilani', from: 'Jaipur', to: 'Pilani', sedan: 3200, ertiga: 3700 },
  { id: 'pilani-loharu', from: 'Pilani', to: 'Loharu', sedan: 800, ertiga: 1000 },
  { id: 'loharu-pilani', from: 'Loharu', to: 'Pilani', sedan: 800, ertiga: 1000 },
  { id: 'pilani-chirawa', from: 'Pilani', to: 'Chirawa', sedan: 800, ertiga: 1000 },
  { id: 'chirawa-pilani', from: 'Chirawa', to: 'Pilani', sedan: 800, ertiga: 1000 },
];

export const OTHER_ROUTE_ID = 'other';

export function routeById(id) {
  return ROUTES.find((r) => r.id === id) || null;
}

export function routeLabel(route) {
  return `${route.from} → ${route.to}`;
}

export function perKmRate(vehicle) {
  return SETTINGS.perKmRates[vehicle] ?? SETTINGS.perKmRates.sedan;
}

/** Approximate fare (before tolls) for a distance in km, rounded. */
export function perKmFare(km, vehicle) {
  const billable = km * (SETTINGS.chargeReturnKm ? 2 : 1);
  const step = SETTINGS.roundFareTo || 1;
  return Math.round((SETTINGS.baseFare + billable * perKmRate(vehicle)) / step) * step;
}

/**
 * Work out the fare for a booking.
 * Returns { fare: number|null, basis: 'fixed'|'per_km'|'on_request' }.
 */
export function computeFare(routeId, vehicle, distanceKm) {
  if (routeId === OTHER_ROUTE_ID) {
    const km = Number(distanceKm);
    if (km > 0) return { fare: perKmFare(km, vehicle), basis: 'per_km' };
    return { fare: null, basis: 'per_km' };
  }
  const route = routeById(routeId);
  if (!route) return { fare: null, basis: 'on_request' };
  const fare = route[vehicle];
  if (fare == null) return { fare: null, basis: 'on_request' };
  return { fare, basis: 'fixed' };
}

/** The settings the website is allowed to see. Also used for all carpool maths. */
export function publicConfig() {
  return {
    brand: SETTINGS.brand,
    tagline: SETTINGS.tagline,
    contactName: SETTINGS.contactName,
    contactPhone: SETTINGS.contactPhone,
    contacts: SETTINGS.contacts,
    whatsappGroup: SETTINGS.whatsappGroup,
    baseFare: SETTINGS.baseFare,
    perKmRates: SETTINGS.perKmRates,
    tollsExtra: SETTINGS.tollsExtra,
    chargeReturnKm: SETTINGS.chargeReturnKm,
    roundFareTo: SETTINGS.roundFareTo,
    defaultPickup: SETTINGS.defaultPickup,
    maxDaysAhead: SETTINGS.maxDaysAhead,
    minNoticeHours: SETTINGS.minNoticeHours,
    vehicles: VEHICLES,
    routes: ROUTES.map((r) => ({ ...r, label: routeLabel(r) })),
    otherRouteId: OTHER_ROUTE_ID,
    carpool: CARPOOL,
  };
}
