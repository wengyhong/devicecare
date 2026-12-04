import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { StaffAuthGuard } from '../auth/staff-auth.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CreateClaimInput, createClaimSchema } from './create-claim.schema.js';
import type { StaffRequest } from '../auth/staff-request.js';
import { ClaimsService } from './claims.service.js';
import { listClaimsSchema } from './list-claims.schema.js';
import type { ListClaimsInput } from './list-claims.schema.js';
import { beginAssessmentSchema } from './begin-assessment.schema.js';
import type { BeginAssessmentInput } from './begin-assessment.schema.js';
import { completeAssessmentSchema } from './complete-assessment.schema.js';
import type { CompleteAssessmentInput } from './complete-assessment.schema.js';
import { recordDecisionSchema } from './record-decision.schema.js';
import type { RecordDecisionInput } from './record-decision.schema.js';
import { completeActionSchema } from './complete-action.schema.js';
import type { CompleteActionInput } from './complete-action.schema.js';
import { z } from 'zod';
import {
  AssignAssessorInput,
  assignAssessorSchema,
} from './assign-assessor.schema.js';

@Controller('claims')
@UseGuards(StaffAuthGuard)
export class ClaimsController {
  constructor(private readonly claimService: ClaimsService) {}

  @Get('assignable-assessors')
  async listAssignableAssessors(@Req() request: StaffRequest) {
    if (!request.staff) throw new UnauthorizedException();
    const assessors = await this.claimService.listAssignableAssessors(
      request.staff,
    );
    return assessors.map((assessor) => ({
      id: assessor.id,
      displayName: assessor.displayName,
    }));
  }

