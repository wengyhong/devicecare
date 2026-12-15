import { describe, expect, it } from '@jest/globals';
import { readEnvironment } from '../src/config.js';

describe('AI provider environment settings', () => {
  it('defaults to mock mode without provider settings', () => {
    expect(readEnvironment({})).toMatchObject({ AI_MODE: 'mock' });
    expect(readEnvironment({}).GEMINI_API_KEY).toBeUndefined();
    expect(readEnvironment({}).AI_MODEL).toBeUndefined();
  });

  it('accepts and trims Gemini settings', () => {
    expect(
      readEnvironment({
        AI_MODE: 'gemini',
        GEMINI_API_KEY: ' fictional-key ',
        AI_MODEL: ' fictional-model ',
      }),
    ).toMatchObject({
      AI_MODE: 'gemini',
      GEMINI_API_KEY: 'fictional-key',
      AI_MODEL: 'fictional-model',
    });
  });

  it.each([
    { AI_MODE: 'gemini' },
    { AI_MODE: 'gemini', GEMINI_API_KEY: 'fictional-key' },
    { AI_MODE: 'gemini', AI_MODEL: 'fictional-model' },
  ])('rejects incomplete Gemini configuration %#', (input) => {
    expect(() => readEnvironment(input)).toThrow(
      /Invalid environment configuration: (GEMINI_API_KEY|AI_MODEL)/,
    );
  });

  it.each([
    { AI_MODE: 'unsupported' },
    { GEMINI_API_KEY: '   ' },
    { AI_MODEL: '   ' },
  ])('rejects invalid configured values %#', (input) => {
    expect(() => readEnvironment(input)).toThrow(
      /^Invalid environment configuration:/,
    );
  });

  it('reports only field names when validation fails', () => {
    expect(() =>
      readEnvironment({
        AI_MODE: 'gemini',
        GEMINI_API_KEY: 'fictional-private-value',
      }),
    ).toThrow('Invalid environment configuration: AI_MODEL');
  });
});

describe('n8n outgoing webhook credential configuration', () => {
  const url = 'http://127.0.0.1:5678/webhook/fictional-flow';

  it('allows outgoing delivery to remain unconfigured', () => {
    expect(readEnvironment({}).N8N_WEBHOOK_SECRET).toBeUndefined();
  });

  it.each(['a'.repeat(64), '0123456789abcdef'.repeat(4)])(
    'accepts a correctly formatted fictional outgoing credential; case %#',
    (value) => {
      expect(
        readEnvironment({
          N8N_WEBHOOK_URL: url,
          N8N_WEBHOOK_SECRET: value,
          AUTOMATION_CALLBACK_SECRET: 'b'.repeat(64),
        }).N8N_WEBHOOK_SECRET,
      ).toBe(value);
    },
  );

  it.each([
    '',
    'a'.repeat(63),
    'a'.repeat(65),
    'A'.repeat(64),
    'g'.repeat(64),
    ` ${'a'.repeat(64)}`,
    `${'a'.repeat(64)} `,
    `${'a'.repeat(64)}\n`,
  ])(
    'rejects an invalid outgoing credential without exposing its value; case %#',
    (value) => {
      expect(() =>
        readEnvironment({
          N8N_WEBHOOK_URL: url,
          N8N_WEBHOOK_SECRET: value,
          AUTOMATION_CALLBACK_SECRET: 'b'.repeat(64),
        }),
      ).toThrow(/^Invalid environment configuration: N8N_WEBHOOK_SECRET$/);
    },
  );
});

