import dotenv from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { isUUID } from 'class-validator';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { validateDatabaseUrl } from '../src/config/database.js';
import { issueDraftKey, revokeDraftKey } from '../src/public-api/draft-key.js';

dotenv.config({ quiet: true });

async function main() {
  const [command, id, ...extra] = process.argv.slice(2);
  if (!['issue', 'revoke'].includes(command) || !isUUID(id) || extra.length) {
    throw new Error(
      'Usage: npm run draft-key -- issue <organizer-uuid> | revoke <key-uuid>',
    );
  }
  const db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: validateDatabaseUrl(process.env.DATABASE_URL),
    }),
  });
  try {
    if (command === 'issue') {
      const key = await issueDraftKey(db, id);
      if (!key)
        throw new Error(
          'An active, verified organizer with one approved organization is required.',
        );
      process.stdout.write(JSON.stringify(key) + '\n');
    } else {
      if (!(await revokeDraftKey(db, id)))
        throw new Error('No active key with that ID.');
      process.stdout.write('Key revoked.\n');
    }
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  // Print only operator-facing messages. Database diagnostics can include arguments.
  console.error(
    error instanceof Error && error.constructor === Error
      ? error.message
      : 'Key operation failed.',
  );
  process.exitCode = 1;
});
