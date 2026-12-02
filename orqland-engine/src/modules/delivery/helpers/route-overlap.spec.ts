import { distanceToSegmentKm, routesOverlap } from './route-overlap';

// Bengaluru: MG Road → Indiranagar runs roughly east.
const mgRoad = { lat: 12.9756, lng: 77.6066 };
const indiranagar = { lat: 12.9784, lng: 77.6408 };
const halasuru = { lat: 12.9767, lng: 77.6207 }; // on the way
const domlur = { lat: 12.9609, lng: 77.6387 }; // ~2 km south of the end
const yelahanka = { lat: 13.1007, lng: 77.5963 }; // far north

describe('distanceToSegmentKm', () => {
  it('is ~0 for a point on the segment', () => {
    expect(distanceToSegmentKm(halasuru, mgRoad, indiranagar)).toBeLessThan(0.3);
  });
  it('measures to the nearest end when the point is beyond it', () => {
    expect(distanceToSegmentKm(yelahanka, mgRoad, indiranagar)).toBeGreaterThan(13);
  });
});

describe('routesOverlap', () => {
  it('overlaps when the new pickup and drop are both along the current route', () => {
    expect(routesOverlap({ from: mgRoad, to: indiranagar }, { pickup: halasuru, dropoff: indiranagar }, 2)).toBe(true);
  });
  it('allows a small detour', () => {
    expect(routesOverlap({ from: mgRoad, to: indiranagar }, { pickup: halasuru, dropoff: domlur }, 2.5)).toBe(true);
  });
  it('does not overlap when the drop is in a different direction', () => {
    expect(routesOverlap({ from: mgRoad, to: indiranagar }, { pickup: halasuru, dropoff: yelahanka }, 2)).toBe(false);
  });
  it('is false when any coordinate is unknown', () => {
    expect(routesOverlap({ from: null, to: indiranagar }, { pickup: halasuru, dropoff: indiranagar }, 2)).toBe(false);
    expect(routesOverlap({ from: mgRoad, to: indiranagar }, { pickup: halasuru, dropoff: null }, 2)).toBe(false);
  });
});
