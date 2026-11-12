import { z } from 'zod';

import type {
  DeployProvision,
  Provisions,
  RuntimeEnvironmentProvision,
  WafEmergencyProvision,
  WafRuleset,
} from './provisions';
import { PROVISION_NAMES } from './provisions';

export { readWranglerWorkerNames } from '@daoyuan/workers-builds/wrangler-source';
export type * from './provisions';
export { PROVISION_NAMES } from './provisions';

/**
 * An App's declaration, `apps/<app>/daoyuan.config.ts`: the data the CLI's
 * capabilities act on, and lazy references to the App libraries that
 * implement its provisions. Loading a declaration runs no App code; the
 * kernel forks a capability into the App's workspace before any `load` runs.
 */
export type Lazy<T> = Readonly<{
  load: () => Promise<T>;
  /** Node import conditions the loaded module graph needs. */
  conditions?: readonly string[];
}>;

export type WorkerDeclaration = Readonly<{
  /** The `--worker` value. */
  name: string;
  /** Cloudflare Worker name for each target the Worker exists in. */
  workers: Readonly<Partial<Record<'preview' | 'production', string>>>;
  /** `.env.cloudflare.<target>` must be readable before a deploy check. */
  deploymentInput?: 'cloudflare-env-file';
  /** `dist/server` holds a generated Workers Builds artifact the shared check asserts. */
  artifact?: 'dist/server';
  deploy: Lazy<DeployProvision>;
  runtimeEnvironment?: Lazy<RuntimeEnvironmentProvision>;
  /** The Worker has a Response Store bucket (`CACHE_BODIES`). */
  responseStore?: true;
}>;

export type RulesetDeclaration = Lazy<WafRuleset> & Readonly<{
  emergency?: Lazy<WafEmergencyProvision>;
}>;

export type WafDeclaration = Readonly<{
  /** Turbo package filter the Cloudflare WAF client authenticates for. */
  packageFilter: string;
  rulesets: Readonly<Record<string, RulesetDeclaration>>;
}>;

export type AppDeclaration = Readonly<{
  worker?: WorkerDeclaration;
  waf?: WafDeclaration;
  provides?: Readonly<{ [Name in keyof Provisions]?: Lazy<Provisions[Name]> }>;
}>;

const name = z.string().regex(/^[a-z][a-z0-9-]*$/u);
const lazy = z.strictObject({
  load: z.custom<() => Promise<unknown>>((value) => typeof value === 'function', 'Expected a load function'),
  conditions: z.array(z.string().min(1)).optional(),
});

/** What the kernel accepts as a declaration; the App's typecheck checks what each `load` returns. */
export const appDeclarationSchema = z.strictObject({
  worker: z.strictObject({
    name,
    workers: z.strictObject({ preview: z.string().min(1).optional(), production: z.string().min(1).optional() })
      .refine((workers) => workers.preview !== undefined || workers.production !== undefined, 'Declare at least one target'),
    deploymentInput: z.literal('cloudflare-env-file').optional(),
    artifact: z.literal('dist/server').optional(),
    deploy: lazy,
    runtimeEnvironment: lazy.optional(),
    responseStore: z.literal(true).optional(),
  }).optional(),
  waf: z.strictObject({
    packageFilter: z.string().min(1),
    rulesets: z.record(name, lazy.extend({ emergency: lazy.optional() })),
  }).optional(),
  provides: z.strictObject(Object.fromEntries(PROVISION_NAMES.map((key) => [key, lazy.optional()]))).optional(),
});

export function defineApp(declaration: AppDeclaration): AppDeclaration {
  appDeclarationSchema.parse(declaration);
  return declaration;
}
