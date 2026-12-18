import type { PrismaService } from '../../src/database/prisma.service.js';
import { journeyManifestSchema } from './journey-manifest.js';
import type { JourneyManifest } from './journey-manifest.js';

export async function cleanupJourneyData(
  prisma: PrismaService,
  input: JourneyManifest,
) {
  const manifest = journeyManifestSchema.parse(input);
  const storeIds = Object.values(manifest.stores).map((store) => store.id);
  const staffIds = Object.values(manifest.staff).map((staff) => staff.id);
  if (new Set(storeIds).size !== 2 || new Set(staffIds).size !== 5)
    throw new Error('Refusing cleanup with duplicate fixture identifiers.');
  for (const [name, store] of Object.entries(manifest.stores)) {
    const expected = `${name === 'store1' ? 'J1' : 'J2'}-${manifest.runId.slice(0, 8)}`;
    if (store.code !== expected)
      throw new Error('Refusing cleanup of unrecognised fixture stores.');
  }
  await prisma.$transaction(
    async (tx) => {
      const stores = await tx.store.findMany({
        where: { id: { in: storeIds } },
      });
      if (
        stores.some(
          (store) =>
            !Object.values(manifest.stores).some(
              (owned) => owned.id === store.id && owned.code === store.code,
            ),
        )
      )
        throw new Error('Fixture store ownership check failed.');
      const profiles = await tx.staffProfile.findMany({
        where: { id: { in: staffIds } },
      });
      if (
        profiles.some(
          (profile) =>
            !profile.displayName.startsWith('Fictional Journey ') ||
            !Object.values(manifest.staff).some(
              (owned) =>
                owned.id === profile.id &&
                owned.authUserId === profile.authUserId,
            ),
        )
      )
        throw new Error('Fixture staff ownership check failed.');
      const purchases = await tx.purchaseRecord.findMany({
        where: { storeId: { in: storeIds } },
        select: { id: true, deviceId: true },
      });
      const claims = await tx.claim.findMany({
        where: {
          purchaseRecordId: { in: purchases.map((purchase) => purchase.id) },
        },
        select: { id: true },
      });
      const claimIds = claims.map((claim) => claim.id);
      if (await tx.attachment.count({ where: { claimId: { in: claimIds } } }))
        throw new Error(
          'Remove journey storage objects before database cleanup; this suite does not exercise uploads.',
        );
      const eventFilter = { event: { claimId: { in: claimIds } } };
      await tx.replyDraft.deleteMany({ where: { claimId: { in: claimIds } } });
      await tx.replyDraftDeletion.deleteMany({
        where: { claimId: { in: claimIds } },
      });
      await tx.notificationPreview.deleteMany({ where: eventFilter });
      await tx.outboxRetryRequest.deleteMany({ where: eventFilter });
      await tx.outboxDeliveryAttempt.deleteMany({ where: eventFilter });
      await tx.outboxEvent.deleteMany({ where: { claimId: { in: claimIds } } });
      await tx.claimHistory.deleteMany({
        where: { claimId: { in: claimIds } },
      });
      await tx.decision.deleteMany({ where: { claimId: { in: claimIds } } });
      await tx.assessment.deleteMany({ where: { claimId: { in: claimIds } } });
      await tx.claim.deleteMany({ where: { id: { in: claimIds } } });
      await tx.purchaseRecord.deleteMany({
        where: { id: { in: purchases.map((purchase) => purchase.id) } },
      });
      await tx.device.deleteMany({
        where: { id: { in: purchases.map((purchase) => purchase.deviceId) } },
      });
      await tx.staffStoreAssignment.deleteMany({
        where: { staffProfileId: { in: staffIds } },
      });
      await tx.staffProfile.deleteMany({ where: { id: { in: staffIds } } });
      await tx.store.deleteMany({ where: { id: { in: storeIds } } });
    },
    { timeout: 15000 },
  );
}
