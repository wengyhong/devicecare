import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { PrismaService } from '../src/database/prisma.service.js';
import { NotificationPreviewService } from '../src/automation/notification-preview.service.js';
import { toDecisionRecordedEvent } from '../src/automation/to-decision-recorded-event.js';

const decision = {
  id: '11111111-1111-4111-8111-111111111111',
  claimId: '22222222-2222-4222-8222-222222222222',
  eventType: 'decision.recorded',
  schemaVersion: 1,
  occurredAt: new Date('2026-12-18T04:00:00.123Z'),
  payload: {
    storeId: '33333333-3333-4333-8333-333333333333',
    decisionId: '44444444-4444-4444-8444-444444444444',
    outcome: 'REJECTION',
  },
};

describe('Decision event conversion', () => {
  it('takes identity and time from the stored event', () => {
    expect(toDecisionRecordedEvent(decision)).toEqual({
      eventId: decision.id,
      type: 'decision.recorded',
      schemaVersion: 1,
      occurredAt: decision.occurredAt.toISOString(),
      data: { claimId: decision.claimId, ...decision.payload },
    });
  });
  it.each([
    { ...decision, payload: {} },
    { ...decision, payload: null },
    {
      ...decision,
      payload: { ...decision.payload, rejectionReason: 'Private findings' },
    },
    { ...decision, payload: { ...decision.payload, outcome: 'APPROVED' } },
    { ...decision, id: 'invalid' },
    { ...decision, claimId: 'invalid' },
    { ...decision, schemaVersion: 2 },
    { ...decision, eventType: 'claim.submitted' },
    { ...decision, occurredAt: new Date('invalid') },
  ])('rejects malformed stored event %#', (row) => {
    expect(() => toDecisionRecordedEvent(row)).toThrow(
      'Invalid automation event',
    );
  });
});

describe('Staff email preparation', () => {
  const find = jest.fn<(query: unknown) => Promise<unknown>>();
  const create = jest.fn<(query: unknown) => Promise<unknown>>();
  const preview = jest.fn<(query: unknown) => Promise<{ id: string }>>();
  const tx = {
    outboxEvent: { findUnique: find },
    notificationPreview: { createMany: create, findUniqueOrThrow: preview },
  };
  const transaction =
    jest.fn<
      (work: (client: typeof tx) => Promise<unknown>) => Promise<unknown>
    >();
  const service = new NotificationPreviewService({
    $transaction: transaction,
  } as unknown as PrismaService);
  beforeEach(() => {
    find.mockReset().mockResolvedValue(decision);
    create.mockReset().mockResolvedValue({ count: 1 });
    preview
      .mockReset()
      .mockResolvedValue({ id: '55555555-5555-4555-8555-555555555555' });
    transaction.mockReset().mockImplementation((work) => work(tx));
  });
  it('prepares Support content from stored facts without private notes or customer promises', async () => {
    const result = await service.prepareStaffEmail(decision.id);
    expect(result).toMatchObject({
      confirmation: { eventId: decision.id, status: 'processed' },
      email: {
        audience: 'support',
        claimPath: `/claims/${decision.claimId}`,
        storeId: decision.payload.storeId,
      },
    });
    expect(result.email.text).toContain('Recorded outcome: REJECTION');
    expect(result.email.text).toContain('human review');
    expect(result.email.text).not.toContain('rejectionReason');
    expect(create).toHaveBeenCalledWith({
      data: [
        {
          eventId: decision.id,
          title: result.email.subject,
          body: `${result.email.text}\n\nClaim path: ${result.email.claimPath}`,
        },
      ],
      skipDuplicates: true,
    });
  });
  it('directs submission notifications to Admin for assessor assignment', async () => {
    find.mockResolvedValue({
      ...decision,
      eventType: 'claim.submitted',
      payload: { storeId: decision.payload.storeId },
    });
    const result = await service.prepareStaffEmail(decision.id);
    expect(result.email.audience).toBe('admin');
    expect(result.email.subject).toBe(
      'DeviceCare: new claim needs assessor assignment',
    );
    expect(result.email.text).toContain(
      'A new claim needs an assessor. Open the claim to assign warehouse staff.',
    );
    expect(result.email.text).not.toContain('Recorded outcome');
  });
  it('reuses a saved preview confirmation when preparing again', async () => {
    const first = await service.prepareStaffEmail(decision.id);
    create.mockResolvedValue({ count: 0 });
    expect(await service.prepareStaffEmail(decision.id)).toEqual(first);
  });
  it('provides the decision-only preview callback', async () => {
    expect(await service.processDecisionRecorded(decision.id)).toMatchObject({
      eventId: decision.id,
      status: 'processed',
    });
  });
  it.each(['assessment.overdue', 'unknown'])(
    'rejects unsupported email event %s before saving',
    async (eventType) => {
      find.mockResolvedValue({ ...decision, eventType });
      await expect(
        service.prepareStaffEmail(decision.id),
      ).rejects.toMatchObject({ status: 400 });
      expect(create).not.toHaveBeenCalled();
    },
  );
  it('returns 404 for a missing event', async () => {
    find.mockResolvedValue(null);
    await expect(service.prepareStaffEmail(decision.id)).rejects.toMatchObject({
      status: 404,
    });
    expect(create).not.toHaveBeenCalled();
  });
  it('rejects a submission on the decision-only callback', async () => {
    find.mockResolvedValue({
      ...decision,
      eventType: 'claim.submitted',
      payload: { storeId: decision.payload.storeId },
    });
    await expect(
      service.processDecisionRecorded(decision.id),
    ).rejects.toMatchObject({ status: 400 });
    expect(create).not.toHaveBeenCalled();
  });
  it('propagates preview persistence failures instead of acknowledging delivery', async () => {
    const failure = new Error('Fictional preview failure');
    create.mockRejectedValue(failure);
    await expect(service.prepareStaffEmail(decision.id)).rejects.toBe(failure);
    expect(preview).not.toHaveBeenCalled();
  });
});
