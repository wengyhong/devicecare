import { apiConfiguration } from '@/config';
import { registeredDeviceSchema } from './registered-device';
import type { RegisteredDevice } from './registered-device';

export type LookupDeviceResult =
  | { status: 'found'; device: RegisteredDevice }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' };

export async function lookupDevice(
  serialNumber: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<LookupDeviceResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);
  const query = new URLSearchParams({ serialNumber });
  const response = await fetch(
    `${apiConfiguration.url}/api/devices/lookup?${query}`,

    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal,
    },
  );

  switch (response.status) {
    case 400:
      return { status: 'invalid' };
    case 401:
      return { status: 'unauthenticated' };
    case 403:
      return { status: 'forbidden' };
    case 404:
      return { status: 'not_found' };
    case 200: {
      const body: unknown = await response.json();
      return {
        status: 'found',
        device: registeredDeviceSchema.parse(body),
      };
    }
    default:
      throw new Error('Unable to look up the device. Please try again.');
  }
}
