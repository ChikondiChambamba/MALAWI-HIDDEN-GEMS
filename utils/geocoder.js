const env = require('../config/env');

// OpenStreetMap's Nominatim allows one request per second per application and
// asks clients to cache: https://operations.osmfoundation.org/policies/nominatim/
const SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const MIN_INTERVAL_MS = 1100;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const MAX_WAITING = 8;

const cache = new Map();
let queue = Promise.resolve();
let waiting = 0;
let lastRequestAt = 0;

function unavailable() {
  const error = new Error('Place search is not available right now.');
  error.statusCode = 503;
  return error;
}

async function requestPlaces(name) {
  const delay = lastRequestAt + MIN_INTERVAL_MS - Date.now();

  if (delay > 0) {
    await new Promise((resolve) => { setTimeout(resolve, delay); });
  }

  lastRequestAt = Date.now();
  const params = new URLSearchParams({
    q: name,
    format: 'jsonv2',
    countrycodes: 'mw',
    limit: '4',
    'accept-language': 'en',
  });
  const response = await fetch(`${SEARCH_URL}?${params}`, {
    headers: { 'User-Agent': env.geocoderUserAgent },
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    throw new Error(`Nominatim responded with ${response.status}`);
  }

  return (await response.json())
    .map((place) => ({
      name: String(place.display_name || ''),
      latitude: Number(place.lat),
      longitude: Number(place.lon),
    }))
    .filter((place) => place.name && Number.isFinite(place.latitude) && Number.isFinite(place.longitude))
    // Identical labels give the writer nothing to choose between; keep the best match.
    .filter((place, index, all) => all.findIndex((other) => other.name === place.name) === index);
}

async function findPlaces(name) {
  const key = name.toLowerCase();
  const cached = cache.get(key);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.places;
  }

  if (waiting >= MAX_WAITING) {
    throw unavailable();
  }

  waiting += 1;
  const request = queue.then(() => requestPlaces(name));
  queue = request.catch(() => {});

  try {
    const places = await request;

    if (cache.size >= MAX_CACHE_ENTRIES) {
      cache.delete(cache.keys().next().value);
    }

    cache.set(key, { places, expiresAt: Date.now() + CACHE_TTL_MS });
    return places;
  } catch (error) {
    console.warn('Place search failed:', error.message);
    throw unavailable();
  } finally {
    waiting -= 1;
  }
}

module.exports = {
  findPlaces,
};
