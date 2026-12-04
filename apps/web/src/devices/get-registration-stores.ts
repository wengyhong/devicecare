import { apiConfiguration } from '@/config';
import { z } from 'zod';

const registrationStoreSchema = z.object({
  id: z.uuid(),
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
});

export type RegistrationStore = z.infer<typeof registrationStoreSchema>;

export type RegistrationStoresResult =
  | { status: 'ready'; stores: RegistrationStore[] }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' };

export async function getRegistrationStores(
  accessToken: string,
  signal: AbortSignal,
): Promise<RegistrationStoresResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/devices/registration-stores`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal,
    },
  );

  switch (response.status) {
    case 401:
      return { status: 'unauthenticated' };
    case 403:
      return { status: 'forbidden' };
    case 200: {
      const body: unknown = await response.json();
      return {
        status: 'ready',
        stores: z.array(registrationStoreSchema).parse(body),
      };
    }
    default:
      throw new Error('Unable to load registration stores. Please try again.');
  }
}
