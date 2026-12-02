import { haversineKm, type LatLng } from './geo';

/** The part of an agent's current delivery still to be driven. `from` is the agent (or the pickup), `to` the drop. */
export interface RouteLeg {
  from: LatLng | null;
  to: LatLng | null;
}

/** The new delivery the agent is asked to take. */
export interface CandidateTrip {
  pickup: LatLng | null;
  dropoff: LatLng | null;
}

/**
 * Shortest distance (km) from point p to the segment a→b. Uses a local equirectangular projection around the segment,
 * accurate enough for city distances.
 */
export function distanceToSegmentKm(p: LatLng, a: LatLng, b: LatLng): number {
  const kmPerDegLat = 111.32;
  const kmPerDegLng = 111.32 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  const ax = 0;
  const ay = 0;
  const bx = (b.lng - a.lng) * kmPerDegLng;
  const by = (b.lat - a.lat) * kmPerDegLat;
  const px = (p.lng - a.lng) * kmPerDegLng;
  const py = (p.lat - a.lat) * kmPerDegLat;
  const len2 = bx * bx + by * by;
  if (len2 === 0) return haversineKm(p, a);
  const t = Math.max(0, Math.min(1, ((px - ax) * bx + (py - ay) * by) / len2));
  const dx = px - t * bx;
  const dy = py - t * by;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Multi-workspace deliveries (product feedback, Dec 2026): an agent already on a delivery may accept a second one.
 * When the routes overlap — the new pickup and the new drop both lie within `maxDetourKm` of what the agent still has
 * to drive — the agent picks up and drops both. Otherwise the new delivery waits on standby until the current one ends.
 *
 * Unknown coordinates never count as overlapping (the safe choice is standby).
 */
export function routesOverlap(current: RouteLeg, next: CandidateTrip, maxDetourKm: number): boolean {
  if (!current.from || !current.to || !next.pickup || !next.dropoff) return false;
  return distanceToSegmentKm(next.pickup, current.from, current.to) <= maxDetourKm && distanceToSegmentKm(next.dropoff, current.from, current.to) <= maxDetourKm;
}