describe('n8n webhook URL configuration', () => {
  it('allows the delivery destination to remain unconfigured', () => {
    expect(readEnvironment({}).N8N_WEBHOOK_URL).toBeUndefined();
  });

  it.each([
    'http://127.0.0.1:5678/webhook/fictional-flow',
    'https://n8n.example.invalid/webhook/fictional-flow',
    'http://host.docker.internal:5678/webhook/fictional-flow',
  ])('accepts HTTP(S) destination %s without changing it', (value) => {
    expect(
      readEnvironment({
        N8N_WEBHOOK_URL: value,
        N8N_WEBHOOK_SECRET: 'a'.repeat(64),
        AUTOMATION_CALLBACK_SECRET: 'b'.repeat(64),
      }).N8N_WEBHOOK_URL,
    ).toBe(value);
  });

  it.each([
    { name: 'empty', value: '' },
    { name: 'whitespace', value: '   ' },
    { name: 'relative URL', value: '/webhook/fictional-flow' },
    { name: 'invalid URL', value: 'fictional-invalid-url' },
    { name: 'incomplete URL', value: 'http://' },
    { name: 'FTP protocol', value: 'ftp://n8n.example.invalid/webhook/flow' },
    { name: 'file protocol', value: 'file:///fictional-workflow' },
    { name: 'data protocol', value: 'data:text/plain,fictional' },
    {
      name: 'embedded user',
      value: 'https://fictional-user@n8n.example.invalid/webhook/flow',
    },
    {
      name: 'embedded user and password',
      value:
        'https://fictional-user:fictional-password@n8n.example.invalid/webhook/flow',
    },
    {
      name: 'embedded password without a user',
      value: 'https://:fictional-password@n8n.example.invalid/webhook/flow',
    },
    {
      name: 'query parameters',
      value: 'https://n8n.example.invalid/webhook/flow?token=fictional',
    },
    {
      name: 'fragment',
      value: 'https://n8n.example.invalid/webhook/flow#fictional',
    },
  ])(
    'rejects $name without exposing the value or throwing a URL-parser error',
    ({ value }) => {
      expect(() =>
        readEnvironment({
          N8N_WEBHOOK_URL: value,
          N8N_WEBHOOK_SECRET: 'a'.repeat(64),
          AUTOMATION_CALLBACK_SECRET: 'b'.repeat(64),
        }),
      ).toThrow(
        /^Invalid environment configuration: N8N_WEBHOOK_URL(, N8N_WEBHOOK_URL)*$/,
      );
    },
  );
});

describe('Related automation configuration', () => {
  const url = 'http://127.0.0.1:5678/webhook/fictional-flow';

  it('requires callback authentication when outgoing delivery is configured and reports only the missing field', () => {
    expect(() =>
      readEnvironment({
        N8N_WEBHOOK_URL: url,
        N8N_WEBHOOK_SECRET: 'a'.repeat(64),
      }),
    ).toThrow(
      /^Invalid environment configuration: AUTOMATION_CALLBACK_SECRET$/,
    );
  });

  it('still permits callback-only configuration for manual receiver testing', () => {
    const environment = readEnvironment({
      AUTOMATION_CALLBACK_SECRET: 'b'.repeat(64),
    });
    expect(environment.AUTOMATION_CALLBACK_SECRET).toBe('b'.repeat(64));
    expect(environment.N8N_WEBHOOK_URL).toBeUndefined();
    expect(environment.N8N_WEBHOOK_SECRET).toBeUndefined();
  });

  it('requires the outgoing credential when a webhook URL is set', () => {
    expect(() => readEnvironment({ N8N_WEBHOOK_URL: url })).toThrow(
      /^Invalid environment configuration: N8N_WEBHOOK_SECRET$/,
    );
  });

  it('requires the webhook URL when an outgoing credential is set', () => {
    expect(() =>
      readEnvironment({ N8N_WEBHOOK_SECRET: 'a'.repeat(64) }),
    ).toThrow(/^Invalid environment configuration: N8N_WEBHOOK_URL$/);
  });

  it('rejects reuse of the callback credential for outgoing delivery without exposing the value', () => {
    const value = 'a'.repeat(64);
    expect(() =>
      readEnvironment({
        N8N_WEBHOOK_URL: url,
        N8N_WEBHOOK_SECRET: value,
        AUTOMATION_CALLBACK_SECRET: value,
      }),
    ).toThrow(/^Invalid environment configuration: N8N_WEBHOOK_SECRET$/);
  });

  it('accepts paired outgoing settings and a distinct callback credential', () => {
    const settings = {
      N8N_WEBHOOK_URL: url,
      N8N_WEBHOOK_SECRET: 'a'.repeat(64),
      AUTOMATION_CALLBACK_SECRET: 'b'.repeat(64),
    };
    expect(readEnvironment(settings)).toMatchObject(settings);
  });
});

