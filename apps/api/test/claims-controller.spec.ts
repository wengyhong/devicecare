import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { StaffAuthGuard } from '../src/auth/staff-auth.guard.js';
import type { StaffRequest } from '../src/auth/staff-request.js';
import { ClaimsController } from '../src/claims/claims.controller.js';
import { ClaimsService } from '../src/claims/claims.service.js';
import type { CreateClaimInput } from '../src/claims/create-claim.schema.js';
import {
  ClaimStatus,
  ClaimType,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('ClaimsController', () => {
  const input: CreateClaimInput = {
    purchaseRecordId: '11111111-1111-4111-8111-111111111111',
    type: ClaimType.WARRANTY,
    description: 'Fictional device does not power on.',
  };
  const staff: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.STORE_STAFF,
    storeIds: ['33333333-3333-4333-8333-333333333333'],
  };
  const claim = {
    id: '44444444-4444-4444-8444-444444444444',
    ...input,
    submittedById: staff.staffId,
    assignedAssessorId: null,
    status: ClaimStatus.SUBMITTED,
    version: 1,
    resolvedAt: null,
    createdAt: new Date('2026-12-03T12:00:00.000+08:00'),
    updatedAt: new Date('2026-12-03T12:00:00.000+08:00'),
  };
  const create = jest.fn<ClaimsService['create']>();
  const list = jest.fn<ClaimsService['list']>();
  const findDetails = jest.fn<ClaimsService['findDetails']>();
  const details: Awaited<ReturnType<ClaimsService['findDetails']>> = {
    id: claim.id,
    type: claim.type,
    status: claim.status,
    description: claim.description,
    version: claim.version,
    createdAt: claim.createdAt,
    updatedAt: claim.updatedAt,
    resolvedAt: null,
    assignedAssessor: null,
    decision: null,
    history: [],
    assessment: null,
    purchaseRecord: {
      id: input.purchaseRecordId,
      purchasedOn: new Date('2024-02-29T00:00:00Z'),
      warrantyMonths: 12,
      device: {
        serialNumber: 'DEMO-123',
        brand: 'Fictional Devices',
        modelName: 'Demo Phone',
      },
      store: { code: 'KL001', name: 'Fictional Store' },
    },
  };
  const summary = {
    id: claim.id,
    type: claim.type,
    status: claim.status,
    createdAt: claim.createdAt,
    purchaseRecord: {
      device: { serialNumber: 'DEMO-123' },
      store: { code: 'KL001', name: 'Fictional Store' },
    },
  };
  let module: TestingModule | undefined;
  let controller: ClaimsController;

  beforeEach(async () => {
    module = undefined;
    create.mockReset().mockResolvedValue(claim);
    findDetails.mockReset().mockResolvedValue(details);
    list
      .mockReset()
      .mockResolvedValue({ items: [summary], total: 3, page: 2, pageSize: 1 });
    module = await Test.createTestingModule({
      controllers: [ClaimsController],
      providers: [
        { provide: ClaimsService, useValue: { create, list, findDetails } },
      ],
    })
      .overrideGuard(StaffAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = module.get(ClaimsController);
  });

  afterEach(async () => {
    await module?.close();
  });

  describe('Claim details', () => {
    it('maps every detail field with date-only purchases and UTC audit timestamps', async () => {
      await expect(
        controller.findDetails(claim.id, { staff } as StaffRequest),
      ).resolves.toEqual({
        id: claim.id,
        type: claim.type,
        status: claim.status,
        description: claim.description,
        version: 1,
        createdAt: '2026-12-03T04:00:00.000Z',
        updatedAt: '2026-12-03T04:00:00.000Z',
        resolvedAt: null,
        assignedAssessor: null,
        decision: null,
        completion: null,
        assessment: null,
        purchase: {
          id: input.purchaseRecordId,
          purchasedOn: '2024-02-29',
          warrantyMonths: 12,
          device: {
            serialNumber: 'DEMO-123',
            brand: 'Fictional Devices',
            modelName: 'Demo Phone',
          },
          store: { code: 'KL001', name: 'Fictional Store' },
        },
      });
      expect(findDetails).toHaveBeenCalledTimes(1);
      expect(findDetails).toHaveBeenCalledWith(claim.id, staff);
    });

    it('maps completion notes and public actor fields from the saved event', async () => {
      const completedAt = new Date('2026-12-04T12:00:00.123+08:00');
      findDetails.mockResolvedValue({
        ...details,
        history: [
          {
            changes: {
              completionDetails: 'Fictional repair complete.\nDevice tested.',
              decisionId: 'internal-reference',
            },
            createdAt: completedAt,
            actor: {
              id: staff.staffId,
              displayName: 'Fictional Completer',
              authUserId: 'private-identity',
            } as { id: string; displayName: string },
          },
        ],
      });
      const result = await controller.findDetails(claim.id, {
        staff,
      } as StaffRequest);
      expect(result.completion).toEqual({
        completionDetails: 'Fictional repair complete.\nDevice tested.',
        completedAt: '2026-12-04T04:00:00.123Z',
        completedBy: { id: staff.staffId, displayName: 'Fictional Completer' },
      });
      expect(result).not.toHaveProperty('history');
    });

    it.each([null, {}, { completionDetails: '' }, { completionDetails: 123 }])(
      'rejects malformed persisted completion changes %j rather than inventing notes',
      async (changes) => {
        findDetails.mockResolvedValue({
          ...details,
          history: [
            {
              changes,
              createdAt: new Date(),
              actor: { id: staff.staffId, displayName: 'Fictional Completer' },
            },
          ],
        });
        await expect(
          controller.findDetails(claim.id, { staff } as StaffRequest),
        ).rejects.toThrow();
      },
    );

    it('returns only the current assessor ID and display name', async () => {
      const assessor = {
        id: staff.staffId,
        displayName: 'Fictional Assessor',
        authUserId: 'private-auth-identity',
        isActive: true,
      };
      findDetails.mockResolvedValue({ ...details, assignedAssessor: assessor });
      const result = await controller.findDetails(claim.id, {
        staff,
      } as StaffRequest);
      expect(result.assignedAssessor).toEqual({
        id: staff.staffId,
        displayName: 'Fictional Assessor',
      });
    });

    it.each(['REPAIR', 'REPLACEMENT', 'REJECTION'] as const)(
      'maps a saved %s decision without private staff fields',
      async (outcome) => {
        const decision = {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          outcome,
          rejectionReason:
            outcome === 'REJECTION' ? 'Fictional rejection reason.' : null,
          createdAt: new Date('2026-12-04T12:00:00.123+08:00'),
          decidedBy: {
            id: staff.staffId,
            displayName: 'Fictional Admin',
            authUserId: 'private-auth-identity',
          },
        };
        findDetails.mockResolvedValue({ ...details, decision });
        const result = await controller.findDetails(claim.id, {
          staff,
        } as StaffRequest);
        expect(result.decision).toEqual({
          id: decision.id,
          outcome,
          rejectionReason: decision.rejectionReason,
          createdAt: '2026-12-04T04:00:00.123Z',
          decidedBy: { id: staff.staffId, displayName: 'Fictional Admin' },
        });
      },
    );

    it('maps saved assessment findings, recorded assessor and UTC completion time without private fields', async () => {
      const assessment = {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        assessorId: staff.staffId,
        findings: 'Fictional findings.\nSecond line.',
        createdAt: new Date('2026-12-04T12:00:00.123+08:00'),
        assessor: {
          id: staff.staffId,
          displayName: 'Fictional Assessor',
          authUserId: 'private-auth-identity',
        },
        claimId: claim.id,
      };
      findDetails.mockResolvedValue({ ...details, assessment });
      const result = await controller.findDetails(claim.id, {
        staff,
      } as StaffRequest);
      expect(result.assessment).toEqual({
        id: assessment.id,
        assessorId: staff.staffId,
        findings: assessment.findings,
        createdAt: '2026-12-04T04:00:00.123Z',
        assessor: { id: staff.staffId, displayName: 'Fictional Assessor' },
      });
    });

    it('formats a non-null resolution instant as UTC', async () => {
      findDetails.mockResolvedValue({
        ...details,
        status: ClaimStatus.RESOLVED,
        resolvedAt: new Date('2026-12-04T12:34:56.123+08:00'),
        version: 5,
      });
      const result = await controller.findDetails(claim.id, {
        staff,
      } as StaffRequest);
      expect(result.resolvedAt).toBe('2026-12-04T04:34:56.123Z');
      expect(result.status).toBe(ClaimStatus.RESOLVED);
      expect(result.version).toBe(5);
    });

    it('rejects missing staff before calling the details service', async () => {
      await expect(
        controller.findDetails(claim.id, {} as StaffRequest),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(findDetails).not.toHaveBeenCalled();
    });

    it.each([
      new ForbiddenException(),
      new NotFoundException('Claim not found'),
      new Error('Fictional details failure'),
    ])('preserves a service details failure: %s', async (failure) => {
      findDetails.mockRejectedValue(failure);
      await expect(
        controller.findDetails(claim.id, { staff } as StaffRequest),
      ).rejects.toBe(failure);
    });
  });

  describe('Claim list', () => {
    it('maps summary fields and UTC timestamps while preserving pagination metadata', async () => {
      const query = { page: 2, pageSize: 1, status: ClaimStatus.SUBMITTED };
      await expect(
        controller.list(query, { staff } as StaffRequest),
      ).resolves.toEqual({
        items: [
          {
            id: claim.id,
            type: claim.type,
            status: claim.status,
            createdAt: '2026-12-03T04:00:00.000Z',
            serialNumber: 'DEMO-123',
            store: { code: 'KL001', name: 'Fictional Store' },
          },
        ],
        total: 3,
        page: 2,
        pageSize: 1,
      });
      expect(list).toHaveBeenCalledWith(query, staff);
    });

    it('returns an empty page without changing the total', async () => {
      list.mockResolvedValue({ items: [], total: 3, page: 10, pageSize: 20 });
      await expect(
        controller.list({ page: 10, pageSize: 20 }, { staff } as StaffRequest),
      ).resolves.toEqual({ items: [], total: 3, page: 10, pageSize: 20 });
    });

    it('rejects missing staff before calling the list service', async () => {
      await expect(
        controller.list({ page: 1, pageSize: 20 }, {} as StaffRequest),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(list).not.toHaveBeenCalled();
    });

    it('propagates list failures without returning partial data', async () => {
      const failure = new Error('Fictional list failure');
      list.mockRejectedValue(failure);
      await expect(
        controller.list({ page: 1, pageSize: 20 }, { staff } as StaffRequest),
      ).rejects.toBe(failure);
    });
  });

  it('passes the input and resolved staff to the service and returns only public fields with a UTC instant', async () => {
    await expect(
      controller.create(input, { staff } as StaffRequest),
    ).resolves.toEqual({
      id: claim.id,
      purchaseRecordId: input.purchaseRecordId,
      type: input.type,
      status: ClaimStatus.SUBMITTED,
      description: input.description,
      version: 1,
      createdAt: '2026-12-03T04:00:00.000Z',
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(input, staff);
  });

  it('rejects missing staff access before calling the service', async () => {
    await expect(
      controller.create(input, {} as StaffRequest),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    new ForbiddenException(),
    new NotFoundException('Purchase not found'),
    new UnprocessableEntityException(
      'The purchase is outside the eligible period for this claim type',
    ),
    new Error('Fictional nested-write failure'),
  ])('preserves service errors: %s', async (failure) => {
    create.mockRejectedValue(failure);
    await expect(
      controller.create(input, { staff } as StaffRequest),
    ).rejects.toBe(failure);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
