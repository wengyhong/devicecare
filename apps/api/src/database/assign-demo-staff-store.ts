import { PrismaPg } from '@prisma/adapter-pg';
import { readEnvironment } from '../config.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { seedDemoStaffStore } from './seed-demo-staff-store.js';

async function main(): Promise<void> {
  const environment = readEnvironment();

  if (environment.NODE_ENV !== 'development' || !environment.DATABASE_URL) {
    throw new Error(
      'Demo staff store assignment requires local development configuration',
    );
  }

  const target = new URL(environment.DATABASE_URL);

  if (
    target.hostname !== '127.0.0.1' ||
    target.port !== '55432' ||
    target.pathname !== '/devicecare_dev'
  ) {
    throw new Error(
      'Demo staff store assignment requires local development configuration',
    );
  }

  if (
    !environment.DEMO_STAFF_AUTH_USER_ID ||
    !environment.DEMO_STAFF_STORE_CODE
  ) {
    throw new Error(
      'Demo store assignment requires an Auth user UUID and store code',
    );
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: environment.DATABASE_URL,
    }),
  });

  try {
    await prisma.$connect();
    await seedDemoStaffStore(
      prisma,
      environment.DEMO_STAFF_AUTH_USER_ID,
      environment.DEMO_STAFF_STORE_CODE,
    );
    console.log('Fictional demo staff store assignment completed');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(() => {
  console.error(
    'Fictional demo staff store assignment failed. Check local configuration and database availability.',
  );
  process.exitCode = 1;
});
