// Google Maps helpers (server side only: the API key never reaches the browser).
// Uses Places API (New) Autocomplete and Routes API computeRoutes.

import { SETTINGS } from './settings.js';

const KEY = () => process.env.GOOGLE_MAPS_API_KEY || '';
export const mapsEnabled = () => Boolean(KEY());

// Small in-memory caches so repeated lookups don't cost extra calls
const placeCache = new Map();
const routeCache = new Map();
function remember(map, key, value) {
  if (map.size > 500) map.delete(map.keys().next().value);
  map.set(key, value);
  return value;
}

async function google(url, body, fieldMask) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY(), 'X-Goog-FieldMask': fieldMask },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('Google Maps error', res.status, JSON.stringify(data).slice(0, 500));
    throw new Error('maps_failed');
  }
  return data;
}

/** Place suggestions in India, biased towards the area around Pilani. */
export async function suggestPlaces(input) {
  const q = input.trim().toLowerCase();
  if (placeCache.has(q)) return placeCache.get(q);
  const data = await google(
    'https://places.googleapis.com/v1/places:autocomplete',
    {
      input,
      includedRegionCodes: ['in'],
      languageCode: 'en',
      locationBias: { circle: { center: SETTINGS.mapsCenter, radius: 50000 } },
    },
    'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat'
  );
  const list = (data.suggestions || [])
    .map((s) => s.placePrediction)
    .filter(Boolean)
    .slice(0, 6)
    .map((p) => ({
      placeId: p.placeId,
      label: p.text?.text || '',
      main: p.structuredFormat?.mainText?.text || p.text?.text || '',
      secondary: p.structuredFormat?.secondaryText?.text || '',
    }));
  return remember(placeCache, q, list);
}

/**
 * Driving distance between two places.
 * from / to: { placeId } or { address }.
 * Returns { km, minutes } or throws.
 */
export async function drivingDistance(from, to) {
  const wp = (p) => (p.placeId ? { placeId: p.placeId } : { address: p.address });
  const key = JSON.stringify([wp(from), wp(to)]);
  if (routeCache.has(key)) return routeCache.get(key);
  const data = await google(
    'https://routes.googleapis.com/directions/v2:computeRoutes',
    { origin: wp(from), destination: wp(to), travelMode: 'DRIVE', regionCode: 'IN', units: 'METRIC' },
    'routes.distanceMeters,routes.duration'
  );
  const route = data.routes?.[0];
  if (!route?.distanceMeters) throw new Error('no_route');
  const result = {
    km: Math.max(1, Math.round(route.distanceMeters / 1000)),
    minutes: Math.round(parseInt(route.duration, 10) / 60) || null,
  };
  return remember(routeCache, key, result);
}
