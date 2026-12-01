import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { StaffRole } from '../generated/prisma/enums.js';

export type StaffAccess = {
  staffId: string;
  role: StaffRole;
  storeIds: string[];
};

@Injectable()
export class StaffAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(authUserId: string): Promise<StaffAccess> {
    const profile = await this.prisma.staffProfile.findUnique({
      where: { authUserId },
      select: {
        id: true,
        role: true,
        isActive: true,
        assignments: {
          select: { storeId: true },
        },
      },
    });

    if (!profile?.isActive) {
      throw new ForbiddenException('Staff access is not enabled');
    }

    return {
      staffId: profile.id,
      role: profile.role,
      storeIds: profile.assignments.map((assignment) => assignment.storeId),
    };
  }
}
