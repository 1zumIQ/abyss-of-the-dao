import 'server-only';

import { createHash } from 'node:crypto';

import {
  authoringDraftCodec,
  type AuthoringDraftDataV1,
} from '@/modules/content/domain';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

export type EncodedAuthoringDraft = Readonly<{
  envelope: ReturnType<typeof authoringDraftCodec.encode>;
  canonicalJson: string;
  contentHash: string;
  payloadBytes: number;
}>;

export function encodeAuthoringDraftForStorage(
  data: AuthoringDraftDataV1,
): EncodedAuthoringDraft {
  const envelope = authoringDraftCodec.encode(data);
  const canonicalJson = requireCanonicalJson(envelope);
  const bytes = Buffer.from(canonicalJson, 'utf8');
  return Object.freeze({
    envelope,
    canonicalJson,
    contentHash: createHash('sha256').update(bytes).digest('hex'),
    payloadBytes: bytes.byteLength,
  });
}
