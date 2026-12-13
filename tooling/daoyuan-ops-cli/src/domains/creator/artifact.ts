import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { failed } from '@daoyuan/cli/operation';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, workshopEntryContentSchemaAt } from '@daoyuan/domain/entry-content';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { z } from 'zod';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

/** The released Regex body of the current entry-content version, the form `creator build` writes. */
const regexContentSchema = workshopEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'released', 'regex');
export type RegexContent = z.infer<typeof regexContentSchema>;

/** The local Regex artifact `creator build` writes, read relative to the repository root. */
export type LocalRegexArtifact = Readonly<{
  /** Repository-relative path, as reported. */
  path: string;
  content: RegexContent;
  /** SHA-256 of the content's canonical JSON. */
  digest: string;
}>;

export function contentDigest(content: unknown): string {
  return createHash('sha256').update(requireCanonicalJson(content)).digest('hex');
}

/** Whether saved or signed content is exactly the local artifact's parsed content. */
export function sameContent(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch {
    return false;
  }
}

export const readRegexArtifact = Effect.fn('ops-cli.creator.read-regex-artifact')(function* (repositoryRoot: string, artifact: string): Effect.fn.Return<LocalRegexArtifact, unknown> {
  const absolute = path.resolve(repositoryRoot, artifact);
  const text = yield* portStep(() => readFile(absolute, 'utf8')).pipe(
    Effect.mapError((error) => failed(`Cannot read the Regex artifact ${artifact}`, { cause: error })),
  );
  const json = yield* Effect.try({ try: () => JSON.parse(text) as unknown, catch: (error) => failed(`${artifact} is not JSON`, { cause: error }) });
  const parsed = regexContentSchema.safeParse(json);
  if (!parsed.success) return yield* Effect.fail(failed(`${artifact} is not a Regex entry: ${parsed.error.issues[0]?.message ?? 'invalid'}`));
  return { path: path.relative(repositoryRoot, absolute), content: parsed.data, digest: contentDigest(parsed.data) };
});
