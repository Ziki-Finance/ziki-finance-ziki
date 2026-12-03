"use server";

import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { walletSummary } from "@/lib/coins/ledger";

/** What the Withdraw window shows, in Ziks: what can be withdrawn now. */
export type WithdrawDetails = { available: number };

/**
 * What the Withdraw window shows (#one-payment): the same money as the Withdraw page, the Ziks wallet's withdrawable
 * part, in every workspace. Read when the window opens, so ordinary pages don't pay for it. Your own money only.
 */
export async function withdrawDetailsAction(): Promise<WithdrawDetails> {
  const user = await requireUser();
  const wallet = await walletSummary(prisma, user.id);
  return { available: wallet.withdrawable };
}
