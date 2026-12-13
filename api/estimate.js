import { mapsEnabled, drivingDistance } from '../lib/maps.js';
import { SETTINGS, VEHICLES, perKmFare } from '../lib/settings.js';
import { handler, HttpError, clean } from '../lib/util.js';

// GET /api/estimate?from=BITS+Pilani&fromId=<placeId>&to=Hisar&toId=<placeId>
// → { km, minutes, fares: { sedan, ertiga } }   (fares are before tolls)
export default handler(async (req, res) => {
  if (!mapsEnabled()) throw new HttpError(503, 'Automatic distance is not set up.');
  const q = req.query || {};
  const from = { placeId: clean(q.fromId, 300) || null, address: clean(q.from, 200) };
  const to = { placeId: clean(q.toId, 300) || null, address: clean(q.to, 200) };
  if (!from.placeId && !from.address) throw new HttpError(400, 'Enter a pickup location.');
  if (!to.placeId && !to.address) throw new HttpError(400, 'Enter a drop location.');
  try {
    const { km, minutes } = await drivingDistance(from, to);
    const fares = Object.fromEntries(Object.keys(VEHICLES).map((v) => [v, perKmFare(km, v)]));
    res.status(200).json({ km, minutes, fares, rates: SETTINGS.perKmRates, tollsExtra: SETTINGS.tollsExtra, chargeReturnKm: SETTINGS.chargeReturnKm });
  } catch {
    throw new HttpError(422, "Couldn't work out the distance for these places. Pick a suggestion from the list, or type the distance yourself.");
  }
});
