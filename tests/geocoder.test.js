jest.mock('../config/env', () => ({ geocoderUserAgent: 'test-agent' }));

const { findPlaces } = require('../utils/geocoder');

describe('place search', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('searches Malawi only, and caches repeat lookups', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => [
        { display_name: 'Zomba, Malawi', lat: '-15.38', lon: '35.31' },
        { display_name: 'Broken', lat: 'x', lon: '1' },
      ],
    });

    const expected = [{ name: 'Zomba, Malawi', latitude: -15.38, longitude: 35.31 }];
    expect(await findPlaces('Zomba')).toEqual(expected);
    expect(await findPlaces('zomba')).toEqual(expected);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch.mock.calls[0][0]).toContain('countrycodes=mw');
  });

  test('keeps requests at least a second apart and recovers after a failure', async () => {
    const times = [];
    global.fetch.mockImplementation(async () => {
      times.push(Date.now());
      if (times.length === 1) throw new Error('network down');
      return { ok: true, json: async () => [] };
    });

    const [first, second] = await Promise.allSettled([findPlaces('Mulanje'), findPlaces('Salima')]);

    expect(first.reason.statusCode).toBe(503);
    expect(second.value).toEqual([]);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(1000);
  });
});
