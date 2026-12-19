import { ISyncRepository, SyncChange, SyncRun } from '@api/accounting/domain'

export const MAX_CHANGES_PER_SYNC = 2000
export const STALE_SYNC_MS = 15 * 60_000
export const JOB_LEASE_MS = 5 * 60_000

export async function storeChanges(
  syncs: ISyncRepository,
  run: SyncRun,
  changes: SyncChange[],
): Promise<void> {
  const room = Math.max(0, MAX_CHANGES_PER_SYNC - run.changesStored)
  const stored = changes.slice(0, room)
  if (stored.length > 0) await syncs.addChanges(run.id, stored)
  run.recordChanges(stored.length, changes.length > stored.length)
}
