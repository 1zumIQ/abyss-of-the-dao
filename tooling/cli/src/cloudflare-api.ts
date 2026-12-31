import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { failureReferences } from '@daoyuan/cli/failure';
import { portStep } from '@daoyuan/effect-kit/ports';

/** The Cloudflare v4 API, for operator tooling. Packages and Worker code keep their own clients. */
export const CLOUDFLARE_API_URL = 'https://api.cloudflare.com/client/v4';

const envelopeSchema = z.looseObject({
  success: z.boolean(),
  // The Workers versions endpoint returns `errors: null` on success.
  errors: z.array(z.looseObject({ code: z.number().optional(), message: z.string() })).nullish(),
  result: z.unknown().optional(),
  result_info: z.unknown().optional(),
});
export type CloudflareEnvelope = z.output<typeof envelopeSchema>;

/**
 * The envelope a response carries, or null when its body is not JSON or not an
 * envelope, which the caller judges with the HTTP status and `success`. A body
 * that cannot be read (network, deadline) fails as raised.
 */
export function readCloudflareEnvelope(response: Response): Effect.Effect<CloudflareEnvelope | null, unknown> {
  return portStep((): Promise<unknown> => response.json()).pipe(
    // A body that is not JSON is an answer the caller judges by its status.
    Effect.catchIf((error) => error instanceof SyntaxError, () => Effect.succeed(null)),
    Effect.map((body) => envelopeSchema.safeParse(body).data ?? null),
  );
}

/**
 * Why Cloudflare did not do what a request asked: the HTTP status, its own
 * error codes and messages, and the Ray ID that finds the request.
 */
export function describeCloudflareRejection(response: Response, envelope: CloudflareEnvelope | null): string {
  const errors = (envelope?.errors ?? []).map(({ code, message }) => (code === undefined ? message : `${code}: ${message}`));
  const details = envelope === null ? ', unexpected response body' : errors.length > 0 ? `: ${errors.join('; ')}` : '';
  return `HTTP ${response.status}${details}${failureReferences(response.headers)}`;
}
