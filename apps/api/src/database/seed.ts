import { readEnvironment } from '../config.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { seedStores } from './seed-stores.js';
import { PrismaClient } from '../generated/prisma/client.js';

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
    throw new Error('Seeding requires local development configuration');
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: environment.DATABASE_URL,
    }),
  });

  try {
    await prisma.$connect();
    await seedStores(prisma);
    console.log('Fictional Store seed completed');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(() => {
  console.error(
    'Store seeding failed. Check local configuration and database availability.',
  );
  process.exitCode = 1;
});
