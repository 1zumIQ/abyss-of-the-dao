import { normalizeVersionKey, type VersionKey } from '../../shared/version';
import { DEFAULT_SHARE_REV, normalizeShareFragment, normalizeShareMessage, normalizeShareRev, type ShareRev } from '../../shared/share';
export {
  DEFAULT_SHARE_REV,
  DEFAULT_SHARE_MESSAGE,
  SHARE_FRAGMENT_MAX_LENGTH,
  SHARE_MESSAGE_MAX_LENGTH,
  getShareMessageDisplayText,
  normalizeDirectShareText,
  normalizeShareFragment,
  normalizeShareId,
  normalizeShareMessage,
  normalizeShareRev,
} from '../../shared/share';

export type ShareLandingPayload = {
  name: string;
  version?: VersionKey;
  rev?: ShareRev;
  message?: string;
  fragment?: string;
};

export function normalizeShareLandingPayload(value: unknown): ShareLandingPayload | null {
  if (!value || typeof value !== 'object') return null;
  const payload = value as Record<string, unknown>;
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!name) return null;

  const version = normalizeVersionKey(payload.version);
  if (!version) return null;
  const message = normalizeShareMessage(payload.message);
  const fragment = normalizeShareFragment(payload.fragment);
  const rev = fragment ? 2 : (normalizeShareRev(payload.rev) ?? DEFAULT_SHARE_REV);

  return {
    name,
    ...(version ? { version } : {}),
    ...(rev ? { rev } : {}),
    ...(message ? { message } : {}),
    ...(fragment ? { fragment } : {}),
  };
}
