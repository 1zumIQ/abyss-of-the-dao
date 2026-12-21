import { expect, it } from 'vitest';

import { WIKI_PUBLICATION_MAX_PACKAGES, wikiPublicationWorkflowInputCodec } from '@daoyuan/wiki-authoring/publication';

const decode = (json: string) => wikiPublicationWorkflowInputCodec.safeDecodeJson(json);

it('decodes the v1 input of a queued instance and rejects other tasks', () => {
  // Literal v1 bytes: a queued instance keeps its input across a deployment.
  expect(decode('{"schemaVersion":1,"data":{"task":"retain"}}'))
    .toMatchObject({ success: true, data: { data: { task: 'retain' } } });
  expect(decode('{"schemaVersion":1,"data":{"task":"publish","origin":"scheduled"}}'))
    .toMatchObject({ success: true, data: { data: { task: 'publish', origin: 'scheduled' } } });
  expect(decode(
    '{"schemaVersion":1,"data":{"task":"takedown","entry":'
      + '{"packageId":"dlc:daoyuan.pack","entryId":"0198c0de-0000-7000-8000-000000000001"}}}',
  )).toMatchObject({ success: true, data: { data: { task: 'takedown', entry: { packageId: 'dlc:daoyuan.pack' } } } });
  expect(decode('{"schemaVersion":1,"data":{"task":"rebuild"}}').success).toBe(false);
  expect(decode('{"schemaVersion":2,"data":{"task":"publish","origin":"scheduled"}}').success).toBe(false);
});

it('rejects a run that names no origin or no real entry', () => {
  expect(decode('{"schemaVersion":1,"data":{"task":"publish"}}').success).toBe(false);
  expect(decode('{"schemaVersion":1,"data":{"task":"publish","origin":"cron"}}').success).toBe(false);
  expect(decode('{"schemaVersion":1,"data":{"task":"takedown"}}').success).toBe(false);
  expect(decode(
    '{"schemaVersion":1,"data":{"task":"takedown","entry":{"packageId":"pack","entryId":"0198c0de-0000-7000-8000-000000000001"}}}',
  ).success).toBe(false);
  expect(decode(
    '{"schemaVersion":1,"data":{"task":"takedown","entry":{"packageId":"dlc:daoyuan.pack","entryId":"workshop:1"}}}',
  ).success).toBe(false);
});

it('decodes a publish run that names the packages it may change, and refuses an empty or unbounded list', () => {
  const named = (packageIds: readonly string[]) => decode(JSON.stringify({
    schemaVersion: 1,
    data: { task: 'publish', origin: 'source_event', packageIds },
  }));

  expect(named(['dlc:daoyuan.pack'])).toMatchObject({
    success: true,
    data: { data: { task: 'publish', origin: 'source_event', packageIds: ['dlc:daoyuan.pack'] } },
  });
  expect(named([]).success).toBe(false);
  expect(named(['pack']).success).toBe(false);
  expect(named(Array.from({ length: WIKI_PUBLICATION_MAX_PACKAGES + 1 }, (_, index) => `dlc:daoyuan.p${index}`)).success)
    .toBe(false);
});
