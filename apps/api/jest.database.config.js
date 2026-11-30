import baseConfig from './jest.config.js';

export default {
  ...baseConfig,
  testMatch: ['<rootDir>/dist/test/**/*.integration.test.js'],
  testTimeout: 10000,
};
