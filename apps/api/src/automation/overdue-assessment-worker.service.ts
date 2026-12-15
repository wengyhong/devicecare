import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { N8NWebhookClient } from './n8n-webhook-client.js';
import { OverdueAssessmentScanService } from './overdue-assessment-scan.service.js';

@Injectable()
export class OverdueAssessmentWorkerService
  implements OnModuleDestroy, OnApplicationBootstrap
{
  private readonly logger = new Logger(OverdueAssessmentWorkerService.name);
  private stopping = true;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<void> | undefined;

  constructor(
    private readonly scan: OverdueAssessmentScanService,
    private readonly client: N8NWebhookClient,
    private readonly slaHours: number,
  ) {}
  async runOnce(): Promise<number> {
    return await this.scan.runOnce(new Date(), this.slaHours);
  }
  private scheduleNext(): void {
    if (this.stopping) return;

    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.inFlight = this.runOnce()
        .then((result) => {
          if (result > 0) {
            this.logger.log(`Queued ${result} overdue assessment follow-ups`);
          }
        })
        .catch(() => {
          this.logger.error('Overdue assessment scan failed');
        })
        .finally(() => {
          this.inFlight = undefined;
          this.scheduleNext();
        });
    }, 60_000);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    await this.inFlight;
  }
  onApplicationBootstrap(): void {
    if (!this.client.isConfigured() || !this.stopping) return;

    this.stopping = false;
    this.scheduleNext();
  }
}
