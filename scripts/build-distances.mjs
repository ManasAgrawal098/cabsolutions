// Rebuilds public/hubs.js: road distance and drive time between every meeting point.
// Add or move a meeting point in the list below, then run:  node scripts/build-distances.mjs
// Data: OSRM demo server, map data © OpenStreetMap contributors (ODbL).
import fs from 'node:fs/promises';

// id, name students see, the exact spot to meet, longitude, latitude, area
const HUBS = [
  ['campus', 'BITS Pilani', 'Main gate', 75.5873, 28.3636, 'Campus'],
  ['airport', 'Delhi Airport', 'Terminal 3 arrivals', 77.0870, 28.5556, 'Delhi NCR'],
  ['gurugram', 'Gurugram', 'IFFCO Chowk', 77.0724, 28.4723, 'Delhi NCR'],
  ['noida', 'Noida', 'Botanical Garden metro', 77.3343, 28.5642, 'Delhi NCR'],
  ['greaternoida', 'Greater Noida', 'Pari Chowk', 77.5110, 28.4649, 'Delhi NCR'],
  ['ghaziabad', 'Ghaziabad', 'Vaishali metro', 77.3397, 28.6499, 'Delhi NCR'],
  ['faridabad', 'Faridabad', 'Sector 28 metro', 77.3070, 28.4380, 'Delhi NCR'],
  ['newdelhi', 'New Delhi station', 'Ajmeri Gate side', 77.2197, 28.6430, 'Delhi NCR'],
  ['nizamuddin', 'Nizamuddin station', 'Main entrance', 77.2538, 28.5888, 'Delhi NCR'],
  ['isbt', 'Kashmere Gate ISBT', 'Metro gate 7', 77.2290, 28.6677, 'Delhi NCR'],
  ['rohini', 'Rohini', 'Rithala metro', 77.1071, 28.7208, 'Delhi NCR'],
  ['bahadurgarh', 'Bahadurgarh', 'City centre', 76.9240, 28.6924, 'Haryana'],
  ['rohtak', 'Rohtak', 'City centre', 76.6066, 28.8955, 'Haryana'],
  ['sonipat', 'Sonipat', 'City centre', 77.0151, 28.9931, 'Haryana'],
  ['rewari', 'Rewari', 'City centre', 76.6190, 28.1990, 'Haryana'],
  ['narnaul', 'Narnaul', 'City centre', 76.1083, 28.0444, 'Haryana'],
  ['bhiwani', 'Bhiwani', 'City centre', 76.1390, 28.7930, 'Haryana'],
  ['hisar', 'Hisar', 'City centre', 75.7217, 29.1492, 'Haryana'],
  ['loharu', 'Loharu', 'Railway station', 75.8070, 28.4300, 'Near Pilani'],
  ['chirawa', 'Chirawa', 'Bus stand', 75.6480, 28.2400, 'Near Pilani'],
  ['jhunjhunu', 'Jhunjhunu', 'City centre', 75.3980, 28.1290, 'Near Pilani'],
  ['mandawa', 'Mandawa', 'Town centre', 75.1480, 28.0550, 'Near Pilani'],
  ['sikar', 'Sikar', 'City centre', 75.1400, 27.6120, 'Rajasthan'],
  ['jaipur', 'Jaipur', 'Sindhi Camp bus stand', 75.8007, 26.9236, 'Rajasthan'],
  ['jaipurairport', 'Jaipur Airport', 'Arrivals', 75.8056, 26.8289, 'Rajasthan'],
  ['chandigarh', 'Chandigarh', 'Sector 17 bus stand', 76.7800, 30.7400, 'Punjab'],
];

const coords = HUBS.map((h) => `${h[3]},${h[4]}`).join(';');
const res = await fetch(`https://router.project-osrm.org/table/v1/driving/${coords}?annotations=distance,duration`);
const data = await res.json();
if (data.code !== 'Ok') throw new Error(`Distance service said ${data.code}`);
const rows = (m, f) => m.map((r) => `  [${r.map(f).join(',')}],`).join('\n');

await fs.writeFile(new URL('../public/hubs.js', import.meta.url), `// Made by scripts/build-distances.mjs. Don't edit by hand: change the list there and rerun it.
// Road data © OpenStreetMap contributors, routed with OSRM.
export const HUBS = [
${HUBS.map(([id, name, spot, , , area]) => `  { id: ${JSON.stringify(id)}, name: ${JSON.stringify(name)}, spot: ${JSON.stringify(spot)}, area: ${JSON.stringify(area)} },`).join('\n')}
];

// Road distance in units of 100 metres. METRES100[from][to], in the order of HUBS.
export const METRES100 = [
${rows(data.distances, (v) => Math.round(v / 100))}
];

// Drive time on empty roads, in minutes. MINUTES[from][to], in the order of HUBS.
export const MINUTES = [
${rows(data.durations, (v) => Math.round(v / 60))}
];
`);
console.log(`Wrote ${HUBS.length} meeting points.`);
