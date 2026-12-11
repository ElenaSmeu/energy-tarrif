import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { seedDemoManual } from './demo/dw-450.js';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

async function main() {
  const password = process.env.DEMO_PASSWORD || randomBytes(12).toString('hex');
  const passwordHash = await bcrypt.hash(password, 10);

  // Upsert keeps the seed idempotent; an existing demo user keeps its hash.
  const email = 'demo@energy.local';
  const existingUser = await prisma.user.findUnique({ where: { email } });
  const user = await prisma.user.upsert({
    where: { email },
    update: { isDemo: true },
    create: { email, passwordHash, isDemo: true },
  });

  const alerts = [
    { name: 'Cheap power', direction: 'BELOW', thresholdCt: 20 },
    { name: 'Expensive', direction: 'ABOVE', thresholdCt: 40 },
  ] as const;
  for (const a of alerts) {
    const existing = await prisma.alert.findFirst({
      where: { userId: user.id, name: a.name },
    });
    if (!existing)
      await prisma.alert.create({ data: { userId: user.id, ...a } });
  }

  const appliances = [
    {
      name: 'Dishwasher',
      durationMin: 120,
      powerKw: 1.2,
      earliestStart: '18:00',
      latestEnd: '07:00',
    },
    {
      name: 'EV charging',
      durationMin: 240,
      powerKw: 7.4,
      earliestStart: '20:00',
      latestEnd: '06:00',
    },
    {
      name: 'Washing machine',
      durationMin: 90,
      powerKw: 2.0,
      earliestStart: '08:00',
      latestEnd: '20:00',
    },
  ];
  for (const a of appliances) {
    const existing = await prisma.appliance.findFirst({
      where: { userId: user.id, name: a.name },
    });
    if (!existing)
      await prisma.appliance.create({ data: { userId: user.id, ...a } });
  }

  await seedDemoManual(prisma, user.id, {
    filesDir:
      process.env.LOCAL_FILES_DIR ||
      fileURLToPath(new URL('../.files', import.meta.url)),
    blobToken: process.env.BLOB_READ_WRITE_TOKEN || undefined,
  });

  if (existingUser) {
    console.log(`Demo user ${email} already exists; password unchanged`);
  } else {
    console.log(
      process.env.DEMO_PASSWORD
        ? `Created demo user ${email} (password from DEMO_PASSWORD)`
        : `Created demo user ${email} (generated password): ${password}`,
    );
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
