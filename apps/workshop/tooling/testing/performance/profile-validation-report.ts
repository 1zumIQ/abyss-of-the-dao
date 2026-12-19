import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import { strict as assert } from 'node:assert';
import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { jsonb, pgTable, text } from 'drizzle-orm/pg-core';

import {
  MAX_VALIDATION_REPORT_FINDINGS,
  validationExecutionReportEnvelopeSchemaV1,
} from '@daoyuan/validation/domain';
import {
  validationRuleFindingSchemaV1,
} from '@daoyuan/rules/findings';
import {
  decodeValidationExecutionReport,
  decodeValidationExecutionReportMetadata,
  validationExecutionReportMetadataProjection,
} from '@daoyuan/validation/server/canonical';

// Synthetic runner-valid controls. Run separately from builds and tests.
// The all-bounds case is a legal stress limit, not a typical production report.
const scenarios = [
  { label: 'ordinary-limit-4096', messageChars: 100, related: 0 },
  { label: 'long-message-limit-4096', messageChars: 1000, related: 0 },
  { label: 'all-rule-bounds-limit-4096', messageChars: 1000, related: 32 },
] as const;
const uuid = (index: number) => `01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`;
const locator = (index: number) => ({
  area: 'entries' as const,
  target: { kind: 'entry' as const, entryId: `entry_${uuid(index)}` },
  pointer: '/content/worldbook/content',
});

const fixtures = scenarios.map((scenario) => {
  const findings = Array.from({ length: MAX_VALIDATION_REPORT_FINDINGS }, (_, index) => ({
    source: 'validation' as const,
    ruleId: 'entry_shape',
    ruleVersion: '1',
    severity: 'error' as const,
    ...validationRuleFindingSchemaV1.parse({
      code: 'entry_content_invalid',
      message: 'x'.repeat(scenario.messageChars),
      locator: locator(index + 100),
      relatedLocators: Array.from({ length: scenario.related }, (_, related) => locator(index + 5000 + related)),
    }),
  }));
  const envelope = validationExecutionReportEnvelopeSchemaV1.parse({
    schemaVersion: 1,
    data: {
      validationRunId: uuid(1), snapshotId: uuid(2), draftId: uuid(3), revision: 7,
      sourceDraftHash: 'a'.repeat(64), snapshotHash: 'b'.repeat(64), catalogHash: 'c'.repeat(64),
      rulesetVersion: 'workshop-v1', status: 'completed', findings,
      summary: { errorCount: findings.length, warningCount: 0, infoCount: 0, gate: 'blocked' },
    },
  });
  const identity = canonicalJsonIdentity(envelope);
  const read = () => {
    const result = decodeValidationExecutionReport(envelope, identity.sha256);
    assert.equal(result.reportHash, identity.sha256);
    assert.equal(result.envelope.data.status, 'completed');
  };
  if (envelope.data.status !== 'completed') throw new Error('Expected a completed report fixture');
  const { findings: ignoredFindings, ...metadata } = envelope.data;
  return { ...scenario, envelope, metadata, identity, read, samples: [] as number[] };
});

const warmups = 2;
const sampleCount = 8;
for (let index = 0; index < warmups; index += 1) {
  for (const fixture of fixtures) fixture.read();
}
for (let index = 0; index < sampleCount; index += 1) {
  for (const fixture of index % 2 === 0 ? fixtures : [...fixtures].reverse()) {
    const start = performance.now();
    fixture.read();
    fixture.samples.push(performance.now() - start);
  }
}
for (const fixture of fixtures) {
  const times = [...fixture.samples].sort((left, right) => left - right);
  process.stdout.write(`${JSON.stringify({
    label: fixture.label,
    findingCount: MAX_VALIDATION_REPORT_FINDINGS,
    messageChars: fixture.messageChars,
    relatedLocatorsEach: fixture.related,
    canonicalBytes: Buffer.byteLength(fixture.identity.canonicalJson),
    outputSha256: fixture.identity.sha256,
    wallP50Ms: Number(times[Math.ceil(times.length * 0.5) - 1]!.toFixed(3)),
    wallMaxMs: Number(times.at(-1)!.toFixed(3)),
    samples: times.map((time) => Number(time.toFixed(3))),
    warmups, sampleCount,
    phase: 'complete-report-decoder',
  })}\n`);
}

// Exercise the production SQL expression on stored JSONB, without sending the
// large input as a parameter on every read. No Workshop data or tables change.
const reports = pgTable('report_profile', { label: text().primaryKey(), envelope: jsonb().notNull() });
const database = new PGlite();
try {
  await database.exec('create temporary table report_profile (label text primary key, envelope jsonb not null)');
  const readDatabase = drizzle(database);
  await readDatabase.insert(reports).values(fixtures.map(({ label, envelope }) => ({ label, envelope })));
  for (const fixture of fixtures) {
    const query = readDatabase.select({ report: validationExecutionReportMetadataProjection(sql`${reports.envelope}`) })
      .from(reports).where(eq(reports.label, fixture.label));
    const read = async () => {
      const rows = await query;
      assert.equal(rows.length, 1);
      const metadata = decodeValidationExecutionReportMetadata(rows[0]!.report);
      assert.deepEqual(metadata, fixture.metadata);
      return rows;
    };
    for (let index = 0; index < warmups; index += 1) await read();
    const times: number[] = [];
    for (let index = 0; index < sampleCount; index += 1) {
      const start = performance.now();
      await read();
      times.push(performance.now() - start);
    }
    times.sort((left, right) => left - right);
    const rows = await query;
    process.stdout.write(`${JSON.stringify({
      label: fixture.label, phase: 'stored-jsonb-metadata-sql-and-decoder',
      canonicalSourceBytes: Buffer.byteLength(fixture.identity.canonicalJson),
      sqlResultJsonBytes: Buffer.byteLength(JSON.stringify(rows)),
      wallP50Ms: Number(times[Math.ceil(times.length * 0.5) - 1]!.toFixed(3)),
      wallMaxMs: Number(times.at(-1)!.toFixed(3)),
      warmups, sampleCount,
      timingScope: 'production SQL projection plus metadata decoder; excludes setup, auth, HTTP and remote network',
    })}\n`);
  }
} finally {
  await database.close();
}
