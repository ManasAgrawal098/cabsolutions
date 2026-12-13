import { mapsEnabled, suggestPlaces } from '../lib/maps.js';
import { handler, HttpError, clean } from '../lib/util.js';

// GET /api/places?q=hisar  → place suggestions for the drop/pickup box
export default handler(async (req, res) => {
  if (!mapsEnabled()) throw new HttpError(503, 'Place search is not set up.');
  const q = clean(req.query?.q, 80);
  if (q.length < 3) return res.status(200).json({ places: [] });
  try {
    res.status(200).json({ places: await suggestPlaces(q) });
  } catch {
    throw new HttpError(502, 'Place search is not available right now.');
  }
});
