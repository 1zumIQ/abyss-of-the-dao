import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { TERM_SUMMARY_SCHEMA_VERSION, termSummaryFileCodec } from './term-summary-contract';

describe('term summary file frozen-byte conformance', () => {
  it('migrates frozen legacy v1 flat bytes onto the current envelope', () => {
    // Frozen bytes of the shipped flat v1 writer (schema-evolution.md §7.2).
    const frozenV1FlatBytes = '{"schemaVersion":1,"version":"v52","promptVersion":1,"maxSummaryChars":36,"generatedAt":"2026-07-07T00:00:00.000Z","records":{"character:苏灿灿":{"kind":"character","title":"苏灿灿","summary":"天命中二病少女","sourceHash":"sha256:3ce6fc5b502a45cf90e7407025e0c623dfb7115d45c36f25c04359010a5f91d4","promptVersion":1,"model":null,"generatedBy":"no-llm-baseline","updatedAt":"2026-07-07T00:00:00.000Z","qualityIssues":[]}}}';
    expect(decodeFrozenBytes(termSummaryFileCodec, frozenV1FlatBytes)).toEqual({
      schemaVersion: TERM_SUMMARY_SCHEMA_VERSION,
      data: {
        version: 'v52',
        promptVersion: 1,
        maxSummaryChars: 36,
        generatedAt: '2026-07-07T00:00:00.000Z',
        records: {
          'character:苏灿灿': {
            kind: 'character',
            title: '苏灿灿',
            summary: '天命中二病少女',
            sourceHash: 'sha256:3ce6fc5b502a45cf90e7407025e0c623dfb7115d45c36f25c04359010a5f91d4',
            promptVersion: 1,
            model: null,
            generatedBy: 'no-llm-baseline',
            updatedAt: '2026-07-07T00:00:00.000Z',
            qualityIssues: [],
          },
        },
      },
    });
  });

  it('reads the frozen v2 envelope bytes unchanged', () => {
    const frozenV2EnvelopeBytes = '{"schemaVersion":2,"data":{"version":"v52","promptVersion":1,"maxSummaryChars":36,"generatedAt":"2026-07-07T00:00:00.000Z","records":{"lore:境界体系:10":{"kind":"lore","title":"境界","summary":"修士修为阶位体系。","sourceHash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","promptVersion":1,"model":"mock-model","generatedBy":"llm","updatedAt":"2026-07-07T00:00:00.000Z","qualityIssues":["vague_wiki_summary"]}}}}';
    expect(decodeFrozenBytes(termSummaryFileCodec, frozenV2EnvelopeBytes))
      .toEqual(JSON.parse(frozenV2EnvelopeBytes));
  });
});
