// The metro areas /editions can name. A shipping address is matched by its
// postcode range, never by the town a buyer typed, so no town reaches the page
// or this public repo. An address outside every range shows as its region (see
// PLACES in build-editions.mjs).

const US = 'United States', UK = 'United Kingdom';

// label → [longitude, latitude, country]
export const CITIES = {
  'New York, NY': [-74.006, 40.713, US],
  'Philadelphia, PA': [-75.165, 39.953, US],
  'Washington, DC': [-77.037, 38.907, US],
  'Raleigh, NC': [-78.638, 35.78, US],
  'Jacksonville, FL': [-81.656, 30.332, US],
  'Atlanta, GA': [-84.388, 33.749, US],
  'Nashua, NH': [-71.468, 42.765, US],
  'Chicago, IL': [-87.63, 41.878, US],
  'Austin, TX': [-97.743, 30.267, US],
  'Dallas, TX': [-96.797, 32.777, US],
  'Houston, TX': [-95.37, 29.76, US],
  'Los Angeles, CA': [-118.244, 34.052, US],
  'San Francisco, CA': [-122.419, 37.775, US],
  'Sacramento, CA': [-121.494, 38.582, US],
  'Seattle, WA': [-122.332, 47.606, US],
  'Toronto, ON': [-79.383, 43.653, 'Canada'],
  London: [-0.128, 51.507, UK],
  Paris: [2.352, 48.857, 'France'],
  Brussels: [4.352, 50.847, 'Belgium'],
  Berlin: [13.405, 52.52, 'Germany'],
  Lagos: [3.38, 6.524, 'Nigeria'],
};

// country → [metro, postcode prefixes]. US prefixes are the first three ZIP
// digits; a range is written "100-119".
const RANGES = {
  US: [
    ['New York, NY', '066 068-079 085-089 100-119 124-127'],
    ['Philadelphia, PA', '080-084 189-194'],
    ['Washington, DC', '200-209 220-223'],
    ['Raleigh, NC', '275-277'],
    ['Jacksonville, FL', '320 322'],
    ['Atlanta, GA', '300-303 305'],
    ['Nashua, NH', '030-031'],
    ['Chicago, IL', '600-608'],
    ['Austin, TX', '786-787'],
    ['Dallas, TX', '750-753 760-761'],
    ['Houston, TX', '770-775'],
    ['Los Angeles, CA', '900-918'],
    ['San Francisco, CA', '940-951'],
    ['Sacramento, CA', '956-958'],
    ['Seattle, WA', '980-981'],
  ],
  CA: [['Toronto, ON', 'M']],
  FR: [['Paris', '75 77 78 91-95']],
  BE: [['Brussels', '1']],
  DE: [['Berlin', '10 12-14']],
};

const expand = (list) => list.split(' ').flatMap((part) => {
  const [from, to] = part.split('-');
  if (!to) return [from];
  return Array.from({ length: to - from + 1 }, (_, i) => String(+from + i).padStart(from.length, '0'));
});

/** The listed metro area an address is in, or null. */
export function metroFor(addr) {
  const zip = String(addr?.zip ?? '').trim().toUpperCase();
  for (const [metro, list] of RANGES[addr?.countryCodeV2] ?? []) {
    if (expand(list).some((p) => zip.startsWith(p))) return metro;
  }
  return null;
}
