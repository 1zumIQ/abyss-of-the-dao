import { z } from 'zod';

import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';

import type {
  SignedPublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture';

export const CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE =
  'DAOYUAN_WORKSHOP_CLOUDFLARE_PREVIEW_FIXTURE_PATH';
export const CLOUDFLARE_PREVIEW_FIXTURE_DIRECTORY_VARIABLE =
  'DAOYUAN_WORKSHOP_CLOUDFLARE_PREVIEW_FIXTURE_DIRECTORY';
export const CLOUDFLARE_PREVIEW_ORIGIN = 'http://127.0.0.1:3301';

const canonicalBase64Schema = z.string()
  .min(4)
  .max(16 * 1_024 * 1_024)
  .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u);

const fixtureDataSchema = z.strictObject({
  contentBaseUrl: z.url().max(2_048).superRefine((value, context) => {
    const url = new URL(value);
    if (
      url.protocol !== 'https:'
      || url.username !== ''
      || url.password !== ''
      || url.search !== ''
      || url.hash !== ''
      || !url.pathname.endsWith('/')
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid content base URL' });
    }
  }),
  currentPathname: z.string()
    .regex(/^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]+$/u),
  descriptorBase64: canonicalBase64Schema,
  indexBase64: canonicalBase64Schema,
  indexPathname: z.string()
    .regex(/^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]+$/u),
  trustedPublicKeyRegistry: z.string().min(1).max(65_536),
});

const fixtureEnvelopeSchema = createEnvelopeSchema(1, fixtureDataSchema);

const fixtureCodec = createVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: fixtureDataSchema,
  persistedSchema: fixtureEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

function encodeBytes(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

function decodeBytes(encoded: string): Uint8Array {
  return Uint8Array.from(Buffer.from(encoded, 'base64'));
}

export function encodeCloudflarePreviewFixture(
  fixture: SignedPublicRouteRegistryFixture,
): string {
  return fixtureCodec.encodeJson({
    contentBaseUrl: fixture.contentBaseUrl,
    currentPathname: fixture.currentPathname,
    descriptorBase64: encodeBytes(fixture.descriptorBytes),
    indexBase64: encodeBytes(fixture.indexBytes),
    indexPathname: fixture.indexPathname,
    trustedPublicKeyRegistry: fixture.trustedPublicKeyRegistry,
  });
}

export function decodeCloudflarePreviewFixture(
  serialized: string,
): SignedPublicRouteRegistryFixture {
  const fixture = fixtureCodec.decodeJson(serialized).data;
  return Object.freeze({
    contentBaseUrl: fixture.contentBaseUrl,
    currentPathname: fixture.currentPathname,
    descriptorBytes: decodeBytes(fixture.descriptorBase64),
    indexBytes: decodeBytes(fixture.indexBase64),
    indexPathname: fixture.indexPathname,
    trustedPublicKeyRegistry: fixture.trustedPublicKeyRegistry,
  });
}
