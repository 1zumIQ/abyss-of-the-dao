// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { normalizeReactFlightPreloadHints } from '../../../node_modules/vinext/dist/server/rsc-stream-hints.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function chunked(bytes: Uint8Array, size: number) {
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.length; offset += size) {
    chunks.push(bytes.subarray(offset, offset + size));
  }
  return chunks;
}

// Pull-based source: records how many input chunks were supplied before each output.
async function normalize(chunks: readonly Uint8Array[]) {
  let supplied = 0;
  let firstOutputAfterInputChunks: number | null = null;
  const output: Uint8Array[] = [];
  const source = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (supplied === chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(chunks[supplied++]!);
    },
  }, { highWaterMark: 0 });
  const reader = normalizeReactFlightPreloadHints(source).getReader();
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    firstOutputAfterInputChunks ??= supplied;
    output.push(read.value);
  }
  const bytes = new Uint8Array(output.reduce((length, chunk) => length + chunk.length, 0));
  let offset = 0;
  for (const chunk of output) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return { bytes, firstOutputAfterInputChunks, outputChunks: output.length };
}

describe('vinext Flight preload-hint normalization', () => {
  it('forwards a large non-hint row before its newline arrives', async () => {
    const row = encoder.encode(`0:{"props":"${'x'.repeat(256 * 1_024)}"}\n`);
    const chunks = chunked(row, 1_024);

    const result = await normalize(chunks);

    expect(result.firstOutputAfterInputChunks).toBeLessThan(chunks.length / 2);
    expect(result.outputChunks).toBeGreaterThan(chunks.length / 2);
    expect(result.bytes).toEqual(row);
  });

  it('still rewrites a stylesheet hint split across chunks without changing its length', async () => {
    const hint = '1:HL["/assets/site.css","stylesheet"]\n';
    const page = '0:{"props":"page"}\n';
    const input = encoder.encode(hint + page);

    const result = await normalize(chunked(input, 7));

    const text = decoder.decode(result.bytes);
    expect(result.bytes.length).toBe(input.length);
    expect(text).toContain('1:HL["/assets/site.css","style"');
    expect(text).not.toContain('"stylesheet"');
    expect(text.endsWith(page)).toBe(true);
  });
});
