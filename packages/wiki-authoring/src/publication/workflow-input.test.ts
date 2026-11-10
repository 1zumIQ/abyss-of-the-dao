import { expect, it } from 'vitest';

import { wikiPublicationWorkflowInputCodec } from '@daoyuan/wiki-authoring/publication';

it('decodes the v1 input of a queued instance and rejects other tasks', () => {
  // Literal v1 bytes: a queued instance keeps its input across a deployment.
  expect(wikiPublicationWorkflowInputCodec.safeDecodeJson(
    '{"schemaVersion":1,"data":{"task":"retain"}}',
  )).toMatchObject({ success: true, data: { data: { task: 'retain' } } });
  expect(wikiPublicationWorkflowInputCodec.safeDecodeJson(
    '{"schemaVersion":1,"data":{"task":"rebuild"}}',
  ).success).toBe(false);
  expect(wikiPublicationWorkflowInputCodec.safeDecodeJson(
    '{"schemaVersion":2,"data":{"task":"publish"}}',
  ).success).toBe(false);
});
