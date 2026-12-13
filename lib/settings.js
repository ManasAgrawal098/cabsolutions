// ─────────────────────────────────────────────────────────────
//  EDIT THIS FILE to change fares, contact details and limits.
//  After editing, push to GitHub (or run `vercel --prod`) and
//  the live site updates automatically.
// ─────────────────────────────────────────────────────────────

export const SETTINGS = {
  brand: "Students' Connect Cabs",
  tagline: 'Cab booking for BITS Pilani students',

  // Person students can reach on WhatsApp (country code + number, digits only)
  contactName: 'Sohum Chakraborty',
  contactPhone: '917710934118',
  whatsappGroup: 'https://chat.whatsapp.com/Csd3UanYRU3GorChPyB6SO',

  // Fare for destinations not in the list below (Rs. per km)
  perKmRate: 11,

  // Optional: your UPI ID, shown to students after a ride is completed.
  // Can also be set as the UPI_ID environment variable in Vercel.
  upiId: process.env.UPI_ID || '',
  upiName: process.env.UPI_NAME || "Students' Connect",

  // How far ahead students can book (days)
  maxDaysAhead: 60,
};

// Passengers allowed per vehicle (not counting the driver)
export const VEHICLES = {
  sedan: { label: 'Sedan', seatsLabel: '5 seater', maxPassengers: 4 },
  ertiga: { label: 'Ertiga', seatsLabel: '7 seater', maxPassengers: 6 },
};

// Fixed fares in rupees, per cab. Use null where a vehicle isn't offered
// on that route (it will show as "On request").
export const ROUTES = [
  { id: 'pilani-delhi-airport', from: 'Pilani', to: 'Delhi Airport (IGI)', sedan: 2800, ertiga: 3300 },
  { id: 'delhi-airport-pilani', from: 'Delhi Airport (IGI)', to: 'Pilani', sedan: 2800, ertiga: 3300 },
  { id: 'pilani-gurugram', from: 'Pilani', to: 'Gurugram', sedan: 2600, ertiga: 2900 },
  { id: 'pilani-jaipur', from: 'Pilani', to: 'Jaipur', sedan: 3000, ertiga: 3500 },
  { id: 'pilani-loharu', from: 'Pilani', to: 'Loharu', sedan: 600, ertiga: 800 },
  { id: 'pilani-chirawa', from: 'Pilani', to: 'Chirawa', sedan: 600, ertiga: null },
];

export const OTHER_ROUTE_ID = 'other';

export function routeById(id) {
  return ROUTES.find((r) => r.id === id) || null;
}

export function routeLabel(route) {
  return `${route.from} → ${route.to}`;
}

/**
 * Work out the fare for a booking.
 * Returns { fare: number|null, basis: 'fixed'|'per_km'|'on_request' }.
 */
export function computeFare(routeId, vehicle, distanceKm) {
  if (routeId === OTHER_ROUTE_ID) {
    const km = Number(distanceKm);
    if (km > 0) return { fare: Math.round(km * SETTINGS.perKmRate), basis: 'per_km' };
    return { fare: null, basis: 'per_km' };
  }
  const route = routeById(routeId);
  if (!route) return { fare: null, basis: 'on_request' };
  const fare = route[vehicle];
  if (fare == null) return { fare: null, basis: 'on_request' };
  return { fare, basis: 'fixed' };
}
