import { normalizeImageVersion, type ImageVersion } from './character';
import { normalizeShareFragment, normalizeShareMessage } from '../../shared/share';
export {
  DEFAULT_SHARE_MESSAGE,
  SHARE_FRAGMENT_MAX_LENGTH,
  SHARE_MESSAGE_MAX_LENGTH,
  getShareMessageDisplayText,
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
} from '../../shared/share';

export type ShareLandingPayload = {
  name: string;
  version?: ImageVersion;
  rev?: 2;
  message?: string;
  fragment?: string;
};

export function normalizeShareRev(value: unknown): 2 | undefined {
  return value === 2 || value === '2' ? 2 : undefined;
}

export function normalizeShareLandingPayload(value: unknown): ShareLandingPayload | null {
  if (!value || typeof value !== 'object') return null;
  const payload = value as Record<string, unknown>;
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!name) return null;

  const version = normalizeImageVersion(payload.version);
  const message = normalizeShareMessage(payload.message);
  const fragment = normalizeShareFragment(payload.fragment);
  const rev = normalizeShareRev(payload.rev) ?? (fragment ? 2 : undefined);

  return {
    name,
    ...(version ? { version } : {}),
    ...(rev ? { rev } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
  };
}
