import { SETTINGS, publicConfig } from '../lib/settings.js';
import { handler, todayIST, addDays, blockedDates } from '../lib/util.js';
import { query } from '../lib/db.js';
import { mapsEnabled } from '../lib/maps.js';

// Public settings the website needs (fares, contact details).
export default handler(async (req, res) => {
  const today = todayIST();
  let blocked = [];
  try {
    blocked = await blockedDates(query);
  } catch {
    // database not reachable: the form still loads, the server still checks on booking
  }
  res.status(200).json({
    ...publicConfig(),
    mapsEnabled: mapsEnabled(),
    minDate: today,
    maxDate: addDays(today, SETTINGS.maxDaysAhead),
    blockedDates: blocked,
  });
});
