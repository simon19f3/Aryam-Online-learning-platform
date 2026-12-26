type Account = { id: string; accountStatus: string; ageCategory: string; emailVerifiedAt: Date | null };
type Consent = {
  status: string;
  policyVersion: string;
  verifiedAt: Date | null;
  revokedAt: Date | null;
};

export async function eligibleUnderPolicy(
  user: Account,
  policy: string | undefined,
  latest: (id: string) => Promise<Consent | null>,
): Promise<boolean> {
  if (user.accountStatus !== 'ACTIVE' || !user.emailVerifiedAt) return false;
  if (user.ageCategory === 'ADULT') return true;
  if (user.ageCategory !== 'MINOR' || !policy?.trim()) return false;
  const consent = await latest(user.id);
  return (
    consent?.status === 'VERIFIED' &&
    consent.policyVersion === policy &&
    !!consent.verifiedAt &&
    !consent.revokedAt
  );
}