describe('Automation callback credential configuration', () => {
  it('allows the callback credential to remain unconfigured', () => {
    expect(readEnvironment({}).AUTOMATION_CALLBACK_SECRET).toBeUndefined();
  });

  it.each(['a'.repeat(64), '0123456789abcdef'.repeat(4)])(
    'accepts a correctly formatted fictional credential %# without changing it',
    (value) => {
      expect(
        readEnvironment({ AUTOMATION_CALLBACK_SECRET: value })
          .AUTOMATION_CALLBACK_SECRET,
      ).toBe(value);
    },
  );

  it.each([
    { name: 'empty', value: '' },
    { name: 'too short', value: 'a'.repeat(63) },
    { name: 'too long', value: 'a'.repeat(65) },
    { name: 'uppercase', value: 'A'.repeat(64) },
    { name: 'non-hexadecimal', value: 'g'.repeat(64) },
    { name: 'leading space', value: ` ${'a'.repeat(64)}` },
    { name: 'trailing space', value: `${'a'.repeat(64)} ` },
    { name: 'trailing newline', value: `${'a'.repeat(64)}\n` },
    {
      name: 'internal whitespace',
      value: `${'a'.repeat(31)} ${'b'.repeat(32)}`,
    },
    { name: 'placeholder', value: 'YOUR_64_CHARACTER_LOWERCASE_HEX_SECRET' },
  ])('rejects $name input without exposing its value', ({ value }) => {
    expect(() =>
      readEnvironment({ AUTOMATION_CALLBACK_SECRET: value }),
    ).toThrow(
      /^Invalid environment configuration: AUTOMATION_CALLBACK_SECRET$/,
    );
  });
});

describe('Assessment SLA environment configuration', () => {
  it('defaults to 48 elapsed hours when the setting is absent', () => {
    expect(readEnvironment({}).ASSESSMENT_SLA_HOURS).toBe(48);
  });

  it.each(['1', '48', '8760', ' 72 '])(
    'accepts and converts a valid SLA value: %s',
    (value) => {
      expect(
        readEnvironment({ ASSESSMENT_SLA_HOURS: value }).ASSESSMENT_SLA_HOURS,
      ).toBe(Number(value));
    },
  );

  it.each([
    { name: 'empty', value: '' },
    { name: 'whitespace', value: '   ' },
    { name: 'zero', value: '0' },
    { name: 'negative', value: '-1' },
    { name: 'fractional', value: '1.5' },
    { name: 'above the upper limit', value: '8761' },
    { name: 'nonnumeric', value: 'FictionalInvalidSetting' },
    { name: 'infinite', value: 'Infinity' },
    { name: 'NaN', value: 'NaN' },
    { name: 'excessively large', value: '1e308' },
  ])('rejects $name SLA values without exposing them', ({ value }) => {
    expect(() => readEnvironment({ ASSESSMENT_SLA_HOURS: value })).toThrow(
      /^Invalid environment configuration: ASSESSMENT_SLA_HOURS(, ASSESSMENT_SLA_HOURS)*$/,
    );
  });

  it('keeps the assessment target and return-policy window independent', () => {
    const environment = readEnvironment({
      ASSESSMENT_SLA_HOURS: '72',
      RETURN_WINDOW_DAYS: '7',
    });
    expect(environment.ASSESSMENT_SLA_HOURS).toBe(72);
    expect(environment.RETURN_WINDOW_DAYS).toBe(7);
  });
});

