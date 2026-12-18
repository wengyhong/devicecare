import { Injectable, NotFoundException } from '@nestjs/common';
import type { StaffAccess } from '../auth/staff-access.service.js';
import { getClaimReadScope } from '../claims/claim-read-scope.js';
import { PrismaService } from '../database/prisma.service.js';

@Injectable()
export class ClaimSummaryContextService {
  constructor(private readonly prisma: PrismaService) {}

  async findContext(claimId: string, staff: StaffAccess) {
    const context = await this.prisma.claim.findFirst({
      where: { AND: [getClaimReadScope(staff), { id: claimId }] },
      select: {
        status: true,
        assessment: { select: { findings: true } },
        decision: { select: { outcome: true, rejectionReason: true } },
        history: {
          orderBy: { claimVersion: 'desc' },
          take: 20,
          select: {
            action: true,
            fromStatus: true,
            toStatus: true,
            createdAt: true,
          },
        },
      },
    });

    if (context === null) throw new NotFoundException('Claim not found');
    return context;
  }
}
