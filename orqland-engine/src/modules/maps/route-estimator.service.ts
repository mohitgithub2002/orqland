import { Injectable, Logger } from '@nestjs/common';
import { mapsConfig } from '@/config/maps.config';
import { haversineKm, type LatLng } from './geo';

export type RouteSource = 'MAPBOX' | 'ESTIMATE';

export interface RouteEstimate {
  distanceKm: number;
  durationMinutes: number;
  source: RouteSource;
}

interface CacheEntry {
  value: RouteEstimate;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 2_000;

/**
 * Driving distance and time between two points. Uses the Mapbox Directions API when MAPBOX_ACCESS_TOKEN is set,
 * and falls back to straight line × road factor at an average city speed when it is not set or Mapbox fails —
 * delivery and booking flows never block on the maps provider.
 */
@Injectable()
export class RouteEstimatorService {
  private readonly logger = new Logger('RouteEstimator');
  private readonly cache = new Map<string, CacheEntry>();

  get mapboxEnabled(): boolean {
    return !!mapsConfig.mapboxAccessToken();
  }

  async estimate(from: LatLng, to: LatLng, opts: { roadFactor?: number } = {}): Promise<RouteEstimate> {
    const key = `${from.lat.toFixed(4)},${from.lng.toFixed(4)}>${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const value = (await this.fromMapbox(from, to)) ?? this.fallback(from, to, opts.roadFactor);
    if (value.source === 'MAPBOX') {
      if (this.cache.size >= MAX_CACHE_ENTRIES) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key, { value, expiresAt: Date.now() + mapsConfig.cacheSeconds * 1000 });
    }
    return value;
  }

  /** Straight line × road factor at the configured city speed (used without a Mapbox token). */
  fallback(from: LatLng, to: LatLng, roadFactor = mapsConfig.fallbackRoadFactor): RouteEstimate {
    const distanceKm = round2(haversineKm(from, to) * roadFactor);
    return { distanceKm, durationMinutes: Math.max(1, Math.round((distanceKm / mapsConfig.fallbackSpeedKmph) * 60)), source: 'ESTIMATE' };
  }

  private async fromMapbox(from: LatLng, to: LatLng): Promise<RouteEstimate | null> {
    const token = mapsConfig.mapboxAccessToken();
    if (!token) return null;
    const coords = `${from.lng},${from.lat};${to.lng},${to.lat}`;
    const url = `${mapsConfig.mapboxBaseUrl}/directions/v5/${mapsConfig.mapboxProfile}/${coords}?overview=false&alternatives=false&access_token=${encodeURIComponent(token)}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(mapsConfig.timeoutMs) });
      if (!res.ok) {
        this.logger.warn(`Mapbox Directions returned HTTP ${res.status}; using the straight-line estimate`);
        return null;
      }
      const body = (await res.json()) as { code?: string; routes?: { distance: number; duration: number }[] };
      const route = body.code === 'Ok' ? body.routes?.[0] : undefined;
      if (!route) return null;
      return { distanceKm: round2(route.distance / 1000), durationMinutes: Math.max(1, Math.round(route.duration / 60)), source: 'MAPBOX' };
    } catch (error) {
      this.logger.warn(`Mapbox Directions failed (${(error as Error).name}); using the straight-line estimate`);
      return null;
    }
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;
