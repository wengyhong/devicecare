import { PrismaPg } from '@prisma/adapter-pg';
import { readEnvironment } from '../config.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { seedDemoStaff } from './seed-demo-staff.js';

async function main(): Promise<void> {
  const environment = readEnvironment();

  if (environment.NODE_ENV !== 'development' || !environment.DATABASE_URL) {
    throw new Error('Seeding requires local development configuration');
  }

  const target = new URL(environment.DATABASE_URL);

  if (
    target.hostname !== '127.0.0.1' ||
    target.port !== '55432' ||
    target.pathname !== '/devicecare_dev'
  ) {
    throw new Error(
      'Demo staff provisioning requires local development configuration',
    );
  }

  if (!environment.DEMO_STAFF_AUTH_USER_ID) {
    throw new Error('Demo staff provisioning requires an Auth user UUID');
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: environment.DATABASE_URL,
    }),
  });

  try {
    await prisma.$connect();
    await seedDemoStaff(prisma, environment.DEMO_STAFF_AUTH_USER_ID);
    console.log('Fictional demo staff profile provisioning completed');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(() => {
  console.error(
    'Fictional demo staff profile provisioning  failed. Check local configuration and database availability.',
  );
  process.exitCode = 1;
});