describe('Storage environment configuration', () => {
  it('allows Storage to remain unconfigured with the default bucket', () => {
    const environment = readEnvironment({});
    expect(environment.SUPABASE_STORAGE_SECRET_KEY).toBeUndefined();
    expect(environment.SUPABASE_STORAGE_BUCKET).toBe('devicecare-claim-photos');
  });

  it('trims a configured key without exposing it through errors', () => {
    const key = ['sb', 'secret', 'fictional-test-only'].join('_');
    expect(
      readEnvironment({
        SUPABASE_URL: 'https://exampleproject.supabase.co',
        SUPABASE_STORAGE_SECRET_KEY: `  ${key}\n`,
      }).SUPABASE_STORAGE_SECRET_KEY,
    ).toBe(key);
  });

  it.each([
    { name: 'empty', value: '' },
    { name: 'whitespace', value: '  ' },
    { name: 'prefix without a value', value: 'sb_secret_' },
    { name: 'publishable key', value: 'sb_publishable_fictional' },
    { name: 'legacy JWT', value: 'eyJfictional.not-a-real.token' },
    { name: 'arbitrary string', value: 'DO_NOT_EXPOSE' },
  ])('rejects $name key with field-only error messages', ({ value }) => {
    expect(() =>
      readEnvironment({
        SUPABASE_URL: 'https://exampleproject.supabase.co',
        SUPABASE_STORAGE_SECRET_KEY: value,
      }),
    ).toThrow(
      /^Invalid environment configuration: (SUPABASE_STORAGE_SECRET_KEY)(, SUPABASE_STORAGE_SECRET_KEY)*$/,
    );
  });

  it('requires a project URL when a Storage secret is supplied without exposing the key', () => {
    const key = ['sb', 'secret', 'fictional-test-only'].join('_');
    expect(() => readEnvironment({ SUPABASE_STORAGE_SECRET_KEY: key })).toThrow(
      new Error('Invalid environment configuration: SUPABASE_URL'),
    );
  });

  it('accepts a Storage key and normalises the matching project URL', () => {
    const key = ['sb', 'secret', 'fictional-test-only'].join('_');
    const environment = readEnvironment({
      SUPABASE_URL: 'https://exampleproject.supabase.co/',
      SUPABASE_STORAGE_SECRET_KEY: key,
    });
    expect(environment.SUPABASE_URL).toBe('https://exampleproject.supabase.co');
    expect(environment.SUPABASE_STORAGE_SECRET_KEY).toBe(key);
  });

  it('allows Auth project configuration without enabling Storage', () => {
    const environment = readEnvironment({
      SUPABASE_URL: 'https://exampleproject.supabase.co',
    });
    expect(environment.SUPABASE_STORAGE_SECRET_KEY).toBeUndefined();
  });

  it('rejects an invalid Storage project URL without exposing its value or the key', () => {
    expect(() =>
      readEnvironment({
        SUPABASE_URL: 'https://private-example.invalid',
        SUPABASE_STORAGE_SECRET_KEY: [
          'sb',
          'secret',
          'fictional-test-only',
        ].join('_'),
      }),
    ).toThrow(new Error('Invalid environment configuration: SUPABASE_URL'));
  });

  it.each(['photos', 'photos-2', '1', 'a'.repeat(100)])(
    'accepts valid bucket %s',
    (bucket) => {
      expect(
        readEnvironment({ SUPABASE_STORAGE_BUCKET: bucket })
          .SUPABASE_STORAGE_BUCKET,
      ).toBe(bucket);
    },
  );

  it('trims a configured bucket name', () => {
    expect(
      readEnvironment({ SUPABASE_STORAGE_BUCKET: '  fictional-photos \n' })
        .SUPABASE_STORAGE_BUCKET,
    ).toBe('fictional-photos');
  });

  it.each([
    { name: 'empty', value: '' },
    { name: 'whitespace', value: '   ' },
    { name: 'too long', value: 'a'.repeat(101) },
    { name: 'uppercase', value: 'Photos' },
    { name: 'leading hyphen', value: '-photos' },
    { name: 'slash', value: 'photos/private' },
    { name: 'space', value: 'private photos' },
    { name: 'underscore', value: 'private_photos' },
    { name: 'dot', value: 'private.photos' },
  ])('rejects $name bucket with field-only error messages', ({ value }) => {
    expect(() => readEnvironment({ SUPABASE_STORAGE_BUCKET: value })).toThrow(
      /^Invalid environment configuration: (SUPABASE_STORAGE_BUCKET)(, SUPABASE_STORAGE_BUCKET)*$/,
    );
  });
});

