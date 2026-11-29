// Recording balances for net worth history: one document per day the app is used.
// Pure: no framework, browser or server imports (browser-reachable).

import type { Store } from "@/lib/data/store";
import { localDateStr } from "@/lib/finance/dates";
import { snapshotsToDrop } from "@/lib/finance/net-worth";
import { accounts, shapeAccount, snapshots } from "./docs";

/**
 * Saves every active account's balance for today: a new document on the day's first call, and
 * afterwards a write only when a balance differs, so the day keeps its last seen values.
 * Never throws: history is a by-product, and a request must not fail over it. (A unique
 * conflict means a concurrent request recorded the day first.)
 */
export async function recordSnapshot(store: Store, now: Date): Promise<void> {
  try {
    const today = localDateStr(now);
    const active = (await accounts(store).find({ isArchived: { $ne: true } })).map(shapeAccount);
    const balances: Record<string, number> = {};
    for (const a of active.sort((x, y) => x._id.localeCompare(y._id))) balances[a._id] = a.balance;

    const col = snapshots(store);
    const existing = await col.findOne({ date: today });
    if (existing) {
      const before = existing.balances ?? {};
      const same = Object.keys(before).length === Object.keys(balances).length && Object.entries(balances).every(([id, cents]) => before[id] === cents);
      if (!same) await col.updateById(existing._id, { $set: { balances } });
      return;
    }
    await col.insert({ date: today, balances });
    // First recording of the day: thin days that have aged out of the daily window
    const drop = snapshotsToDrop((await col.find()).map((s) => s.date), today);
    if (drop.length > 0) await col.deleteMany({ date: { $in: drop } });
  } catch {
    // Swallowed on purpose: see above
  }
}
