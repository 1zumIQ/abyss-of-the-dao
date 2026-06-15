'use server';

import { headers } from 'next/headers';
import { findDatasetCharacterByName } from '../../server/dataset';
import { normalizeVersionKey, LEGACY_SHARE_VERSION_KEY } from '../../config/versions';
import {
  createShareId,
  DEFAULT_SHARE_REV,
  normalizeShareFragment,
  normalizeShareMessage,
  normalizeShareRev,
  SHARE_TTL_SECONDS,
  upstashShareStore,
  type SharePayload,
} from '../../server/share-store';

export interface CreateSharePayload {
  name: string;
  version: string;
  rev?: number;
  message?: string;
  fragment?: string;
}

export async function createShareAction(payload: CreateSharePayload) {
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  const message = normalizeShareMessage(payload.message);
  const fragment = normalizeShareFragment(payload.fragment);
  const rev = fragment ? 2 : (normalizeShareRev(payload.rev) ?? DEFAULT_SHARE_REV);

  if (!name) {
    throw new Error('Name is required');
  }

  const version = normalizeVersionKey(payload.version);
  if (!version) {
    throw new Error('Invalid version');
  }

  const character = await findDatasetCharacterByName(version, name);
  if (!character) {
    throw new Error('Character not found');
  }

  const headersList = await headers();
  const proto = headersList.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
  const forwardedHost = headersList.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || headersList.get('host') || 'localhost:3000';

  let origin = `${proto}://${host}`;
  if (host === 'vercel.com' || host === 'www.vercel.com') {
    const vercelUrl = process.env.VERCEL_ENV === 'production'
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
      : process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;
    if (vercelUrl) {
      origin = `https://${vercelUrl}`;
    }
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const id = createShareId();
    const storePayload: SharePayload = {
      schemaVersion: 1,
      name: character.name,
      version,
      ...(rev ? { rev } : {}),
      ...(message ? { message } : {}),
      ...(fragment ? { fragment } : {}),
      createdAt: new Date().toISOString(),
    };
    const created = await upstashShareStore.create(id, storePayload, SHARE_TTL_SECONDS);
    if (created) {
      return {
        id,
        url: `${origin}/share/${id}`,
        expiresInSeconds: SHARE_TTL_SECONDS,
      };
    }
  }

  throw new Error('Unable to create share link');
}

export async function getShareAction(shareId: string) {
  const payload = await upstashShareStore.get(shareId);
  if (!payload) {
    return { error: 'Share expired', expired: true };
  }

  const version = payload.version ?? LEGACY_SHARE_VERSION_KEY;
  const character = await findDatasetCharacterByName(version, payload.name);
  if (!character) {
    return { error: 'Character not found' };
  }

  return {
    name: character.name,
    version,
    ...(payload.rev ? { rev: payload.rev } : {}),
    ...(payload.message ? { message: payload.message } : {}),
    ...(payload.fragment ? { fragment: payload.fragment } : {}),
  };
}
