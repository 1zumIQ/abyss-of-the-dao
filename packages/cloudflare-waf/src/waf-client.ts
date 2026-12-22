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
  cloudflareRulesService,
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

/** Reads the token of the workspace's Wrangler login; `environment` replaces the inherited one. */
export function readWranglerAuthToken(
  packageFilter: string,
  environment?: Readonly<Record<string, string | undefined>>,
): Promise<string> {
  return runPromise(Effect.gen(function* () {
    const { stdout } = yield* portStep(() => execFileAsync(
      'pnpm',
      ['--filter', packageFilter, 'exec', 'wrangler', 'auth', 'token', '--json'],
      { cwd: repoRoot, ...(environment ? { env: { ...environment } as NodeJS.ProcessEnv } : {}) },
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

  const write = (phase: CloudflareWafPhase, pathname: string, method: string, body: unknown) => run(
    cloudflareRulesRequest(token, cloudflareRulesService(phase), pathname, { method, body: JSON.stringify(body) }).pipe(
      Effect.map((response) => assertCloudflareRulesSucceeded(response.body, cloudflareRulesService(phase))),
    ),
  );

  return {
    readPhase: (phase) => run(cloudflareRulesRequest(
      token,
      cloudflareRulesService(phase),
      entrypointPath(phase),
      { method: 'GET' },
    ).pipe(Effect.map((response) => (
      response.status === 404 ? null : readCloudflareRuleset(response.body, cloudflareRulesService(phase))
    )))),
    createPhase: (phase, rules) => write(
      phase,
      entrypointPath(phase),
      'PUT',
      { rules: rules.map(cloudflareWafRuleInput) },
    ),
    addRule: (rulesetId, rule) => write(
      rule.phase,
      `/zones/${zoneId}/rulesets/${rulesetId}/rules`,
      'POST',
      cloudflareWafRuleInput(rule),
    ),
    updateRule: (rulesetId, ruleId, rule) => write(
      rule.phase,
      `/zones/${zoneId}/rulesets/${rulesetId}/rules/${ruleId}`,
      'PATCH',
      cloudflareWafRuleInput(rule),
    ),
  };
}

/** Runs one request for a Promise method of the client; a throwing decoder rejects it as raised. */
function run<A>(effect: Effect.Effect<A, unknown>): Promise<A> {
  return runPromise(effect.pipe(Effect.catchDefect(Effect.fail)));
}

const cloudflareRulesRequest = Effect.fn('cloudflare-waf.request')(function* (
  token: Promise<string>,
  service: string,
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
      `${service} returned unreadable JSON (${response.status})`,
      { cause: error },
    ),
  });
  if (!response.ok && response.status !== 404) {
    assertCloudflareRulesSucceeded(body, service);
    return yield* Effect.fail(new Error(`${service} request failed (${response.status})`));
  }
  return { status: response.status, body };
});
