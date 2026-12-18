import { describe, expect, it } from '@jest/globals';
import { deliveryConfirmationSchema } from '../src/automation/delivery-confirmation.schema.js';
import type { DeliveryConfirmation } from '../src/automation/delivery-confirmation.schema.js';

describe('Automation delivery confirmation schema', () => {
  const confirmation: DeliveryConfirmation = {
    eventId: '11111111-1111-4111-8111-111111111111',
    status: 'processed',
    notificationId: '22222222-2222-4222-8222-222222222222',
  };

  it('accepts a processed confirmation without changing its values', () => {
    expect(deliveryConfirmationSchema.parse(confirmation)).toEqual(
      confirmation,
    );
  });

  it.each(Object.keys(confirmation))('requires %s', (missing) => {
    const input = Object.fromEntries(
      Object.entries(confirmation).filter(([key]) => key !== missing),
    );
    expect(deliveryConfirmationSchema.safeParse(input).success).toBe(false);
  });

  it.each(['', 'invalid', 123, null])(
    'rejects invalid UUID value %j in either ID',
    (value) => {
      expect(
        deliveryConfirmationSchema.safeParse({
          ...confirmation,
          eventId: value,
        }).success,
      ).toBe(false);
      expect(
        deliveryConfirmationSchema.safeParse({
          ...confirmation,
          notificationId: value,
        }).success,
      ).toBe(false);
    },
  );

  it.each(['accepted', 'pending', 'delivered', 'PROCESSED', '', true, null])(
    'rejects unconfirmed status %j',
    (status) => {
      expect(
        deliveryConfirmationSchema.safeParse({ ...confirmation, status })
          .success,
      ).toBe(false);
    },
  );

  it('rejects unexpected properties instead of silently accepting a different contract', () => {
    expect(
      deliveryConfirmationSchema.safeParse({
        ...confirmation,
        message: 'Fictional extra field',
      }).success,
    ).toBe(false);
  });

  it.each([null, [], 'processed', 200])(
    'rejects non-object confirmation %j',
    (input) => {
      expect(deliveryConfirmationSchema.safeParse(input).success).toBe(false);
    },
  );
});
