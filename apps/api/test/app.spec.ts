import { describe, expect, it } from '@jest/globals';
import { createApp } from '../src/app.js';
import { readEnvironment } from '../src/config.js';

describe('Application startup configuration', () => {
  it.each(['development', 'production'])(
    'rejects missing DATABASE_URL in %s',
    async (nodeEnv) => {
      const environment = readEnvironment({
        NODE_ENV: nodeEnv,
      });

      await expect(createApp(environment)).rejects.toThrow(
        'Database URL is required to start the application',
      );
    },
  );
});
