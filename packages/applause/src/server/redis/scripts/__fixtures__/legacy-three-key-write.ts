import { LEGACY_THREE_KEY_APPLAUSE_WRITE_SCRIPT_SOURCE } from '../generated/script-sources';

/**
 * Frozen copy of the v2 three-key writer immediately before the limiter
 * moved into reserved fields of the counts hash. Do not update this fixture
 * to match the current writer: it protects the deployment retirement fence.
 */
export const LEGACY_THREE_KEY_APPLAUSE_WRITE_SCRIPT = (
  LEGACY_THREE_KEY_APPLAUSE_WRITE_SCRIPT_SOURCE
);
