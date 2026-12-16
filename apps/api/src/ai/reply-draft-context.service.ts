import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffAccess } from '../auth/staff-access.service.js';
import { getReplyDraftScope } from './reply-draft-scope.js';

@Injectable()
export class ReplyDraftContextService {
  constructor(private readonly prisma: PrismaService) {}

  async findContext(claimId: string, staff: StaffAccess) {
    const scope = getReplyDraftScope(staff);

    const match = await this.prisma.claim.findFirst({
      where: {
        AND: [scope, { id: claimId }],
      },
      select: {
        id: true,
        version: true,
        type: true,
        status: true,
        assessment: {
          select: { findings: true },
        },
        decision: {
          select: { outcome: true, rejectionReason: true },
        },
        history: {
          orderBy: { claimVersion: 'desc' },
          take: 20,
          select: {
            id: true,
            claimVersion: true,
            action: true,
            fromStatus: true,
            toStatus: true,
            createdAt: true,
          },
        },
      },
    });

    if (!match) {
      throw new NotFoundException('Claim not found');
    }

    return match;
  }
}
