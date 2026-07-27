import {
  mkdtemp,
  rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  freezeWorkshopMigrationLineage,
  verifyPGliteCurrentLineage,
} from './current-lineage-verifier';

async function main(): Promise<void> {
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-current-lineage-'),
  );
  try {
    const lineage = await freezeWorkshopMigrationLineage(temporaryDirectory);
    const verification = await verifyPGliteCurrentLineage(lineage);
    process.stdout.write(`${JSON.stringify(verification.evidence, null, 2)}\n`);
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(
    `Workshop current-lineage catalog verification failed: ${message}\n`,
  );
  process.exitCode = 1;
});
