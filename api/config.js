import { SETTINGS, VEHICLES, ROUTES, OTHER_ROUTE_ID, routeLabel } from '../lib/settings.js';
import { handler, todayIST, addDays } from '../lib/util.js';
import { mapsEnabled } from '../lib/maps.js';

// Public settings the website needs (fares, contact details).
export default handler(async (req, res) => {
  const today = todayIST();
  res.status(200).json({
    brand: SETTINGS.brand,
    tagline: SETTINGS.tagline,
    contactName: SETTINGS.contactName,
    contactPhone: SETTINGS.contactPhone,
    contacts: SETTINGS.contacts,
    whatsappGroup: SETTINGS.whatsappGroup,
    perKmRates: SETTINGS.perKmRates,
    tollsExtra: SETTINGS.tollsExtra,
    chargeReturnKm: SETTINGS.chargeReturnKm,
    roundFareTo: SETTINGS.roundFareTo,
    defaultPickup: SETTINGS.defaultPickup,
    mapsEnabled: mapsEnabled(),
    vehicles: VEHICLES,
    routes: ROUTES.map((r) => ({ ...r, label: routeLabel(r) })),
    otherRouteId: OTHER_ROUTE_ID,
    minDate: today,
    maxDate: addDays(today, SETTINGS.maxDaysAhead),
  });
});
