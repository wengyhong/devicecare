import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../src/common/zod-validation.pipe.js';
import { registerDeviceSchema } from '../src/devices/register-device.schema.js';

function captureValidationError(action: () => unknown): BadRequestException {
  try {
    action();
  } catch (error: unknown) {
    if (error instanceof BadRequestException) return error;
    throw error;
  }
  throw new Error('Expected the pipe to reject invalid input');
}

describe('ZodValidationPipe', () => {
  const input = {
    storeId: '11111111-1111-4111-8111-111111111111',
    serialNumber: ' dc-123 ',
    brand: ' Fictional Devices ',
    modelName: ' Demo Phone ',
    purchasedOn: '2026-12-02',
    warrantyMonths: 12,
  };
  const pipe = new ZodValidationPipe(registerDeviceSchema);

  it('returns parsed and normalized data instead of the original request', () => {
    expect(pipe.transform(input)).toEqual({
      storeId: input.storeId,
      serialNumber: 'DC-123',
      brand: 'Fictional Devices',
      modelName: 'Demo Phone',
      purchasedOn: '2026-12-02',
      warrantyMonths: 12,
    });
    expect(input.serialNumber).toBe(' dc-123 ');
  });

  it('returns a consistent 400 body with the invalid field and its message', () => {
    const error = captureValidationError(() =>
      pipe.transform({ ...input, storeId: 'not-a-uuid' }),
    );

    expect(error.getStatus()).toBe(400);
    expect(error.getResponse()).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Request validation failed',
      details: [{ field: 'storeId', message: expect.any(String) }],
    });
  });

  it('reports multiple invalid fields in one response', () => {
    const error = captureValidationError(() =>
      pipe.transform({
        ...input,
        brand: ' ',
        serialNumber: '',
        warrantyMonths: 0,
      }),
    );

    expect(error.getResponse()).toMatchObject({
      details: expect.arrayContaining([
        { field: 'brand', message: expect.any(String) },
        { field: 'serialNumber', message: expect.any(String) },
        { field: 'warrantyMonths', message: expect.any(String) },
      ]),
    });
  });

  it.each([null, [], 'invalid request'])(
    'represents a root-level error for non-object input %j',
    (value) => {
      const error = captureValidationError(() => pipe.transform(value));

      expect(error.getStatus()).toBe(400);
      expect(error.getResponse()).toMatchObject({
        details: [{ field: '', message: expect.any(String) }],
      });
    },
  );

  it('converts strict-schema unexpected-property failures into a 400 response', () => {
    const error = captureValidationError(() =>
      pipe.transform({ ...input, role: 'ADMIN' }),
    );

    expect(error.getStatus()).toBe(400);
    expect(error.getResponse()).toMatchObject({
      message: 'Request validation failed',
      details: [{ field: '', message: expect.stringContaining('role') }],
    });
  });

  it('formats nested object and array paths using dots', () => {
    const nested = new ZodValidationPipe(
      z.object({ purchases: z.array(z.object({ storeId: z.uuid() })) }),
    );
    const error = captureValidationError(() =>
      nested.transform({ purchases: [{ storeId: 'invalid' }] }),
    );

    expect(error.getResponse()).toMatchObject({
      details: [{ field: 'purchases.0.storeId', message: expect.any(String) }],
    });
  });

  it('preserves a schema-provided root validation message', () => {
    const custom = new ZodValidationPipe(
      z.object({ value: z.string() }).refine(() => false, {
        message: 'Fictional validation rule failed',
      }),
    );
    const error = captureValidationError(() =>
      custom.transform({ value: 'demo' }),
    );

    expect(error.getResponse()).toMatchObject({
      details: [{ field: '', message: 'Fictional validation rule failed' }],
    });
  });

  it('omits rejected values and raw Zod issue metadata from the response', () => {
    const rejectedValue = 'fictional-private-input-marker';
    const error = captureValidationError(() =>
      pipe.transform({ ...input, storeId: rejectedValue }),
    );

    expect(error.getResponse()).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Request validation failed',
      details: [{ field: 'storeId', message: expect.any(String) }],
    });
    expect(JSON.stringify(error.getResponse())).not.toContain(rejectedValue);
  });

  it('does not misreport an unexpected schema exception as invalid user input', () => {
    const failure = new Error('Fictional schema implementation failure');
    const unexpected = new ZodValidationPipe(
      z.string().transform(() => {
        throw failure;
      }),
    );

    expect.assertions(1);
    try {
      unexpected.transform('valid string');
    } catch (error: unknown) {
      expect(error).toBe(failure);
    }
  });
});
