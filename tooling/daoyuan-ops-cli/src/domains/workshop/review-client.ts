import type { OperatorClient } from '@daoyuan/cli/operator';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { packageTypeSchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import { z } from 'zod';

const envelope = <Data extends z.ZodType>(version: number, data: Data) => z.object({ schemaVersion: z.literal(version), data });
const reviewQueueCursorSchema = z.strictObject({ submittedAt: z.iso.datetime({ offset: true }), submissionId: z.uuidv7() });
// What the CLI reports of each desk row: its submission, without the fields only the desk reads.
// @daoyuan/review keeps these and `nextCursor` compatible within v1 (packages/review/README.md).
const queueItemSchema = z.object({
  submission: z.object({
    submissionId: z.uuidv7(),
    packageId: z.string(),
    version: z.string(),
    packageType: packageTypeSchemaV1,
    displayName: z.string(),
    submittedAt: z.iso.datetime({ offset: true }),
  }),
}).transform(({ submission }) => submission);
const queueSchema = envelope(1, z.object({
  items: z.array(queueItemSchema),
  nextCursor: reviewQueueCursorSchema.nullable(),
}));
const diffSchema = envelope(2, z.record(z.string(), z.unknown()));

function encodeCursor(value: z.infer<typeof reviewQueueCursorSchema> | null) {
  return value === null ? null : Buffer.from(requireCanonicalJson(value), 'utf8').toString('base64url');
}

export async function listReviewSubmissions(client: OperatorClient, input: Readonly<{ packageType: 'all' | WorkshopPackageType; limit: number; cursor: string | null }>) {
  const query = new URLSearchParams({ schemaVersion: '1', packageType: input.packageType, limit: String(input.limit) });
  if (input.cursor !== null) query.set('cursor', input.cursor);
  const page = (await client.json({ path: `/workshop/api/review/submissions?${query}`, schema: queueSchema })).data.data;
  return { items: page.items, nextCursor: encodeCursor(page.nextCursor) };
}

export async function readReviewDiff(client: OperatorClient, submissionId: string) {
  return (await client.json({ path: `/workshop/api/review/submissions/${encodeURIComponent(submissionId)}/diff`, schema: diffSchema })).data.data;
}
