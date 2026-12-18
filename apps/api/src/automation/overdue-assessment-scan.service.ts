import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { OutboxService } from './outbox.service.js';

@Injectable()
export class OverdueAssessmentScanService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
  ) {}

  async runOnce(referenceTime: Date, slaHours: number): Promise<number> {
    return this.prisma.$transaction(
      (tx) =>
        this.outbox.enqueueOverdueAssessmentBatch(referenceTime, slaHours, tx),
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
