export const AUTOMATION_CALLBACK_SECRET = Symbol('AUTOMATION_CALLBACK_SECRET');

export interface DeliveryPolicy {
  timeoutMs: number;
  leaseMs: number;
  maxAttempts: number;
  retryBaseMs: number;
  retryMaxMs: number;
}

export const DEFAULT_DELIVERY_POLICY: Readonly<DeliveryPolicy> = {
  timeoutMs: 10_000,
  leaseMs: 30_000,
  maxAttempts: 5,
  retryBaseMs: 5_000,
  retryMaxMs: 60_000,
};

export const N8N_DELIVERY_CONFIGURATION = Symbol('N8N_DELIVERY_CONFIGURATION');

export interface N8nDeliveryConfiguration {
  webhookUrl: string;
  webhookSecret: string;
}
