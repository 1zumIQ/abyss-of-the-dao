import 'server-only';

import { createHmac } from 'node:crypto';

import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import { discordSubjectSchema } from '@daoyuan/auth/contracts';
import * as z from 'zod';

import type {
  WorkshopIdentityHmacKey,
  WorkshopIdentityKeyConfig,
} from './config';

const DISCORD_SUBJECT_KEY_PURPOSE = 'daoyuan.workshop.discord-subject-key:v1\0';
const PUBLISHER_ID_PURPOSE = 'daoyuan.workshop.publisher-id:v1\0';

const discordSubjectKeySchema = z.string().regex(/^dsk_v[1-9]\d*_[0-9a-f]{64}$/u);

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

/** Every key an existing profile may be stored under: the active one, which writes use, then the retained ones. */
export function deriveDiscordSubjectKeys(
  subject: string,
  config: WorkshopIdentityKeyConfig,
): Readonly<{ active: string; all: readonly string[] }> {
  const verifiedSubject = discordSubjectSchema.parse(subject);
  const active = deriveDiscordSubjectKey(verifiedSubject, config.discordSubjectLookup.active);
  return Object.freeze({
    active,
    all: Object.freeze([
      active,
      ...config.discordSubjectLookup.retained.map((key) => deriveDiscordSubjectKey(verifiedSubject, key)),
    ]),
  });
}

export function derivePublisherId(
  subject: string,
  config: WorkshopIdentityKeyConfig,
): string {
  const verifiedSubject = discordSubjectSchema.parse(subject);
  const digest = deriveDigest(PUBLISHER_ID_PURPOSE, verifiedSubject, config.publisher);
  return publisherIdSchema.parse(`pub_v${config.publisher.keyVersion}_${digest.slice(0, 32)}`);
}
