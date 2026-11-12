import 'server-only';

import { buildScriptReviewReferencePrefix } from '@daoyuan/blob/workshop';
import { scriptReviewAgentSettingsPolicy } from '@daoyuan/script-review/domain/agent-settings';
import { scriptReviewSdk } from '@daoyuan/script-review/domain/references';

import type { WorkshopAgentModelAccess } from './agent-model';
import type { WorkshopAgentSdk } from './agent-sdk';

/** Each environment's own AI Gateway for Script Review, so its logs, limits and spend stay apart. */
export const SCRIPT_REVIEW_AI_GATEWAYS = Object.freeze({
  production: 'daoyuan-workshop-script-review',
  preview: 'daoyuan-workshop-preview-script-review',
  development: 'daoyuan-workshop-local-script-review',
} as const satisfies Record<Cloudflare.Env['DAOYUAN_ENVIRONMENT'], string>);

/** How the Script Review Agent reaches its model: its own key secrets and gateways. */
export const SCRIPT_REVIEW_AGENT_MODEL_ACCESS = Object.freeze({
  agent: 'Script Review Agent',
  keySecretPrefix: scriptReviewAgentSettingsPolicy.keySecretPrefix,
  gateways: SCRIPT_REVIEW_AI_GATEWAYS,
}) satisfies WorkshopAgentModelAccess;

/** The review SDK's published commits in this Worker's private bucket. */
export const WORKSHOP_SCRIPT_REVIEW_SDK = Object.freeze({
  name: 'review SDK',
  definition: scriptReviewSdk,
  prefix: buildScriptReviewReferencePrefix,
}) satisfies WorkshopAgentSdk;
