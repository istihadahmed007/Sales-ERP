import { PrismaClient } from '@prisma/client';
import { BASE_BUSINESS_MODULES } from '../src/common/constants/business-modules.catalog';
import { PLATFORM_PERMISSIONS_CATALOG } from '../src/modules/rbac/constants/default-roles';

const prisma = new PrismaClient();

async function main() {
  console.log('[seed] Seeding platform business modules & permission catalog (no demo logins)...');

  for (const mod of BASE_BUSINESS_MODULES) {
    await prisma.businessModule.upsert({
      where: { key: mod.key },
      update: {
        name: mod.name,
        description: mod.description,
        category: mod.category,
        version: mod.version,
        isCore: mod.isCore,
        isActive: mod.isActive,
        dependsOnKeys: mod.dependsOnKeys,
        defaultConfig: mod.defaultConfig,
      },
      create: mod,
    });
  }

  for (const perm of PLATFORM_PERMISSIONS_CATALOG) {
    await prisma.permission.upsert({
      where: { key: perm.key },
      update: {
        name: perm.name,
        description: perm.description,
        category: perm.category,
        scopeTier: perm.scopeTier,
      },
      create: perm,
    });
  }

  console.log('[seed] Platform catalogs seeded cleanly.');
}

main()
  .catch((error) => {
    console.error('[seed] Failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
