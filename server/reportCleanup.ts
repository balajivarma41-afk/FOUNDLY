import { Timestamp } from 'firebase-admin/firestore';
import { db, PUBLICATION_VERSION, storage } from './security.ts';

const abandonedAfterMs = 30 * 60_000;
const cleanupLeaseMs = 15 * 60_000;

// A retry renews pendingUntil in the same transaction that checks purging.
export async function purgeAbandonedUploads(): Promise<number> {
  const cutoff = Timestamp.fromMillis(Date.now() - abandonedAfterMs);
  const vaults = db.collection('caseVault');
  const candidates = await vaults.where('ready', '==', false)
    .where('createdAt', '<=', cutoff).orderBy('createdAt').limit(20).get();

  let purged = 0;
  for (const { id, ref } of candidates.docs) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) continue;

    try {
      const claim = await db.runTransaction(async (transaction) => {
        const [vault, published] = await transaction.getAll(ref, db.collection('cases').doc(id));
        const data = vault.data();
        const now = Date.now();
        if (!data || published.exists || data.ready !== false || data.activeHandoffId ||
            (data.pendingUntil instanceof Timestamp && data.pendingUntil.toMillis() > now)) {
          return undefined;
        }

        const lease = Timestamp.fromMillis(now + cleanupLeaseMs);
        // Delete draft text and clues when claiming cleanup, even if object deletion must retry.
        transaction.set(ref, {
          publicationVersion: PUBLICATION_VERSION,
          createdAt: data.createdAt,
          ready: false,
          purging: true,
          pendingUntil: lease,
        });
        return lease;
      });
      if (!claim) continue;

      const slots = [1, 2, 3, 4];
      await Promise.all(slots.map((slot) =>
        storage.file('case-originals/' + id + '/' + slot).delete({ ignoreNotFound: true })
      ));

      const deleted = await db.runTransaction(async (transaction) => {
        const current = await transaction.get(ref);
        const lease = current.get('pendingUntil');
        if (current.get('purging') !== true || !(lease instanceof Timestamp) || !lease.isEqual(claim)) {
          return false;
        }
        transaction.delete(ref);
        return true;
      });
      if (deleted) purged += 1;
    } catch {
      console.warn('Abandoned report cleanup will retry.');
    }
  }
  return purged;
}
