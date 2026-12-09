import 'reflect-metadata';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Dashboard average resolution hours', () => {
  const service = new DashboardService({} as PrismaService, 48);
  const staff = {
    staffId: 'fictional-staff',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
  const start = new Date('2026-12-09T00:00:00Z');

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    { label: 'no resolved claims', durations: [], expected: null },
    { label: 'zero-hour resolution', durations: [0], expected: 0 },
    {
      label: 'two and five hours',
      durations: [7_200_000, 18_000_000],
      expected: 3.5,
    },
    {
      label: 'zero mixed with a positive duration',
      durations: [0, 7_200_000],
      expected: 1,
    },
    {
      label: 'millisecond precision',
      durations: [1, 2],
      expected: 1.5 / 3_600_000,
    },
  ])('calculates $label', async ({ durations, expected }) => {
    jest.spyOn(service, 'findResolvedClaimTimes').mockResolvedValue(
      durations.map((duration) => ({
        createdAt: start,
        resolvedAt: new Date(start.getTime() + duration),
      })),
    );
    await expect(service.averageResolutionHours(staff)).resolves.toBe(expected);
  });

  it('uses elapsed instants across different UTC offsets', async () => {
    jest.spyOn(service, 'findResolvedClaimTimes').mockResolvedValue([
      {
        createdAt: new Date('2026-12-09T08:00:00+08:00'),
        resolvedAt: new Date('2026-12-09T02:00:00Z'),
      },
    ]);
    await expect(service.averageResolutionHours(staff)).resolves.toBe(2);
  });

  it('rejects an unexpected null resolution instead of treating it as zero', async () => {
    jest
      .spyOn(service, 'findResolvedClaimTimes')
      .mockResolvedValue([{ createdAt: start, resolvedAt: null }]);
    await expect(service.averageResolutionHours(staff)).rejects.toThrow();
  });

  it('propagates query failures instead of reporting no data', async () => {
    const failure = new Error('Fictional resolution query failure');
    jest.spyOn(service, 'findResolvedClaimTimes').mockRejectedValue(failure);
    await expect(service.averageResolutionHours(staff)).rejects.toBe(failure);
  });

  it('passes the supplied transaction through to the timestamp query', async () => {
    const tx = {} as Prisma.TransactionClient;
    const query = jest
      .spyOn(service, 'findResolvedClaimTimes')
      .mockResolvedValue([]);
    await expect(service.averageResolutionHours(staff, tx)).resolves.toBeNull();
    expect(query).toHaveBeenCalledWith(staff, tx);
  });
});