  @Get()
  async list(
    @Query(new ZodValidationPipe(listClaimsSchema))
    input: ListClaimsInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();
    const result = await this.claimService.list(input, request.staff);
    return {
      items: result.items.map((claim) => ({
        id: claim.id,
        type: claim.type,
        status: claim.status,
        createdAt: claim.createdAt.toISOString(),
        serialNumber: claim.purchaseRecord.device.serialNumber,
        store: {
          code: claim.purchaseRecord.store.code,
          name: claim.purchaseRecord.store.name,
        },
      })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    };
  }

  @Post()
  async create(
    @Body(new ZodValidationPipe(createClaimSchema))
    input: CreateClaimInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    const claim = await this.claimService.create(input, request.staff);

    return {
      id: claim.id,
      purchaseRecordId: claim.purchaseRecordId,
      type: claim.type,
      status: claim.status,
      description: claim.description,
      version: claim.version,
      createdAt: claim.createdAt.toISOString(),
    };
  }

  @Get(':id/history')
  async findHistory(
    @Param('id', new ParseUUIDPipe()) claimId: string,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();
    const history = await this.claimService.findHistory(claimId, request.staff);
    return history.map((entry) => ({
      id: entry.id,
      claimVersion: entry.claimVersion,
      action: entry.action,
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      createdAt: entry.createdAt.toISOString(),
      actor: { id: entry.actor.id, displayName: entry.actor.displayName },
      changes: entry.changes,
    }));
  }

  @Get(':id')
  async findDetails(
    @Param('id', new ParseUUIDPipe())
    claimId: string,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    const response = await this.claimService.findDetails(
      claimId,
      request.staff,
    );
    const completionEvent = response.history[0];
    const completion =
      completionEvent === undefined
        ? null
        : {
            completionDetails: z
              .object({
                completionDetails: completeActionSchema.shape.completionDetails,
              })
              .parse(completionEvent.changes).completionDetails,
            completedAt: completionEvent.createdAt.toISOString(),
            completedBy: {
              id: completionEvent.actor.id,
              displayName: completionEvent.actor.displayName,
            },
          };

    return {
      id: response.id,
      type: response.type,
      status: response.status,
      description: response.description,
      completion,
      version: response.version,
      createdAt: response.createdAt.toISOString(),
      updatedAt: response.updatedAt.toISOString(),
      resolvedAt: response.resolvedAt?.toISOString() ?? null,
      decision:
        response.decision === null
          ? null
          : {
              id: response.decision.id,
              outcome: response.decision.outcome,
              rejectionReason: response.decision.rejectionReason,
              createdAt: response.decision.createdAt.toISOString(),
              decidedBy: {
                id: response.decision.decidedBy.id,
                displayName: response.decision.decidedBy.displayName,
              },
            },
      assignedAssessor:
        response.assignedAssessor === null
          ? null
          : {
              id: response.assignedAssessor.id,
              displayName: response.assignedAssessor.displayName,
            },
      assessment:
        response.assessment === null
          ? null
          : {
              id: response.assessment.id,
              assessorId: response.assessment.assessorId,
              findings: response.assessment.findings,
              createdAt: response.assessment.createdAt.toISOString(),
              assessor: {
                id: response.assessment.assessor.id,
                displayName: response.assessment.assessor.displayName,
              },
            },
      purchase: {
        id: response.purchaseRecord.id,
        purchasedOn: response.purchaseRecord.purchasedOn
          .toISOString()
          .slice(0, 10),
        warrantyMonths: response.purchaseRecord.warrantyMonths,
        device: response.purchaseRecord.device,
        store: response.purchaseRecord.store,
      },
    };
  }

  @Post(':id/decision')
  async recordDecision(
    @Param('id', new ParseUUIDPipe()) claimId: string,
    @Body(new ZodValidationPipe(recordDecisionSchema))
    input: RecordDecisionInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();
    const claim = await this.claimService.recordDecision(
      claimId,
      input,
      request.staff,
    );
    return {
      id: claim.id,
      status: claim.status,
      version: claim.version,
      resolvedAt: claim.resolvedAt?.toISOString() ?? null,
      decision: {
        id: claim.decision.id,
        outcome: claim.decision.outcome,
        rejectionReason: claim.decision.rejectionReason,
        decidedById: claim.decision.decidedById,
        createdAt: claim.decision.createdAt.toISOString(),
      },
    };
  }

  @Patch(':id/action/complete')
  async completeAction(
    @Param('id', new ParseUUIDPipe()) claimId: string,
    @Body(new ZodValidationPipe(completeActionSchema))
    input: CompleteActionInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();
    const claim = await this.claimService.completeAction(
      claimId,
      input,
      request.staff,
    );
    return {
      id: claim.id,
      status: claim.status,
      version: claim.version,
      resolvedAt: claim.resolvedAt.toISOString(),
    };
  }

  @Patch(':id/assessment/complete')
  async completeAssessment(
    @Param('id', new ParseUUIDPipe()) claimId: string,
    @Body(new ZodValidationPipe(completeAssessmentSchema))
    input: CompleteAssessmentInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();
    const claim = await this.claimService.completeAssessment(
      claimId,
      input,
      request.staff,
    );
    return {
      id: claim.id,
      status: claim.status,
      version: claim.version,
      assignedAssessorId: claim.assignedAssessorId,
      assessment: {
        id: claim.assessment.id,
        assessorId: claim.assessment.assessorId,
        findings: claim.assessment.findings,
        createdAt: claim.assessment.createdAt.toISOString(),
      },
    };
  }

  @Patch(':id/assessment/start')
  async beginAssessment(
    @Param('id', new ParseUUIDPipe()) claimId: string,
    @Body(new ZodValidationPipe(beginAssessmentSchema))
    input: BeginAssessmentInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();
    const claim = await this.claimService.beginAssessment(
      claimId,
      input,
      request.staff,
    );
    return {
      id: claim.id,
      status: claim.status,
      version: claim.version,
      assignedAssessorId: claim.assignedAssessorId,
    };
  }

  @Patch(':id/assessor')
  async assignAssessor(
    @Param('id', new ParseUUIDPipe())
    claimId: string,
    @Body(new ZodValidationPipe(assignAssessorSchema))
    input: AssignAssessorInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    const claim = await this.claimService.assignAssessor(
      claimId,
      input,
      request.staff,
    );

    return {
      id: claim.id,
      status: claim.status,
      version: claim.version,
      assignedAssessorId: claim.assignedAssessorId,
    };
  }
}
