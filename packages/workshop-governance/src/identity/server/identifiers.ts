import 'server-only';

import { createHmac } from 'node:crypto';

import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import { discordSubjectSchema } from '@daoyuan/auth/contracts';
import { z } from 'zod';

import type {
  WorkshopIdentityHmacKey,
  WorkshopIdentityKeyConfig,
} from './config';

const DISCORD_SUBJECT_KEY_PURPOSE = 'daoyuan.workshop.discord-subject-key:v1\0';
const PUBLISHER_ID_PURPOSE = 'daoyuan.workshop.publisher-id:v1\0';

export const discordSubjectKeySchema = z.string().regex(/^dsk_v[1-9]\d*_[0-9a-f]{64}$/u);

export type DerivedDiscordSubjectKeyCandidate = Readonly<{
  keyVersion: number;
  discordSubjectKey: string;
  isActive: boolean;
}>;

function deriveDigest(
  purpose: string,
  subject: string,
  key: WorkshopIdentityHmacKey,
): string {
  return createHmac('sha256', key.secretKey)
    .update(purpose, 'utf8')
    .update(subject, 'utf8')
    .digest('hex');
}

function deriveDiscordSubjectKey(
  subject: string,
  key: WorkshopIdentityHmacKey,
): string {
  return discordSubjectKeySchema.parse(
    `dsk_v${key.keyVersion}_${deriveDigest(DISCORD_SUBJECT_KEY_PURPOSE, subject, key)}`,
  );
}

export function deriveDiscordSubjectKeyCandidates(
  subject: string,
  config: WorkshopIdentityKeyConfig,
): readonly DerivedDiscordSubjectKeyCandidate[] {
  const verifiedSubject = discordSubjectSchema.parse(subject);
  return Object.freeze([
    Object.freeze({
      keyVersion: config.discordSubjectLookup.active.keyVersion,
      discordSubjectKey: deriveDiscordSubjectKey(
        verifiedSubject,
        config.discordSubjectLookup.active,
      ),
      isActive: true,
    }),
    ...config.discordSubjectLookup.retained.map((key) => Object.freeze({
      keyVersion: key.keyVersion,
      discordSubjectKey: deriveDiscordSubjectKey(verifiedSubject, key),
      isActive: false,
    })),
  ]);
}

export function derivePublisherId(
  subject: string,
  config: WorkshopIdentityKeyConfig,
): string {
  const verifiedSubject = discordSubjectSchema.parse(subject);
  const digest = deriveDigest(PUBLISHER_ID_PURPOSE, verifiedSubject, config.publisher);
  return publisherIdSchema.parse(`pub_v${config.publisher.keyVersion}_${digest.slice(0, 32)}`);
}
