import 'server-only';

/** Each environment's own AI Gateway for Script Review, so its logs, limits and spend stay apart. */
export const SCRIPT_REVIEW_AI_GATEWAYS = Object.freeze({
  production: 'daoyuan-workshop-script-review',
  preview: 'daoyuan-workshop-preview-script-review',
  development: 'daoyuan-workshop-local-script-review',
} as const satisfies Record<Cloudflare.Env['DAOYUAN_ENVIRONMENT'], string>);
