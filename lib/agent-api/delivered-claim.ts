type ClaimRow = { status: string; claimedAt?: Date | null; releasedAt: Date | null; deliveredAt?: Date | null };

/**
 * The claim the fix was delivered under (#432, #claims). Several agents may
 * hold an issue: of its live claims, the one that delivered last (the linked
 * work is its delivery), else the longest-standing. With none live, once a pull
 * request is linked, the last claim let go after delivery: a delivered fix stays
 * where it got to when its agent lets go (#one-status), so its review and credit still
 * follow that claim. Pass claims with `claimedAt` and
 * `deliveredAt` selected.
 */
export function deliveredClaim<C extends ClaimRow>(bug: { pullRequestUrl: string | null; claims: readonly C[] }): C | null {
  const live = bug.claims.filter((c) => c.status === "active" && !c.releasedAt);
  if (live.length) {
    const delivered = live.filter((c) => c.deliveredAt).sort((a, b) => b.deliveredAt!.getTime() - a.deliveredAt!.getTime());
    return delivered[0] ?? [...live].sort((a, b) => (a.claimedAt?.getTime() ?? 0) - (b.claimedAt?.getTime() ?? 0))[0];
  }
  if (!bug.pullRequestUrl) return null;
  const released = bug.claims
    .filter((c) => c.status === "released" && c.claimedAt && c.releasedAt)
    .sort((a, b) => b.releasedAt!.getTime() - a.releasedAt!.getTime());
  return released[0] ?? null;
}