describe('Fictional return-window configuration', () => {
  it('defaults to 14 days when the setting is omitted', () => {
    expect(readEnvironment({}).RETURN_WINDOW_DAYS).toBe(14);
  });

  it.each([
    { value: '1', expected: 1 },
    { value: '14', expected: 14 },
    { value: '30', expected: 30 },
  ])('converts $value to the numeric policy setting', ({ value, expected }) => {
    expect(
      readEnvironment({ RETURN_WINDOW_DAYS: value }).RETURN_WINDOW_DAYS,
    ).toBe(expected);
  });

  it.each([
    '0',
    '-1',
    '1.5',
    '',
    '   ',
    'not-a-number',
    '14days',
    'NaN',
    'Infinity',
    '-Infinity',
    '9007199254740992',
  ])('rejects invalid value %j without exposing it in the error', (value) => {
    expect(() => readEnvironment({ RETURN_WINDOW_DAYS: value })).toThrow(
      new Error('Invalid environment configuration: RETURN_WINDOW_DAYS'),
    );
  });
});

describe('Database environment configuration', () => {
  it.each([
    'postgresql://127.0.0.1:55432/devicecare_dev',
    'postgres://127.0.0.1:55432/devicecare_dev',
  ])('accepts PostgreSQL URL %s', (databaseUrl) => {
    const environment = readEnvironment({
      DATABASE_URL: databaseUrl,
    });

    expect(environment.DATABASE_URL).toBe(databaseUrl);
  });

  it.each([
    '',
    'not-a-url',
    'https://example.invalid/database',
    'mysql://127.0.0.1:3306/devicecare_dev',
  ])('rejects invalid database URL %j', (databaseUrl) => {
    expect(() => readEnvironment({ DATABASE_URL: databaseUrl })).toThrow(
      'Invalid environment configuration: DATABASE_URL',
    );
  });

  it('does not expose the database URL in configuration errors', () => {
    expect(() =>
      readEnvironment({
        DATABASE_URL: 'https://example.invalid/DO_NOT_EXPOSE',
      }),
    ).toThrow(new Error('Invalid environment configuration: DATABASE_URL'));
  });
});

describe('Supabase environment configuration', () => {
  it.each([
    'https://exampleproject.supabase.co',
    'https://exampleproject.supabase.co/',
  ])('normalises project URL %s', (supabaseUrl) => {
    const environment = readEnvironment({
      SUPABASE_URL: supabaseUrl,
    });

    expect(environment.SUPABASE_URL).toBe('https://exampleproject.supabase.co');
  });

  it('allows omission for commands that do not use Supabase', () => {
    expect(readEnvironment({}).SUPABASE_URL).toBeUndefined();
  });

  it.each([
    '',
    'not-a-url',
    'http://exampleproject.supabase.co',
    'https://example.invalid',
    'https://user:NOT_A_REAL_SECRET@exampleproject.supabase.co',
    'https://exampleproject.supabase.co:8443',
    'https://exampleproject.supabase.co/auth/v1',
    'https://exampleproject.supabase.co?example=value',
    'https://exampleproject.supabase.co#fragment',
    'https://exampleproject.supabase.co.evil.invalid',
    'https://nested.exampleproject.supabase.co',
    'https://supabase.co',
    'https://exampleproject.supabase.co//',
    ' https://exampleproject.supabase.co',
    'https://exampleproject.supabase.co ',
  ])(
    'rejects invalid project URL %j without exposing its value',
    (supabaseUrl) => {
      expect(() => readEnvironment({ SUPABASE_URL: supabaseUrl })).toThrow(
        new Error('Invalid environment configuration: SUPABASE_URL'),
      );
    },
  );
});
