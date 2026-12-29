// The cities /editions can name. A shipping address is matched to one of these
// by country, state and town, so nothing a buyer typed ever reaches the page.
// A town that isn't listed shows as its region (see PLACES in
// build-editions.mjs) until it is added here.

const US = 'United States', UK = 'United Kingdom';

// label → [longitude, latitude, country]. US and Canadian labels end in the
// state or province, which is also what an address is matched on.
export const CITIES = {
  'New York, NY': [-74.006, 40.713, US],
  'Ellenville, NY': [-74.396, 41.717, US],
  'Bridgeport, CT': [-73.195, 41.187, US],
  'Wilton, CT': [-73.438, 41.195, US],
  'Cherry Hill, NJ': [-75.03, 39.935, US],
  'Hackensack, NJ': [-74.043, 40.886, US],
  'Mendham, NJ': [-74.6, 40.776, US],
  'Union, NJ': [-74.263, 40.698, US],
  'Vauxhall, NJ': [-74.284, 40.719, US],
  'Washington, DC': [-77.037, 38.907, US],
  'Capitol Heights, MD': [-76.916, 38.885, US],
  'Silver Spring, MD': [-77.027, 38.991, US],
  'Waldorf, MD': [-76.939, 38.624, US],
  'Fairfax, VA': [-77.306, 38.846, US],
  'Raleigh, NC': [-78.638, 35.78, US],
  'Jacksonville, FL': [-81.656, 30.332, US],
  'Sugar Hill, GA': [-84.034, 34.107, US],
  'Nashua, NH': [-71.468, 42.765, US],
  'Chicago, IL': [-87.63, 41.878, US],
  'Oak Brook, IL': [-87.929, 41.833, US],
  'Austin, TX': [-97.743, 30.267, US],
  'Bee Cave, TX': [-97.945, 30.308, US],
  'Houston, TX': [-95.37, 29.76, US],
  'Midlothian, TX': [-96.994, 32.482, US],
  'Pearland, TX': [-95.286, 29.564, US],
  'Los Angeles, CA': [-118.244, 34.052, US],
  'Richmond, CA': [-122.348, 37.936, US],
  'Sacramento, CA': [-121.494, 38.582, US],
  'Seattle, WA': [-122.332, 47.606, US],
  'Toronto, ON': [-79.383, 43.653, 'Canada'],
  London: [-0.128, 51.507, UK],
  Ware: [-0.032, 51.811, UK],
  Paris: [2.352, 48.857, 'France'],
  Cesson: [2.6, 48.563, 'France'],
  'L’Haÿ-les-Roses': [2.337, 48.779, 'France'],
  Brussels: [4.352, 50.847, 'Belgium'],
  Berlin: [13.405, 52.52, 'Germany'],
  Lagos: [3.38, 6.524, 'Nigeria'],
};

// Boroughs, districts and other spellings that are one city on the map.
const ALIASES = {
  'US/NY/brooklyn': 'New York, NY',
  'US/NY/rosedale': 'New York, NY',
  'US/CA/lake balboa': 'Los Angeles, CA',
  'US/CA/north hollywood': 'Los Angeles, CA',
  'BE//bruxelles': 'Brussels',
};

const CODES = { [US]: 'US', Canada: 'CA', [UK]: 'GB', France: 'FR', Belgium: 'BE', Germany: 'DE', Nigeria: 'NG' };
const fold = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
const key = (country, state, town) => `${country}/${state}/${fold(town)}`;

const index = new Map(Object.entries(ALIASES).map(([k, v]) => [key(...k.split('/')), v]));
for (const [label, [, , country]] of Object.entries(CITIES)) {
  const [town, state = ''] = label.split(', ');
  index.set(key(CODES[country], state, town), label);
}

/** The listed city an address is in, or null. */
export function listedCity(addr) {
  const country = addr?.countryCodeV2;
  const state = country === 'US' || country === 'CA' ? addr.provinceCode : '';
  return index.get(key(country, state, addr?.city)) ?? null;
}
