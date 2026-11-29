import { RouteEstimatorService } from './route-estimator.service';

describe('RouteEstimatorService', () => {
  const from = { lat: 13.0418, lng: 80.2341 };
  const to = { lat: 13.0827, lng: 80.2707 };
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.MAPBOX_ACCESS_TOKEN;
  });

  it('falls back to straight line × road factor at city speed without a token', async () => {
    const r = await new RouteEstimatorService().estimate(from, to);
    expect(r.source).toBe('ESTIMATE');
    expect(r.distanceKm).toBeGreaterThan(7);
    expect(r.distanceKm).toBeLessThan(8.5);
    expect(r.durationMinutes).toBe(Math.round((r.distanceKm / 20) * 60));
  });

  it('uses Mapbox Directions when a token is set, and caches the route', async () => {
    process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ code: 'Ok', routes: [{ distance: 9450, duration: 1260 }] }) });
    global.fetch = fetchMock as never;
    const svc = new RouteEstimatorService();
    expect(await svc.estimate(from, to)).toEqual({ distanceKm: 9.45, durationMinutes: 21, source: 'MAPBOX' });
    await svc.estimate(from, to);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/directions/v5/mapbox/driving-traffic/80.2341,13.0418;80.2707,13.0827');
  });

  it('falls back when Mapbox fails', async () => {
    process.env.MAPBOX_ACCESS_TOKEN = 'pk.test';
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401 }) as never;
    expect((await new RouteEstimatorService().estimate(from, to)).source).toBe('ESTIMATE');
  });
});
