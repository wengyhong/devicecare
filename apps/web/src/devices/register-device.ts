import { apiConfiguration } from '@/config';
import { RegisteredDevice, registeredDeviceSchema } from './registered-device';

export type RegisterDeviceInput = {
  storeId: string;
  serialNumber: string;
  brand: string;
  modelName: string;
  purchasedOn: string;
  warrantyMonths: number;
};

export type RegisterDeviceResult =
  | { status: 'created'; device: RegisteredDevice }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'invalid' }
  | { status: 'store_not_found' }
  | { status: 'conflict' };

export async function registerDevice(
  input: RegisterDeviceInput,
  accessToken: string,
): Promise<RegisterDeviceResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(`${apiConfiguration.url}/api/devices`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });

  switch (response.status) {
    case 400:
      return { status: 'invalid' };
    case 401:
      return { status: 'unauthenticated' };
    case 403:
      return { status: 'forbidden' };
    case 404:
      return { status: 'store_not_found' };
    case 409:
      return { status: 'conflict' };
    case 201: {
      const body: unknown = await response.json();
      return {
        status: 'created',
        device: registeredDeviceSchema.parse(body),
      };
    }
    default:
      throw new Error(
        'Unable to confirm device registration. Check before trying again.',
      );
  }
}
