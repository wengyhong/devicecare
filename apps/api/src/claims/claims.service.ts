import {
  ConflictException,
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
  DecisionOutcome,
  StaffRole,
} from '../generated/prisma/enums.js';
import { RETURN_WINDOW_DAYS } from './claim-policy.js';
import type { CreateClaimInput } from './create-claim.schema.js';
import { assertClaimEligible } from './assert-claim-eligible.js';
import { getBusinessDate } from '../policy/business-date.js';
import type { ListClaimsInput } from './list-claims.schema.js';
import { getClaimReadScope } from './claim-read-scope.js';
import { Prisma } from '../generated/prisma/client.js';
import type { AssignAssessorInput } from './assign-assessor.schema.js';
import type { BeginAssessmentInput } from './begin-assessment.schema.js';
import { CompleteAssessmentInput } from './complete-assessment.schema.js';
import type { RecordDecisionInput } from './record-decision.schema.js';
import type { CompleteActionInput } from './complete-action.schema.js';
import { OutboxService } from '../automation/outbox.service.js';

@Injectable()
export class ClaimsService {
  constructor(
    private readonly prisma: PrismaService,

    @Inject(RETURN_WINDOW_DAYS)
    private readonly returnWindowDays: number,

    private readonly outbox: OutboxService,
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

    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.claim.create({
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

      await this.outbox.enqueueClaimSubmitted(
        claim.id,
        record.storeId,
        claim.createdAt,
        tx,
      );

      return claim;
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

  async findHistory(claimId: string, staff: StaffAccess) {
    const record = await this.prisma.claim.findFirst({
      where: { AND: [getClaimReadScope(staff), { id: claimId }] },
      select: {
        history: {
          orderBy: { claimVersion: 'desc' },
          select: {
            id: true,
            claimVersion: true,
            action: true,
            fromStatus: true,
            toStatus: true,
            createdAt: true,
            changes: true,
            actor: { select: { id: true, displayName: true } },
          },
        },
      },
    });
    if (record === null) throw new NotFoundException('Claim not found');
    return record.history;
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
        assignedAssessor: { select: { id: true, displayName: true } },
        history: {
          where: { action: ClaimHistoryAction.ACTION_COMPLETED },
          orderBy: { claimVersion: 'desc' },
          take: 1,
          select: {
            changes: true,
            createdAt: true,
            actor: { select: { id: true, displayName: true } },
          },
        },
        decision: {
          select: {
            id: true,
            outcome: true,
            rejectionReason: true,
            createdAt: true,
            decidedBy: { select: { id: true, displayName: true } },
          },
        },
        assessment: {
          select: {
            id: true,
            assessorId: true,
            findings: true,
            createdAt: true,
            assessor: { select: { id: true, displayName: true } },
          },
        },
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

  async listAssignableAssessors(staff: StaffAccess) {
    if (staff.role !== StaffRole.ADMIN) throw new ForbiddenException();

    return this.prisma.staffProfile.findMany({
      where: {
        role: StaffRole.WAREHOUSE_STAFF,
        isActive: true,
      },
      select: {
        id: true,
        displayName: true,
      },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
    });
  }

  async findAssessorForAssignment(
    assessorId: string,
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ) {
    if (staff.role !== StaffRole.ADMIN) throw new ForbiddenException();

    const response = await database.staffProfile.findFirst({
      where: {
        id: assessorId,
        role: StaffRole.WAREHOUSE_STAFF,
        isActive: true,
      },
      select: {
        id: true,
        displayName: true,
      },
    });

    if (response === null) {
      throw new NotFoundException('Active warehouse assessor not found');
    }

    return response;
  }

  async findClaimForAssignment(
    claimId: string,
    expectedVersion: number,
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ) {
    if (staff.role !== StaffRole.ADMIN) throw new ForbiddenException();

    const response = await database.claim.findUnique({
      where: { id: claimId },
      select: {
        id: true,
        status: true,
        version: true,
        assignedAssessorId: true,
      },
    });

    if (response === null) {
      throw new NotFoundException('Claim not found');
    }

    if (response.version !== expectedVersion) {
      throw new ConflictException('Claim has changed. Refresh and try again');
    }

    if (response.status !== ClaimStatus.SUBMITTED) {
      throw new ConflictException('Only submitted claims can be assigned');
    }

    return response;
  }

  async findClaimForAssessment(
    claimId: string,
    expectedVersion: number,
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ) {
    if (staff.role !== StaffRole.WAREHOUSE_STAFF)
      throw new ForbiddenException();

    const claim = await database.claim.findFirst({
      where: {
        id: claimId,
        assignedAssessorId: staff.staffId,
      },
      select: {
        id: true,
        status: true,
        version: true,
        assignedAssessorId: true,
      },
    });

    if (claim === null) throw new NotFoundException('Claim not found');
    if (claim.version !== expectedVersion) {
      throw new ConflictException('Claim has changed. Refresh and try again');
    }
    if (claim.status !== ClaimStatus.SUBMITTED) {
      throw new ConflictException('Only submitted claims can begin assessment');
    }
    return claim;
  }

  async assignAssessor(
    claimId: string,
    input: AssignAssessorInput,
    staff: StaffAccess,
  ) {
    if (staff.role !== StaffRole.ADMIN) throw new ForbiddenException();

    return this.prisma.$transaction(async (tx) => {
      const claim = await this.findClaimForAssignment(
        claimId,
        input.expectedVersion,
        staff,
        tx,
      );

      const assessor = await this.findAssessorForAssignment(
        input.assessorId,
        staff,
        tx,
      );

      if (claim.assignedAssessorId === assessor.id) return claim;

      if (claim.version === 2_147_483_647) {
        throw new ConflictException('Claim version limit reached');
      }
      const nextVersion = claim.version + 1;

      const updated = await tx.claim.updateMany({
        where: {
          id: claim.id,
          version: input.expectedVersion,
          status: ClaimStatus.SUBMITTED,
        },
        data: {
          assignedAssessorId: assessor.id,
          version: nextVersion,
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException('Claim has changed. Refresh and try again');
      }

      await tx.claimHistory.create({
        data: {
          claimId: claim.id,
          actorId: staff.staffId,
          claimVersion: nextVersion,
          action: ClaimHistoryAction.ASSESSOR_ASSIGNED,
          fromStatus: claim.status,
          toStatus: claim.status,
          changes: {
            previousAssessorId: claim.assignedAssessorId,
            assignedAssessorId: assessor.id,
          },
        },
      });

      return {
        ...claim,
        assignedAssessorId: assessor.id,
        version: nextVersion,
      };
    });
  }

  async beginAssessment(
    claimId: string,
    input: BeginAssessmentInput,
    staff: StaffAccess,
  ) {
    if (staff.role !== StaffRole.WAREHOUSE_STAFF)
      throw new ForbiddenException();

    return this.prisma.$transaction(async (tx) => {
      const claim = await this.findClaimForAssessment(
        claimId,
        input.expectedVersion,
        staff,
        tx,
      );
      if (claim.version === 2_147_483_647) {
        throw new ConflictException('Claim version limit reached');
      }
      const nextStatus = ClaimStatus.ASSESSMENT;
      const nextVersion = claim.version + 1;

      const updated = await tx.claim.updateMany({
        where: {
          id: claim.id,
          assignedAssessorId: staff.staffId,
          version: input.expectedVersion,
          status: ClaimStatus.SUBMITTED,
        },
        data: {
          status: nextStatus,
          version: nextVersion,
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Claim has changed. Refresh and try again');
      }

      await tx.claimHistory.create({
        data: {
          claimId: claim.id,
          actorId: staff.staffId,
          claimVersion: nextVersion,
          action: ClaimHistoryAction.ASSESSMENT_STARTED,
          fromStatus: claim.status,
          toStatus: nextStatus,
          changes: { assignedAssessorId: claim.assignedAssessorId },
        },
      });
      return { ...claim, status: nextStatus, version: nextVersion };
    });
  }

  async findClaimForAssessmentCompletion(
    claimId: string,
    expectedVersion: number,
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ) {
    if (staff.role !== StaffRole.WAREHOUSE_STAFF)
      throw new ForbiddenException();

    const claim = await database.claim.findFirst({
      where: {
        id: claimId,
        assignedAssessorId: staff.staffId,
      },
      select: {
        id: true,
        status: true,
        version: true,
        assignedAssessorId: true,
      },
    });

    if (claim === null) throw new NotFoundException('Claim not found');
    if (claim.version !== expectedVersion) {
      throw new ConflictException('Claim has changed. Refresh and try again');
    }
    if (claim.status !== ClaimStatus.ASSESSMENT) {
      throw new ConflictException(
        'Only claims in assessment can have findings completed',
      );
    }
    return claim;
  }

  async findClaimForDecision(
    claimId: string,
    expectedVersion: number,
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ) {
    if (staff.role !== StaffRole.ADMIN) throw new ForbiddenException();

    const claim = await database.claim.findUnique({
      where: { id: claimId },
      select: {
        id: true,
        status: true,
        version: true,
        assessment: { select: { id: true } },
        decision: { select: { id: true } },
        purchaseRecordId: true,
      },
    });

    if (claim === null) throw new NotFoundException('Claim not found');
    if (claim.version !== expectedVersion) {
      throw new ConflictException('Claim has changed. Refresh and try again');
    }
    if (claim.status !== ClaimStatus.DECISION_PENDING) {
      throw new ConflictException(
        'Only decision-pending claims can receive a decision',
      );
    }
    if (claim.assessment === null) {
      throw new ConflictException(
        'A completed assessment is required before recording a decision',
      );
    }
    if (claim.decision !== null) {
      throw new ConflictException('A decision has already been recorded');
    }
    // Keep relation reads sequential: Prisma's three-relation query can queue
    // concurrent work on the transaction's single PostgreSQL connection.
    const purchaseRecord = await database.purchaseRecord.findUniqueOrThrow({
      where: { id: claim.purchaseRecordId },
      select: { storeId: true },
    });
    return {
      id: claim.id,
      status: claim.status,
      version: claim.version,
      assessment: claim.assessment,
      decision: claim.decision,
      purchaseRecord,
    };
  }

  async findClaimForActionCompletion(
    claimId: string,
    expectedVersion: number,
    staff: StaffAccess,
    database: Prisma.TransactionClient = this.prisma,
  ) {
    if (
      staff.role !== StaffRole.ADMIN &&
      staff.role !== StaffRole.WAREHOUSE_STAFF
    )
      throw new ForbiddenException();

    const claim = await database.claim.findFirst({
      where: {
        id: claimId,
        ...(staff.role === StaffRole.WAREHOUSE_STAFF
          ? { assignedAssessorId: staff.staffId }
          : {}),
      },
      select: {
        id: true,
        status: true,
        version: true,
        assignedAssessorId: true,
        resolvedAt: true,
        decision: { select: { id: true, outcome: true } },
      },
    });

    if (claim === null) throw new NotFoundException('Claim not found');
    if (claim.version !== expectedVersion) {
      throw new ConflictException('Claim has changed. Refresh and try again');
    }
    if (claim.status !== ClaimStatus.ACTION_IN_PROGRESS) {
      throw new ConflictException(
        'Only claims with an action in progress can be completed',
      );
    }
    if (
      claim.decision === null ||
      (claim.decision.outcome !== DecisionOutcome.REPAIR &&
        claim.decision.outcome !== DecisionOutcome.REPLACEMENT)
    ) {
      throw new ConflictException(
        'A repair or replacement decision is required before completing an action',
      );
    }
    if (claim.resolvedAt !== null) {
      throw new ConflictException('Claim has already been resolved');
    }
    return claim;
  }

  async completeAction(
    claimId: string,
    input: CompleteActionInput,
    staff: StaffAccess,
  ) {
    if (
      staff.role !== StaffRole.ADMIN &&
      staff.role !== StaffRole.WAREHOUSE_STAFF
    )
      throw new ForbiddenException();

    return this.prisma.$transaction(async (tx) => {
      const claim = await this.findClaimForActionCompletion(
        claimId,
        input.expectedVersion,
        staff,
        tx,
      );
      if (claim.version === 2_147_483_647) {
        throw new ConflictException('Claim version limit reached');
      }
      const nextVersion = claim.version + 1;
      const nextStatus = ClaimStatus.RESOLVED;
      const resolvedAt = new Date();

      const updated = await tx.claim.updateMany({
        where: {
          id: claim.id,
          version: input.expectedVersion,
          status: ClaimStatus.ACTION_IN_PROGRESS,
          resolvedAt: null,
          ...(staff.role === StaffRole.WAREHOUSE_STAFF
            ? { assignedAssessorId: staff.staffId }
            : {}),
        },
        data: { status: nextStatus, version: nextVersion, resolvedAt },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Claim has changed. Refresh and try again');
      }
      await tx.claimHistory.create({
        data: {
          claimId: claim.id,
          actorId: staff.staffId,
          claimVersion: nextVersion,
          action: ClaimHistoryAction.ACTION_COMPLETED,
          fromStatus: claim.status,
          toStatus: nextStatus,
          changes: {
            decisionId: claim.decision!.id,
            outcome: claim.decision!.outcome,
            completionDetails: input.completionDetails,
            resolvedAt: resolvedAt.toISOString(),
          },
        },
      });
      return {
        id: claim.id,
        status: nextStatus,
        version: nextVersion,
        resolvedAt,
      };
    });
  }

  async recordDecision(
    claimId: string,
    input: RecordDecisionInput,
    staff: StaffAccess,
  ) {
    if (staff.role !== StaffRole.ADMIN) throw new ForbiddenException();

    return this.prisma.$transaction(async (tx) => {
      const claim = await this.findClaimForDecision(
        claimId,
        input.expectedVersion,
        staff,
        tx,
      );
      if (claim.version === 2_147_483_647) {
        throw new ConflictException('Claim version limit reached');
      }
      const nextVersion = claim.version + 1;
      const nextStatus =
        input.outcome === DecisionOutcome.REJECTION
          ? ClaimStatus.RESOLVED
          : ClaimStatus.ACTION_IN_PROGRESS;
      const rejectionReason =
        input.outcome === DecisionOutcome.REJECTION
          ? input.rejectionReason
          : null;
      const resolvedAt =
        input.outcome === DecisionOutcome.REJECTION ? new Date() : null;

      const updated = await tx.claim.updateMany({
        where: {
          id: claim.id,
          version: input.expectedVersion,
          status: ClaimStatus.DECISION_PENDING,
        },
        data: {
          status: nextStatus,
          version: nextVersion,
          resolvedAt,
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Claim has changed. Refresh and try again');
      }

      const decision = await tx.decision.create({
        data: {
          claimId: claim.id,
          decidedById: staff.staffId,
          outcome: input.outcome,
          rejectionReason,
        },
      });
      await tx.claimHistory.create({
        data: {
          claimId: claim.id,
          actorId: staff.staffId,
          claimVersion: nextVersion,
          action: ClaimHistoryAction.DECISION_RECORDED,
          fromStatus: claim.status,
          toStatus: nextStatus,
          changes: {
            decisionId: decision.id,
            outcome: decision.outcome,
            rejectionReason: decision.rejectionReason,
            resolvedAt: resolvedAt?.toISOString() ?? null,
          },
        },
      });
      await this.outbox.enqueueDecisionRecorded(
        claim.id,
        claim.purchaseRecord.storeId,
        decision.id,
        decision.outcome,
        decision.createdAt,
        tx,
      );
      return {
        id: claim.id,
        status: nextStatus,
        version: nextVersion,
        resolvedAt,
        decision,
      };
    });
  }

  async completeAssessment(
    claimId: string,
    input: CompleteAssessmentInput,
    staff: StaffAccess,
  ) {
    if (staff.role !== StaffRole.WAREHOUSE_STAFF)
      throw new ForbiddenException();

    return this.prisma.$transaction(async (tx) => {
      const claim = await this.findClaimForAssessmentCompletion(
        claimId,
        input.expectedVersion,
        staff,
        tx,
      );
      if (claim.version === 2_147_483_647) {
        throw new ConflictException('Claim version limit reached');
      }
      const nextStatus = ClaimStatus.DECISION_PENDING;
      const nextVersion = claim.version + 1;

      const updated = await tx.claim.updateMany({
        where: {
          id: claim.id,
          assignedAssessorId: staff.staffId,
          version: input.expectedVersion,
          status: ClaimStatus.ASSESSMENT,
        },
        data: {
          status: nextStatus,
          version: nextVersion,
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Claim has changed. Refresh and try again');
      }

      const assessment = await tx.assessment.create({
        data: {
          claimId: claim.id,
          assessorId: staff.staffId,
          findings: input.findings,
        },
      });

      await tx.claimHistory.create({
        data: {
          claimId: claim.id,
          actorId: staff.staffId,
          claimVersion: nextVersion,
          action: ClaimHistoryAction.ASSESSMENT_COMPLETED,
          fromStatus: claim.status,
          toStatus: nextStatus,
          changes: {
            assessmentId: assessment.id,
            findings: assessment.findings,
          },
        },
      });
      return { ...claim, status: nextStatus, version: nextVersion, assessment };
    });
  }
}
