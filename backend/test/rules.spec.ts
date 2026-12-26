import { nextDecision, occurrences, expired, windowState } from '../src/meetings/rules';

describe('Admission and scheduling', () => {
  it('opens on the 15-minute boundary', () => {
    expect(windowState(900001, 0)).toBe('UPCOMING');
    expect(windowState(900000, 0)).toBe('OPEN');
    expect(windowState(900000, 900001)).toBe('OPEN');
  });
  it('uses the extended end time and a grace period', () => {
    expect(expired(200, 900199)).toBe(false);
    expect(expired(200, 900200)).toBe(true);
    expect(expired(600200, 900200)).toBe(false);
  });
  it('rejects invalid recurrences', () => {
    expect(() => occurrences(30, 20, 2)).toThrow();
    expect(() => occurrences(30, 40, 53)).toThrow();
    expect(occurrences(100, 120, 3).map((d) => +d.startTime)).toEqual([100, 604800100, 1209600100]);
  });
  it('requires explicit reopening and excludes duplicate decisions', () => {
    expect(nextDecision('PENDING', 'approve')).toBe('APPROVED');
    expect(nextDecision('APPROVED', 'cancel')).toBeNull();
    expect(nextDecision('APPROVED', 'revoke')).toBe('REVOKED');
    for (const status of ['REJECTED', 'REVOKED']) {
      expect(nextDecision(status, 'approve')).toBeNull();
      expect(nextDecision(status, 'reopen')).toBe('PENDING');
    }
    expect(nextDecision('EXPIRED', 'reopen')).toBeNull();
  });
});
