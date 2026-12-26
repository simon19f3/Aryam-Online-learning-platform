export const windowState = (start: number, clock: number, windowMinutes = 15) =>
  start - clock <= windowMinutes * 60000 ? 'OPEN' : 'UPCOMING';
export const expired = (end: number, clock: number, graceMinutes = 15) =>
  clock >= end + graceMinutes * 60000;
export const nextDecision = (status: string, action: string) => {
  if (status === 'PENDING' && action === 'approve') return 'APPROVED';
  if (status === 'PENDING' && action === 'reject') return 'REJECTED';
  if (status === 'APPROVED' && action === 'revoke') return 'REVOKED';
  if (['REJECTED', 'REVOKED'].includes(status) && action === 'reopen') return 'PENDING';
  if (status === 'PENDING' && action === 'cancel') return 'CANCELLED';
  return null;
};
export function occurrences(start: number, end: number, weeks: number) {
  if (!(start < end) || !Number.isInteger(weeks) || weeks < 1 || weeks > 52)
    throw new RangeError('Invalid series');
  // Nairobi has no seasonal clock changes.
  return Array.from({ length: weeks }, (_, i) => ({
    startTime: new Date(start + i * 604800000),
    endTime: new Date(end + i * 604800000),
  }));
}
