import type { OperatorClient } from '@daoyuan/cli/operator';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { packageTypeSchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import { z } from 'zod';

const envelope = <Data extends z.ZodType>(version: number, data: Data) => z.object({ schemaVersion: z.literal(version), data });
const reviewQueueCursorSchema = z.strictObject({ submittedAt: z.iso.datetime({ offset: true }), submissionId: z.uuidv7() });
const decisionSchema = z.discriminatedUnion('outcome', [
  z.looseObject({ outcome: z.literal('approved') }), z.looseObject({ outcome: z.literal('rejected') }),
]);
const queueSchema = envelope(1, z.object({
  allowedPackageTypes: z.array(packageTypeSchemaV1),
  items: z.array(z.object({ submissionId: z.uuidv7(), packageId: z.string(), version: z.string(), packageType: packageTypeSchemaV1, displayName: z.string(), submittedAt: z.iso.datetime({ offset: true }) })),
  nextCursor: reviewQueueCursorSchema.nullable(),
}));
const decisionResponseSchema = envelope(2, decisionSchema);
const diffSchema = envelope(2, z.record(z.string(), z.unknown()));

function encodeCursor(value: z.infer<typeof reviewQueueCursorSchema> | null) {
  return value === null ? null : Buffer.from(requireCanonicalJson(value), 'utf8').toString('base64url');
}

export async function listReviewSubmissions(client: OperatorClient, input: Readonly<{ packageType: 'all' | WorkshopPackageType; limit: number; cursor: string | null }>) {
  const query = new URLSearchParams({ schemaVersion: '1', packageType: input.packageType, limit: String(input.limit) });
  if (input.cursor !== null) query.set('cursor', input.cursor);
  const page = (await client.json({ path: `/workshop/api/review/submissions?${query}`, schema: queueSchema })).data.data;
  return { ...page, nextCursor: encodeCursor(page.nextCursor) };
}

export async function rejectReviewSubmission(client: OperatorClient, input: Readonly<{ submissionId: string; mutationToken: string; reason: string }>) {
  const response = await client.json({
    method: 'POST', path: `/workshop/api/review/submissions/${encodeURIComponent(input.submissionId)}/decisions`,
    body: { schemaVersion: 1, data: { mutationToken: input.mutationToken, action: 'reject', reason: input.reason, feedback: [] } },
    schema: decisionResponseSchema, statuses: [200, 201],
  });
  return { changed: response.status === 201, decision: response.data.data };
}

export async function readReviewDiff(client: OperatorClient, submissionId: string) {
  return (await client.json({ path: `/workshop/api/review/submissions/${encodeURIComponent(submissionId)}/diff`, schema: diffSchema })).data.data;
}
