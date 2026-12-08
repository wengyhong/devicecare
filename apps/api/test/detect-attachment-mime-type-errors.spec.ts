import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import type { FileTypeResult } from 'file-type';
import { MAX_ATTACHMENT_BYTES } from '../src/attachments/attachment-policy.js';

const detector =
  jest.fn<(bytes: Uint8Array) => Promise<FileTypeResult | undefined>>();
jest.unstable_mockModule('file-type', () => ({ fileTypeFromBuffer: detector }));
const { detectAttachmentMimeType } =
  await import('../src/attachments/detect-attachment-mime-type.js');

describe('Attachment detector failure handling', () => {
  beforeEach(() => {
    detector.mockReset();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('maps a detector rejection to 400 without leaking internal details', async () => {
    detector.mockRejectedValue(new Error('Fictional private parser details'));
    const bytes = new Uint8Array([1, 2, 3]);
    await expect(detectAttachmentMimeType(bytes)).rejects.toMatchObject({
      status: 400,
      message: 'Unable to read photo file',
    });
    expect(detector).toHaveBeenCalledTimes(1);
    expect(detector).toHaveBeenCalledWith(bytes);
  });

  it.each([
    { name: 'empty', bytes: new Uint8Array(), status: 400 },
    {
      name: 'oversized',
      bytes: new Uint8Array(MAX_ATTACHMENT_BYTES + 1),
      status: 413,
    },
  ])(
    'rejects $name input before calling the detector',
    async ({ bytes, status }) => {
      await expect(detectAttachmentMimeType(bytes)).rejects.toMatchObject({
        status,
      });
      expect(detector).not.toHaveBeenCalled();
    },
  );
});
