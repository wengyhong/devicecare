import { describe, expect, it } from '@jest/globals';
import { parseJourneyConfiguration } from './journeys/journey-configuration.js';

function settings(): Record<string, string> {
  const result: Record<string, string> = {
    SUPABASE_URL: 'https://fictionalproject.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fictional_test_only',
  };
  for (const name of ['STORE1', 'STORE2', 'WAREHOUSE', 'ADMIN', 'SUPPORT']) {
    result[`JOURNEY_${name}_EMAIL`] =
      `journey.${name.toLowerCase()}@example.com`;
    result[`JOURNEY_${name}_PASSWORD`] = `fictional-${name}-password`;
  }
  return result;
}

describe('Private journey configuration validation', () => {
  it('maps five dedicated accounts and public configuration without adding privileged settings', () => {
    const result = parseJourneyConfiguration(settings());
    expect(Object.keys(result.accounts)).toEqual([
      'store1',
      'store2',
      'warehouse',
      'admin',
      'support',
    ]);
    expect(result.accounts.store1.email).toBe('journey.store1@example.com');
    expect(result.supabaseUrl).toBe('https://fictionalproject.supabase.co');
  });

  it.each(Object.keys(settings()))('rejects missing %s', (key) => {
    const input = settings();
    delete input[key];
    expect(() => parseJourneyConfiguration(input)).toThrow(
      'Journey configuration',
    );
  });

  it.each(['REPLACE_LOCALLY', 'YOUR_ACTUAL_TEST_PASSWORD', ''])(
    'rejects password placeholder %j',
    (password) => {
      expect(() =>
        parseJourneyConfiguration({
          ...settings(),
          JOURNEY_ADMIN_PASSWORD: password,
        }),
      ).toThrow('Journey configuration');
    },
  );

  it.each([
    'http://fictionalproject.supabase.co',
    'https://example.com',
    'http://127.0.0.1:3000',
  ])('rejects unexpected Auth destination %s', (url) => {
    expect(() =>
      parseJourneyConfiguration({ ...settings(), SUPABASE_URL: url }),
    ).toThrow('Journey configuration');
  });

  it('rejects privileged keys and reports only a generic error', () => {
    const input = {
      ...settings(),
      SUPABASE_SERVICE_ROLE_KEY: 'fictional-private-value',
    };
    expect(() => parseJourneyConfiguration(input)).toThrow(
      'Journey configuration',
    );
    try {
      parseJourneyConfiguration(input);
    } catch (error) {
      expect(String(error)).not.toContain('fictional-private-value');
    }
  });

  it('rejects duplicate emails regardless of case', () => {
    expect(() =>
      parseJourneyConfiguration({
        ...settings(),
        JOURNEY_STORE2_EMAIL: 'JOURNEY.STORE1@EXAMPLE.COM',
      }),
    ).toThrow('five distinct');
  });

  it('rejects ordinary development accounts', () => {
    expect(() =>
      parseJourneyConfiguration({
        ...settings(),
        JOURNEY_SUPPORT_EMAIL: 'support.staff@example.com',
      }),
    ).toThrow('dedicated journey');
  });
});
