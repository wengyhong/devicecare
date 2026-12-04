import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffAccess } from '../auth/staff-access.service.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  StaffRole,
} from '../generated/prisma/enums.js';
import { RETURN_WINDOW_DAYS } from './claim-policy.js';
import type { CreateClaimInput } from './create-claim.schema.js';
import { assertClaimEligible } from './assert-claim-eligible.js';
import { getBusinessDate } from '../policy/business-date.js';
import type { ListClaimsInput } from './list-claims.schema.js';
import { getClaimReadScope } from './claim-read-scope.js';
import { Prisma } from '../generated/prisma/client.js';

@Injectable()
export class ClaimsService {
  constructor(
    private readonly prisma: PrismaService,

    @Inject(RETURN_WINDOW_DAYS)
    private readonly returnWindowDays: number,
  ) {}

  async findPurchaseForSubmission(
    purchaseRecordId: string,
    staff: StaffAccess,
  ) {
    if (staff.role !== StaffRole.ADMIN && staff.role !== StaffRole.STORE_STAFF)
      throw new ForbiddenException();

    const where =
      staff.role === StaffRole.ADMIN
        ? { id: purchaseRecordId }
        : {
            id: purchaseRecordId,
            storeId: {
              in: staff.storeIds,
            },
          };

    const result = await this.prisma.purchaseRecord.findFirst({
      where,
      select: {
        id: true,
        storeId: true,
        purchasedOn: true,
        warrantyMonths: true,
      },
    });

    if (result === null) {
      throw new NotFoundException('Purchase not found');
    }

    return result;
  }

  async create(input: CreateClaimInput, staff: StaffAccess) {
    const record = await this.findPurchaseForSubmission(
      input.purchaseRecordId,
      staff,
    );

    const purchaseDate = record.purchasedOn.toISOString().slice(0, 10);

    const evaluationDate = getBusinessDate(new Date());

    assertClaimEligible(
      input.type,
      purchaseDate,
      evaluationDate,
      record.warrantyMonths,
      this.returnWindowDays,
    );

    return this.prisma.claim.create({
      data: {
        purchaseRecordId: record.id,
        submittedById: staff.staffId,
        type: input.type,
        description: input.description,
        status: ClaimStatus.SUBMITTED,
        version: 1,
        history: {
          create: {
            actorId: staff.staffId,
            claimVersion: 1,
            action: ClaimHistoryAction.CLAIM_SUBMITTED,
            fromStatus: null,
            toStatus: ClaimStatus.SUBMITTED,
            changes: {
              purchaseRecordId: record.id,
              type: input.type,
              description: input.description,
              policyVersion: 'v1',
              evaluationDate,
              purchaseDate,
              warrantyMonths: record.warrantyMonths,
              returnWindowDays: this.returnWindowDays,
            },
          },
        },
      },
    });
  }

  async list(input: ListClaimsInput, staff: StaffAccess) {
    const where = {
      AND: [
        getClaimReadScope(staff),
        input.status ? { status: input.status } : {},
      ],
    };

    const [items, total] = await this.prisma.$transaction(
      [
        this.prisma.claim.findMany({
          where,
          skip: (input.page - 1) * input.pageSize,
          take: input.pageSize,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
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
        }),
        this.prisma.claim.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return { items, total, page: input.page, pageSize: input.pageSize };
  }

  async findDetails(claimId: string, staff: StaffAccess) {
    const where = {
      AND: [getClaimReadScope(staff), { id: claimId }],
    };

    const record = await this.prisma.claim.findFirst({
      where,
      select: {
        id: true,
        type: true,
        status: true,
        description: true,
        version: true,
        createdAt: true,
        updatedAt: true,
        resolvedAt: true,
        purchaseRecord: {
          select: {
            id: true,
            purchasedOn: true,
            warrantyMonths: true,
            device: {
              select: {
                serialNumber: true,
                brand: true,
                modelName: true,
              },
            },
            store: {
              select: {
                code: true,
                name: true,
              },
            },
          },
        },
      },
    });

    if (record === null) {
      throw new NotFoundException('Claim not found');
    }

    return record;
  }
}
