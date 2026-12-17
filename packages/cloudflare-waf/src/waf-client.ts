import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import * as Effect from 'effect/Effect';
import { z } from 'zod';

import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  assertCloudflareRulesSucceeded,
  cloudflareRulesResponseSchema,
  readCloudflareRuleset,
  type CloudflareWafDesiredRule,
  type CloudflareWafPhase,
  type CloudflareRulesResponse,
  type CloudflareWafRuleset,
  cloudflareWafRuleInput,
} from '@daoyuan/cloudflare-waf/rules';

const CLOUDFLARE_API_ORIGIN = 'https://api.cloudflare.com/client/v4';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

const wranglerTokenSchema = z.object({
  token: z.string().min(1).optional(),
  value: z.string().min(1).optional(),
});

export function readWranglerAuthToken(
  packageFilter: string,
): Promise<string> {
  return runPromise(Effect.gen(function* () {
    const { stdout } = yield* portStep(() => execFileAsync(
      'pnpm',
      ['--filter', packageFilter, 'exec', 'wrangler', 'auth', 'token', '--json'],
      { cwd: repoRoot },
    ));
    const parsed = yield* Effect.try({
      try: () => wranglerTokenSchema.parse(JSON.parse(stdout) as unknown),
      catch: (error) => error,
    });
    const token = parsed.token ?? parsed.value;
    if (!token) {
      return yield* Effect.fail(new Error('Unable to read Wrangler auth token'));
    }
    return token;
  }));
}

export type CloudflareWafClientOptions = Readonly<{
  packageFilter: string;
  token?: Promise<string>;
}>;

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
}>;

export function createCloudflareWafClient(
  zoneId: string,
  options: CloudflareWafClientOptions,
): CloudflareWafClient {
  const token = options.token
    ?? readWranglerAuthToken(options.packageFilter);
  const entrypointPath = (phase: CloudflareWafPhase) => (
    `/zones/${zoneId}/rulesets/phases/${phase}/entrypoint`
  );

  return {
    readPhase: (phase) => run(cloudflareWafRequest(
      token,
      entrypointPath(phase),
      { method: 'GET' },
    ).pipe(Effect.map((response) => (
      response.status === 404 ? null : readCloudflareRuleset(response.body, 'Cloudflare WAF')
    )))),
    createPhase: (phase, rules) => run(cloudflareWafRequest(token, entrypointPath(phase), {
      method: 'PUT',
      body: JSON.stringify({ rules: rules.map(cloudflareWafRuleInput) }),
    }).pipe(Effect.map((response) => assertCloudflareRulesSucceeded(response.body, 'Cloudflare WAF')))),
    addRule: (rulesetId, rule) => run(cloudflareWafRequest(
      token,
      `/zones/${zoneId}/rulesets/${rulesetId}/rules`,
      {
        method: 'POST',
        body: JSON.stringify(cloudflareWafRuleInput(rule)),
      },
    ).pipe(Effect.map((response) => assertCloudflareRulesSucceeded(response.body, 'Cloudflare WAF')))),
    updateRule: (rulesetId, ruleId, rule) => run(cloudflareWafRequest(
      token,
      `/zones/${zoneId}/rulesets/${rulesetId}/rules/${ruleId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(cloudflareWafRuleInput(rule)),
      },
    ).pipe(Effect.map((response) => assertCloudflareRulesSucceeded(response.body, 'Cloudflare WAF')))),
  };
}

/** Runs one request for a Promise method of the client; a throwing decoder rejects it as raised. */
function run<A>(effect: Effect.Effect<A, unknown>): Promise<A> {
  return runPromise(effect.pipe(Effect.catchDefect(Effect.fail)));
}

const cloudflareWafRequest = Effect.fn('cloudflare-waf.request')(function* (
  token: Promise<string>,
  pathname: string,
  init: RequestInit,
): Effect.fn.Return<{ status: number; body: CloudflareRulesResponse }, unknown> {
  const authorization = yield* awaitPort(token);
  const response = yield* portStep(() => fetch(`${CLOUDFLARE_API_ORIGIN}${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${authorization}`,
      'Content-Type': 'application/json',
    },
  }));
  const source = yield* portStep(() => response.text());
  const body = yield* Effect.try({
    try: () => cloudflareRulesResponseSchema.parse(JSON.parse(source)),
    catch: (error) => new Error(
      `Cloudflare WAF returned unreadable JSON (${response.status})`,
      { cause: error },
    ),
  });
  if (!response.ok && response.status !== 404) {
    assertCloudflareRulesSucceeded(body, 'Cloudflare WAF');
    return yield* Effect.fail(new Error(`Cloudflare WAF request failed (${response.status})`));
  }
  return { status: response.status, body };
});
