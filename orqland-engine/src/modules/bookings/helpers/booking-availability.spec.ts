import { firstConflict, preparationOpensAt, rangesOverlap } from './booking-availability';

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 10, h, m));

describe('rangesOverlap', () => {
  it('detects an overlap', () => {
    expect(rangesOverlap({ start: at(10), end: at(11) }, { start: at(10, 30), end: at(11, 30) })).toBe(true);
  });
  it('treats back-to-back bookings as free', () => {
    expect(rangesOverlap({ start: at(10), end: at(11) }, { start: at(11), end: at(12) })).toBe(false);
  });
  it('detects a range inside another', () => {
    expect(rangesOverlap({ start: at(9), end: at(13) }, { start: at(10), end: at(11) })).toBe(true);
  });
});

describe('firstConflict', () => {
  it('returns the conflicting booking', () => {
    const taken = [
      { id: 'a', start: at(9), end: at(10) },
      { id: 'b', start: at(12), end: at(13) },
    ];
    expect(firstConflict({ start: at(12, 30), end: at(13, 30) }, taken)?.id).toBe('b');
    expect(firstConflict({ start: at(10), end: at(12) }, taken)).toBeNull();
  });
});

describe('preparationOpensAt', () => {
  it('opens one hour before the start', () => {
    expect(preparationOpensAt(at(15), 60).toISOString()).toBe(at(14).toISOString());
  });
});
