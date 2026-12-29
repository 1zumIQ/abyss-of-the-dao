import 'server-only';

import type { Workspace } from '@cloudflare/computer';
import { tool } from 'ai';
import * as z from 'zod';

import {
  AGENT_DOCUMENT_PAGE_BYTES,
  AGENT_SANDBOX_SDK_ROOT,
  AGENT_SDK_SEARCH_TOOL,
  type AgentSandbox,
} from '@daoyuan/agent-runtime/sandbox';
import { AGENT_TRUSTED_ROOT, agentWorkspaceFileMissing } from '@daoyuan/agent-runtime/workspace';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

const pathSchema = z.string().min(1).max(1024);
const readInput = z.object({
  path: pathSchema.describe('Absolute document path from the prompt, an index, a search result or an analysis tool'),
  offset: z.number().int().nonnegative().optional().describe('Copy nextOffset to continue a previous page'),
  startLine: z.number().int().positive().optional().describe('Jump to a 1-based line instead of continuing by byte offset'),
  limit: z.number().int().positive().optional().describe('Maximum number of lines to return'),
}).refine(input => input.offset === undefined || input.startLine === undefined, {
  message: 'Use either offset or startLine',
});
const searchInput = z.object({
  query: z.string().trim().min(1).max(200).refine((value) => !value.includes('\0')).describe('Literal text to find, ignoring case'),
  directory: pathSchema.describe('Absolute directory inside the published SDK to search'),
});

function inside(path: string, root: string): boolean {
  return path.startsWith(root + '/') && path.slice(root.length + 1).split('/').every(
    (part) => part !== '' && part !== '.' && part !== '..' && !/[\u0000\r\n]/u.test(part),
  );
}

function afterLines(bytes: Uint8Array, count: number): number {
  let position = 0;
  for (let line = 0; line < count; line++) {
    const next = bytes.indexOf(10, position);
    if (next < 0) return bytes.length;
    position = next + 1;
  }
  return position;
}

/** Read immutable documents at their original paths, even if the sandbox holds modified copies. */
export function agentDocumentTools(
  materialRoot: string,
  auxiliaryRoots: readonly string[],
  workspace: Pick<Workspace['fs'], 'readFile'>,
  sandbox: () => Pick<AgentSandbox, 'readDocumentBytes' | 'searchSdkDocuments'>,
) {
  return {
    read: tool({
      description: 'Read any document by its path. For a complete file, continue at nextOffset until it is null.',
      inputSchema: readInput,
      execute: ({ path, offset = 0, startLine, limit }) => runPromise(Effect.gen(function* () {
        let bytes: Uint8Array;
        if (inside(path, materialRoot) || inside(path, AGENT_TRUSTED_ROOT)) {
          // Only a jump to a later line needs the prefix. Continuations are byte ranges.
          const skipLines = (startLine ?? 1) - 1;
          const range = skipLines ? {} : { byteOffset: offset, byteLength: AGENT_DOCUMENT_PAGE_BYTES + 1 };
          const stream = yield* portStep(() => workspace.readFile(path, range)).pipe(
            // The read tool reports a missing document as found: false.
            Effect.catchIf(agentWorkspaceFileMissing, () => Effect.succeed(null)),
          );
          if (stream === null) return { found: false, path };
          bytes = new Uint8Array(yield* portStep(() => new Response(stream).arrayBuffer()));
          if (skipLines) {
            offset = afterLines(bytes, skipLines);
            bytes = bytes.subarray(offset, offset + AGENT_DOCUMENT_PAGE_BYTES + 1);
          }
        } else {
          const root = [AGENT_SANDBOX_SDK_ROOT, ...auxiliaryRoots].find((dir) => inside(path, dir));
          if (!root) return { found: false, path };
          const page = yield* awaitPort(sandbox().readDocumentBytes({ root, path, offset, startLine }));
          if (page === null) return { found: false, path };
          offset = page.offset;
          bytes = page.bytes;
        }

        // Look one byte past the page to distinguish EOF and keep UTF-8 scalars intact.
        let end = Math.min(bytes.length, AGENT_DOCUMENT_PAGE_BYTES);
        if (limit !== undefined) end = Math.min(end, afterLines(bytes, limit));
        while (end < bytes.length && end > 0 && (bytes[end]! & 0xc0) === 0x80) end--;
        const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, end));
        return { found: true, path, text, nextOffset: end < bytes.length ? offset + end : null };
      })),
    }),
    [AGENT_SDK_SEARCH_TOOL]: tool({
      description: 'Find SDK documents containing literal text. Open a returned path with read.',
      inputSchema: searchInput,
      execute: ({ directory, query }) => runPromise(Effect.gen(function* () {
        if (directory !== AGENT_SANDBOX_SDK_ROOT && !inside(directory, AGENT_SANDBOX_SDK_ROOT)) return { paths: [] };
        return { paths: (yield* awaitPort(sandbox().searchSdkDocuments(directory, query))) };
      })),
    }),
  };
}
