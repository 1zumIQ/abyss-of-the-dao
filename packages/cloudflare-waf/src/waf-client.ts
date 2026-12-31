import { execFile, type ExecFileException } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  cloudflareRulesErrorDetails,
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

/** How a child process ended: its system error code, signal or exit code. */
function commandEnd({ code, signal }: ExecFileException): string {
  return signal ? `terminated by ${signal}` : typeof code === 'number' ? `exit code ${code}` : code ?? 'unknown';
}

/**
 * Reads the token of the workspace's Wrangler login; `environment` replaces the
 * inherited one. A failure keeps no output of Wrangler, which can hold the token.
 */
export function readWranglerAuthToken(
  packageFilter: string,
  environment?: Readonly<Record<string, string | undefined>>,
): Promise<string> {
  return runPromise(Effect.gen(function* () {
    const { stdout } = yield* portStep(() => execFileAsync(
      'pnpm',
      ['--filter', packageFilter, 'exec', 'wrangler', 'auth', 'token', '--json'],
      { cwd: repoRoot, ...(environment ? { env: { ...environment } as NodeJS.ProcessEnv } : {}) },
    ), (error) => new Error(`Unable to read Wrangler auth token (${commandEnd(error as ExecFileException)})`));
    const parsed = yield* Effect.try({
      try: () => wranglerTokenSchema.parse(JSON.parse(stdout) as unknown),
      // oxlint-disable-next-line daoyuan-errors/map-error-keeps-cause -- A JSON parse error quotes its input, which can be the token.
      catch: (error) => new Error(
        `Unable to read Wrangler auth token: its output is ${error instanceof SyntaxError ? 'not JSON' : 'not a token record'}`,
      ),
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

  const write = (phase: CloudflareWafPhase, pathname: string, method: string, body: unknown) => runPromise(
    cloudflareRulesRequest(token, cloudflareRulesService(phase), pathname, { method, body: JSON.stringify(body) }).pipe(
      Effect.asVoid,
    ),
  );

  return {
    readPhase: (phase) => runPromise(cloudflareRulesRequest(
      token,
      cloudflareRulesService(phase),
      entrypointPath(phase),
      { method: 'GET' },
    ).pipe(
      Effect.flatMap((body) => Effect.try({
        try: () => readCloudflareRuleset(body, cloudflareRulesService(phase)),
        catch: (cause) => cause,
      })),
      // A phase without rules has no entrypoint ruleset yet.
      Effect.catchIf((error) => error instanceof CloudflareRulesRefused && error.status === 404, () => Effect.succeed(null)),
    )),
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

/** Cloudflare answered in its own format that it did not do what was asked. */
class CloudflareRulesRefused extends Data.TaggedError('CloudflareRulesRefused')<{
  readonly status: number;
  readonly message: string;
}> {}

const cloudflareRulesRequest = Effect.fn('cloudflare-waf.request')(function* (
  token: Promise<string>,
  service: string,
  pathname: string,
  init: RequestInit,
): Effect.fn.Return<CloudflareRulesResponse, unknown> {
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
  if (!response.ok || !body.success) {
    return yield* Effect.fail(new CloudflareRulesRefused({
      status: response.status,
      message: `${service} request failed (${response.status})${cloudflareRulesErrorDetails(body)}`,
    }));
  }
  return body;
});
