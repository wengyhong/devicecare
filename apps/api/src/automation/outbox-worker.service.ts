import { Injectable, Logger } from '@nestjs/common';
import { OutboxDispatcherService } from './outbox-dispatcher.service.js';
import { OutboxDispatchResult } from './outbox-dispatch-result.js';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { N8NWebhookClient } from './n8n-webhook-client.js';

@Injectable()
export class OutboxWorkerService
  implements OnModuleDestroy, OnApplicationBootstrap
{
  private readonly logger = new Logger(OutboxWorkerService.name);
  private stopping = true;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<void> | undefined;

  constructor(
    private readonly dispatcher: OutboxDispatcherService,
    private readonly client: N8NWebhookClient,
  ) {}

  async runOnce(): Promise<OutboxDispatchResult> {
    await this.dispatcher.recoverNextExpiredEvent(new Date());

    return this.dispatcher.dispatchNext();
  }

  private scheduleNext(): void {
    if (this.stopping) return;

    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.inFlight = this.runOnce()
        .then((result) => {
          if (result.status !== 'idle' && result.status !== 'disabled') {
            this.logger.log(result);
          }
        })
        .catch(() => {
          this.logger.error('Automation worker cycle failed');
        })
        .finally(() => {
          this.inFlight = undefined;
          this.scheduleNext();
        });
    }, 1000);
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
