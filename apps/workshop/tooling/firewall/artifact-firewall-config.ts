import type { FirewallCondition, FirewallRule } from '@daoyuan/cloudflare-waf/fingerprint';

export type { FirewallRule };

export const WORKSHOP_ARTIFACT_FIREWALL_PATH =
  '^/workshop/api/registry/packages/[^/]+/releases/[^/]+/artifact/?$';

const deployedEnvironments: FirewallCondition = {
  type: 'environment',
  op: 'inc',
  value: ['preview', 'production'],
};

function rateLimitAction() {
  return {
    mitigate: {
      action: 'rate_limit',
      rateLimit: {
        algo: 'fixed_window',
        window: 10,
        limit: 50,
        keys: ['ip', 'ja4'],
        action: 'deny',
      },
    },
  };
}

export const WORKSHOP_ARTIFACT_FIREWALL_RULES: readonly FirewallRule[] =
  Object.freeze([
    {
      name: 'Workshop artifact unsupported method deny',
      description: 'Deny unsupported methods on the canonical artifact route',
      active: true,
      conditionGroup: [{
        conditions: [
          deployedEnvironments,
          { type: 'path', op: 're', value: WORKSHOP_ARTIFACT_FIREWALL_PATH },
          { type: 'method', op: 'ninc', value: ['GET', 'HEAD'] },
        ],
      }],
      action: { mitigate: { action: 'deny' } },
    },
    {
      name: 'Workshop artifact GET HEAD rate limit',
      description: 'Rate limit artifact entry requests per IP and JA4',
      active: true,
      conditionGroup: [{
        conditions: [
          deployedEnvironments,
          { type: 'method', op: 'inc', value: ['GET', 'HEAD'] },
          { type: 'path', op: 're', value: WORKSHOP_ARTIFACT_FIREWALL_PATH },
        ],
      }],
      action: rateLimitAction(),
    },
    {
      name: 'Workshop artifact Preview emergency stop',
      description: 'Inactive emergency deny for the Preview artifact route',
      active: false,
      conditionGroup: [{
        conditions: [
          { type: 'environment', op: 'eq', value: 'preview' },
          { type: 'path', op: 're', value: WORKSHOP_ARTIFACT_FIREWALL_PATH },
        ],
      }],
      action: { mitigate: { action: 'deny' } },
    },
    {
      name: 'Workshop artifact Production emergency stop',
      description: 'Inactive emergency deny for the Production artifact route',
      active: false,
      conditionGroup: [{
        conditions: [
          { type: 'environment', op: 'eq', value: 'production' },
          { type: 'path', op: 're', value: WORKSHOP_ARTIFACT_FIREWALL_PATH },
        ],
      }],
      action: { mitigate: { action: 'deny' } },
    },
  ]);

export const WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME = Object.freeze({
  preview: 'Workshop artifact Preview emergency stop',
  production: 'Workshop artifact Production emergency stop',
} as const);
