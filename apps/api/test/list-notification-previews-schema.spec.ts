import { describe, expect, it } from '@jest/globals';
import { listNotificationPreviewsSchema } from '../src/automation/list-notification-previews.schema.js';

describe('Notification preview inbox pagination', () => {
  it('defaults to the first page of 20 previews', () => {
    expect(listNotificationPreviewsSchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
    });
  });

  it('coerces query strings and defaults omitted fields independently', () => {
    expect(listNotificationPreviewsSchema.parse({ page: '10000' })).toEqual({
      page: 10_000,
      pageSize: 20,
    });
    expect(listNotificationPreviewsSchema.parse({ pageSize: '100' })).toEqual({
      page: 1,
      pageSize: 100,
    });
  });

  it.each([
    { page: '0' },
    { page: '10001' },
    { page: 'abc' },
    { pageSize: '0' },
    { pageSize: '101' },
    { pageSize: '1.5' },
  ])('rejects invalid pagination %#', (input) => {
    expect(listNotificationPreviewsSchema.safeParse(input).success).toBe(false);
  });

  it('rejects unsupported filters', () => {
    expect(
      listNotificationPreviewsSchema.safeParse({ page: '1', status: 'FAILED' })
        .success,
    ).toBe(false);
  });
});
