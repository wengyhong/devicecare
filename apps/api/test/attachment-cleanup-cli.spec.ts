import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import type { Environment } from '../src/config.js';
import type { runAttachmentCleanup } from '../src/attachments/run-attachment-cleanup.js';

const environment = { NODE_ENV: 'development' } as Environment;
const readEnvironment = jest.fn<() => Environment>();
const runCleanup = jest.fn<typeof runAttachmentCleanup>();

jest.unstable_mockModule('../src/config.js', () => ({ readEnvironment }));
jest.unstable_mockModule(
  '../src/attachments/run-attachment-cleanup.js',
  () => ({
    runAttachmentCleanup: runCleanup,
  }),
);

async function runEntryPoint() {
  await jest.isolateModulesAsync(async () => {
    await import('../src/attachments/cleanup.js');
    await new Promise<void>((resolve) => setImmediate(resolve));
  });
}

describe('Attachment cleanup command entry point', () => {
  let previousExitCode: typeof process.exitCode;
  let log: jest.SpiedFunction<typeof console.log>;
  let error: jest.SpiedFunction<typeof console.error>;

  beforeEach(() => {
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    readEnvironment.mockReset().mockReturnValue(environment);
    runCleanup.mockReset();
    log = jest.spyOn(console, 'log').mockImplementation(() => {});
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    process.exitCode = previousExitCode;
    jest.restoreAllMocks();
  });

  it.each([
    { marked: 0, cleaned: 0, skipped: 0, failed: 0 },
    { marked: 2, cleaned: 3, skipped: 1, failed: 0 },
  ])(
    'prints successful batch counts without a failure exit code: %j',
    async (counts) => {
      runCleanup.mockResolvedValue(counts);
      await runEntryPoint();
      expect(readEnvironment).toHaveBeenCalledTimes(1);
      expect(runCleanup).toHaveBeenCalledTimes(1);
      expect(runCleanup).toHaveBeenCalledWith(environment);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith(JSON.stringify(counts));
      expect(error).not.toHaveBeenCalled();
      expect(process.exitCode).toBeUndefined();
    },
  );

  it('prints partial results and signals failure when any item failed', async () => {
    const counts = { marked: 1, cleaned: 2, skipped: 1, failed: 1 };
    runCleanup.mockResolvedValue(counts);
    await runEntryPoint();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(JSON.stringify(counts));
    expect(error).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('handles configuration failure without starting cleanup or exposing error details', async () => {
    readEnvironment.mockImplementation(() => {
      throw new Error('Fictional sensitive configuration details');
    });
    await runEntryPoint();
    expect(runCleanup).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      'Attachment cleanup failed. Check development configuration and service availability.',
    );
    expect(process.exitCode).toBe(1);
  });

  it('handles cleanup rejection without exposing error details or printing success', async () => {
    runCleanup.mockRejectedValue(
      new Error('Fictional sensitive provider details'),
    );
    await runEntryPoint();
    expect(log).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      'Attachment cleanup failed. Check development configuration and service availability.',
    );
    expect(process.exitCode).toBe(1);
  });
});
