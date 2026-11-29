import { registerAs } from '@nestjs/config';

const num = (name: string, fallback: number) => {
  const raw = process.env[name];
  const value = raw === undefined || raw === '' ? NaN : Number(raw);
  return Number.isFinite(value) ? value : fallback;
};

/** Mapbox (routing, ETA) for the Orders, Delivery, Bookings and Rentals modules. */
export const mapsConfig = {
  /** Server-side Mapbox token (Directions API). Unset → straight-line estimates, so local development still works. */
  mapboxAccessToken: () => process.env.MAPBOX_ACCESS_TOKEN || null,
  /** mapbox/driving | mapbox/driving-traffic | mapbox/cycling | mapbox/walking */
  mapboxProfile: process.env.MAPBOX_DIRECTIONS_PROFILE || 'mapbox/driving-traffic',
  mapboxBaseUrl: process.env.MAPBOX_BASE_URL || 'https://api.mapbox.com',
  timeoutMs: num('MAPBOX_TIMEOUT_MS', 4000),
  /** Directions results are reused for this long for the same (rounded) start and end. */
  cacheSeconds: num('MAPBOX_ROUTE_CACHE_SECONDS', 300),
  /** Fallback: straight line × road factor at this average city speed. */
  fallbackSpeedKmph: num('ROUTE_FALLBACK_SPEED_KMPH', 20),
  fallbackRoadFactor: num('ROUTE_FALLBACK_ROAD_FACTOR', 1.3),
};

export type MapsConfig = typeof mapsConfig;

export default registerAs('maps', () => mapsConfig);
