import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import {
  assertCloudflareWafResponse,
  cloudflareWafRuleInput,
  decodeCloudflareWafResponse,
  decodeCloudflareWafRulesetResponse,
  type CloudflareWafDesiredRule,
  type CloudflareWafPhase,
  type CloudflareWafResponse,
  type CloudflareWafRuleset,
} from './cloudflare-waf-rules';

const CLOUDFLARE_API_ORIGIN = 'https://api.cloudflare.com/client/v4';

const execFileAsync = promisify(execFile);
const workshopAppRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const root = path.resolve(workshopAppRoot, '../..');

const wranglerTokenSchema = z.object({
  token: z.string().min(1).optional(),
  value: z.string().min(1).optional(),
});

export async function readWranglerAuthToken(): Promise<string> {
  const { stdout } = await execFileAsync(
    'pnpm',
    ['--filter', '@daoyuan/workshop', 'exec', 'wrangler', 'auth', 'token', '--json'],
    { cwd: root },
  );
  const parsed = wranglerTokenSchema.parse(JSON.parse(stdout) as unknown);
  const token = parsed.token ?? parsed.value;
  if (!token) {
    throw new Error('Unable to read Wrangler auth token');
  }
  return token;
}

export type CloudflareWafClient = Readonly<{
  readPhase(phase: CloudflareWafPhase): Promise<CloudflareWafRuleset | null>;
  createPhase(
    phase: CloudflareWafPhase,
    rules: readonly CloudflareWafDesiredRule[],
  ): Promise<void>;
  addRule(rulesetId: string, rule: CloudflareWafDesiredRule): Promise<void>;
  updateRule(
    rulesetId: string,
    ruleId: string,
    rule: CloudflareWafDesiredRule,
  ): Promise<void>;
  deleteRule(rulesetId: string, ruleId: string): Promise<void>;
}>;

export function createCloudflareWafClient(
  zoneId: string,
  token: Promise<string> = readWranglerAuthToken(),
): CloudflareWafClient {
  const entrypointPath = (phase: CloudflareWafPhase) => (
    `/zones/${zoneId}/rulesets/phases/${phase}/entrypoint`
  );

  return {
    async readPhase(phase) {
      const response = await cloudflareWafRequest(
        token,
        entrypointPath(phase),
        { method: 'GET' },
      );
      if (response.status === 404) return null;
      return decodeCloudflareWafRulesetResponse(response.body);
    },
    async createPhase(phase, rules) {
      const response = await cloudflareWafRequest(token, entrypointPath(phase), {
        method: 'PUT',
        body: JSON.stringify({ rules: rules.map(cloudflareWafRuleInput) }),
      });
      assertCloudflareWafResponse(response.body);
    },
    async addRule(rulesetId, rule) {
      const response = await cloudflareWafRequest(
        token,
        `/zones/${zoneId}/rulesets/${rulesetId}/rules`,
        {
          method: 'POST',
          body: JSON.stringify(cloudflareWafRuleInput(rule)),
        },
      );
      assertCloudflareWafResponse(response.body);
    },
    async updateRule(rulesetId, ruleId, rule) {
      const response = await cloudflareWafRequest(
        token,
        `/zones/${zoneId}/rulesets/${rulesetId}/rules/${ruleId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(cloudflareWafRuleInput(rule)),
        },
      );
      assertCloudflareWafResponse(response.body);
    },
    async deleteRule(rulesetId, ruleId) {
      const response = await cloudflareWafRequest(
        token,
        `/zones/${zoneId}/rulesets/${rulesetId}/rules/${ruleId}`,
        { method: 'DELETE' },
      );
      assertCloudflareWafResponse(response.body);
    },
  };
}

export async function cloudflareWafRequest(
  token: Promise<string>,
  pathname: string,
  init: RequestInit,
): Promise<{ status: number; body: CloudflareWafResponse }> {
  const response = await fetch(`${CLOUDFLARE_API_ORIGIN}${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${await token}`,
      'Content-Type': 'application/json',
    },
  });
  const source = await response.text();
  let body: CloudflareWafResponse;
  try {
    body = decodeCloudflareWafResponse(JSON.parse(source) as unknown);
  } catch (error) {
    throw new Error(
      `Cloudflare WAF returned unreadable JSON (${response.status})`,
      { cause: error },
    );
  }
  if (!response.ok && response.status !== 404) {
    assertCloudflareWafResponse(body);
    throw new Error(`Cloudflare WAF request failed (${response.status})`);
  }
  return { status: response.status, body };
}
