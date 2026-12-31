import * as z from 'zod';
import {
  lazyProvision,
  provisionLoaders,
  type DeployProvision,
  type RuntimeEnvironmentProvision,
  type WafEmergencyProvision,
  type WafRuleset,
} from '@daoyuan/app-manifest/provisions';

const name = z.string().regex(/^[a-z][a-z0-9-]*$/u);
const worker = z.strictObject({
  name,
  workers: z.strictObject({ preview: z.string().min(1).optional(), production: z.string().min(1).optional() })
    .refine((workers) => workers.preview !== undefined || workers.production !== undefined, 'Declare at least one target')
    .readonly(),
  deploymentInput: z.literal('cloudflare-env-file').optional(),
  artifact: z.literal('dist/server').optional(),
  deploy: lazyProvision<DeployProvision>(),
  runtimeEnvironment: lazyProvision<RuntimeEnvironmentProvision>().optional(),
  responseStore: z.literal(true).optional(),
});

const ruleset = lazyProvision<WafRuleset>().extend({ emergency: lazyProvision<WafEmergencyProvision>().optional() });

/** Loading a declaration runs no App code. Only a worker in that App's workspace calls its loaders. */
export const appDeclarationSchema = z.strictObject({
  worker: worker.optional(),
  waf: z.strictObject({
    packageFilter: z.string().min(1),
    rulesets: z.record(name, ruleset).readonly(),
  }).optional(),
  provides: provisionLoaders.partial().readonly().optional(),
});

export type WorkerDeclaration = Readonly<z.output<typeof worker>>;
export type RulesetDeclaration = Readonly<z.output<typeof ruleset>>;
export type AppDeclaration = Readonly<z.output<typeof appDeclarationSchema>>;

/** Contextual type for daoyuan.config.ts. The CLI validates dynamic module exports on import. */
export function defineApp(declaration: AppDeclaration): AppDeclaration {
  return declaration;
}
