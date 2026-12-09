import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import {
  ASSESSMENT_SLA_HOURS,
  DASHBOARD_QUEUE_LIMIT,
} from './dashboard-policy.js';
import { StaffAccess } from '../auth/staff-access.service.js';
import { ClaimStatus, Prisma } from '../generated/prisma/client.js';
import { getClaimReadScope } from '../claims/claim-read-scope.js';
import { getOverdueAssessmentFilter } from './overdue-assessment-filter.js';
import { getDashboardQueueFilter } from './dashboard-queue-filter.js';
import { DashboardSummary } from './dashboard-summary.js';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,

    @Inject(ASSESSMENT_SLA_HOURS)
    private readonly assessmentSlaHours: number,
  ) {}

  async countOpenClaims(
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    const scope = getClaimReadScope(staff);

    return await database.claim.count({
      where: {
        AND: [
          scope,
          {
            status: {
              not: ClaimStatus.RESOLVED,
            },
          },
        ],
      },
    });
  }

  async countClaimsByStatus(
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ): Promise<Record<ClaimStatus, number>> {
    const scope = getClaimReadScope(staff);

    const groups = await database.claim.groupBy({
      by: ['status'],
      where: scope,
      _count: { _all: true },
    });
    const counts: Record<ClaimStatus, number> = {
      [ClaimStatus.SUBMITTED]: 0,
      [ClaimStatus.ASSESSMENT]: 0,
      [ClaimStatus.DECISION_PENDING]: 0,
      [ClaimStatus.ACTION_IN_PROGRESS]: 0,
      [ClaimStatus.RESOLVED]: 0,
    };

    for (const group of groups) {
      counts[group.status] = group._count._all;
    }

    return counts;
  }

  async countOverdueAssessments(
    staff: StaffAccess,
    referenceTime: Date,
    database: Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    const scope = getClaimReadScope(staff);

    const overdueFilter = getOverdueAssessmentFilter(
      referenceTime,
      this.assessmentSlaHours,
    );

    const result = await database.claim.count({
      where: {
        AND: [overdueFilter, scope],
      },
    });

    return result;
  }

  async findWorkQueue(
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ) {
    const scope = getClaimReadScope(staff);
    const queueFilter = getDashboardQueueFilter(staff.role);

    return database.claim.findMany({
      where: {
        AND: [scope, queueFilter],
      },
      //createdAt determines the age order. The UUID only breaks ties when two claims have exactly the same timestamp.
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: DASHBOARD_QUEUE_LIMIT,
      select: {
        id: true,
        type: true,
        status: true,
        createdAt: true,
        purchaseRecord: {
          select: {
            device: { select: { serialNumber: true } },
            store: { select: { code: true, name: true } },
          },
        },
      },
    });
  }

  async countWorkQueue(
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    const scope = getClaimReadScope(staff);
    const queueFilter = getDashboardQueueFilter(staff.role);

    const result = await database.claim.count({
      where: {
        AND: [queueFilter, scope],
      },
    });

    return result;
  }

  async countClaimsByPurchase(
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ) {
    const scope = getClaimReadScope(staff);

    return await database.claim.groupBy({
      by: ['purchaseRecordId'],
      where: scope,
      _count: { _all: true },
    });
  }

  async findPurchaseStores(
    purchaseIds: string[],
    database: Prisma.TransactionClient = this.prisma,
  ) {
    return await database.purchaseRecord.findMany({
      where: {
        id: { in: purchaseIds },
      },
      select: {
        id: true,
        store: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
      },
    });
  }

  async countClaimsByStore(
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ): Promise<
    Array<{ storeId: string; code: string; name: string; count: number }>
  > {
    const groups = await this.countClaimsByPurchase(staff, database);

    if (groups.length === 0) return [];

    const purchaseIds = groups.map((group) => group.purchaseRecordId);
    const purchases = await this.findPurchaseStores(purchaseIds, database);
    const purchaseById = new Map(
      purchases.map((purchase) => [purchase.id, purchase]),
    );

    const storeCount = new Map<
      string,
      { storeId: string; code: string; name: string; count: number }
    >();

    for (const group of groups) {
      const purchase = purchaseById.get(group.purchaseRecordId);

      if (purchase === undefined) {
        throw new Error(
          `Missing purchase ${group.purchaseRecordId} while counting claims by store.`,
        );
      }

      const store = purchase.store;
      const existing = storeCount.get(store.id);

      if (existing) {
        existing.count += group._count._all;
      } else {
        storeCount.set(store.id, {
          storeId: store.id,
          code: store.code,
          name: store.name,
          count: group._count._all,
        });
      }
    }

    return [...storeCount.values()].sort((a, b) =>
      a.code.localeCompare(b.code),
    );
  }

  async findResolvedClaimTimes(
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ) {
    const scope = getClaimReadScope(staff);

    return database.claim.findMany({
      where: {
        AND: [
          scope,
          {
            status: ClaimStatus.RESOLVED,
            resolvedAt: { not: null },
          },
        ],
      },
      select: {
        createdAt: true,
        resolvedAt: true,
      },
    });
  }

  async averageResolutionHours(
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ): Promise<number | null> {
    const rows = await this.findResolvedClaimTimes(staff, database);

    if (rows.length === 0) return null;

    let totalMilliseconds = 0;

    for (const row of rows) {
      if (row.resolvedAt === null) throw new Error('this should not be null');

      totalMilliseconds += row.resolvedAt.getTime() - row.createdAt.getTime();
    }

    return totalMilliseconds / rows.length / 3_600_000;
  }

  async readSummary(
    staff: StaffAccess,
    referenceTime: Date,
    database: Prisma.TransactionClient,
  ): Promise<DashboardSummary> {
    const openClaims = await this.countOpenClaims(staff, database);

    const claimsByStatus = await this.countClaimsByStatus(staff, database);

    const claimsByStore = await this.countClaimsByStore(staff, database);

    const overdueAssessments = await this.countOverdueAssessments(
      staff,
      referenceTime,
      database,
    );

    const averageResolutionHours = await this.averageResolutionHours(
      staff,
      database,
    );

    const queueTotal = await this.countWorkQueue(staff, database);

    const queueClaims = await this.findWorkQueue(staff, database);

    return {
      generatedAt: referenceTime.toISOString(),
      assessmentSlaHours: this.assessmentSlaHours,
      openClaims,
      claimsByStatus,
      claimsByStore,
      overdueAssessments,
      averageResolutionHours,
      workQueue: {
        total: queueTotal,
        items: queueClaims.map((claim) => ({
          id: claim.id,
          type: claim.type,
          status: claim.status,
          createdAt: claim.createdAt.toISOString(),
          serialNumber: claim.purchaseRecord.device.serialNumber,
          storeCode: claim.purchaseRecord.store.code,
          storeName: claim.purchaseRecord.store.name,
        })),
      },
    };
  }

  async getSummary(staff: StaffAccess): Promise<DashboardSummary> {
    return this.prisma.$transaction(
      async (tx) => {
        const referenceTime = new Date();

        return this.readSummary(staff, referenceTime, tx);
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
  }
}
