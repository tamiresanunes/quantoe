// Dados iniciais obrigatórios. Rode com `npm run db:seed` depois das migrations.
import 'dotenv/config';

import { createPrismaClient } from '../src/lib/prisma.js';
import { seedSystemBrands } from '../src/modules/brands/seed-system-brands.js';

const databaseUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('Defina DATABASE_URL (ou DIRECT_URL) para rodar o seed.');
}

const prisma = createPrismaClient(databaseUrl);

try {
  const brands = await seedSystemBrands(prisma);
  console.log(
    `Marcas do sistema: ${brands.created} criadas, ${brands.updated} atualizadas.`,
  );
} finally {
  await prisma.$disconnect();
}
