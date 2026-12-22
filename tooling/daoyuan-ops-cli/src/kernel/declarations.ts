import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import * as Effect from 'effect/Effect';

import type { ProvisionName } from '@daoyuan/app-manifest/provisions';
import { appDeclarationSchema, type AppDeclaration } from '@daoyuan/app-manifest/declaration';
import { portStep } from '@daoyuan/effect-kit/ports';

import type { OperationContract } from './operation';

/**
 * Declarations, discovered at run time: `apps/<app>/daoyuan.config.ts`, and
 * `tooling/<workspace>/daoyuan.config.ts` for the tooling workspaces that
 * bind package libraries, such as `tooling/data-operations` for the data
 * packages. Packages hold none: they depend on neither the App manifest nor
 * the CLI. Only a workspace's own root is read, so the fixture declarations
 * nested in this CLI's tests are never discovered. The CLI never imports a
 * declaring workspace statically. `load` references stay unevaluated in the
 * supervisor; only the worker inside the declaring workspace calls them.
 */
const DECLARATION_FILE = 'daoyuan.config.ts';
/** Workspace parents whose direct children may declare. */
const DECLARING_PARENTS = ['apps', 'tooling'] as const;
export const CLI_WORKSPACE = 'tooling/daoyuan-ops-cli';

export type LoadedDeclaration = Readonly<{
  /** Repository-relative workspace, such as `apps/<app>` or `tooling/data-operations`. */
  workspace: string;
  declaration: AppDeclaration;
}>;

export function declarationPaths(repositoryRoot: string): readonly string[] {
  return DECLARING_PARENTS.flatMap((parent) => readdirSync(join(repositoryRoot, parent), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(repositoryRoot, parent, entry.name, DECLARATION_FILE)))
    .map((entry) => `${parent}/${entry.name}`)
    .sort());
}

export const importDeclaration = Effect.fn('ops-cli.import-declaration')(function* (repositoryRoot: string, workspace: string) {
  const module = (yield* portStep(() => import(pathToFileURL(join(repositoryRoot, workspace, DECLARATION_FILE)).href))) as { default?: unknown };
  const parsed = appDeclarationSchema.safeParse(module.default);
  if (!parsed.success) {
    return yield* Effect.fail(new Error(
      `${workspace}/${DECLARATION_FILE} is invalid: ${parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    ));
  }
  return parsed.data;
});

export const loadDeclarations = Effect.fn('ops-cli.load-declarations')(function* (repositoryRoot: string) {
  const workspaces = declarationPaths(repositoryRoot);
  return yield* Effect.forEach(workspaces, (workspace) => importDeclaration(repositoryRoot, workspace).pipe(
    Effect.map((declaration): LoadedDeclaration => ({ workspace, declaration })),
  ), { concurrency: 'unbounded' });
});

/** How the worker finds its subject again inside the declaring workspace. */
export type SubjectReference =
  | Readonly<{ kind: 'cli' }>
  | Readonly<{ kind: 'provision'; workspace: string; provision: ProvisionName }>
  | Readonly<{ kind: 'worker'; workspace: string; name: string }>
  | Readonly<{ kind: 'ruleset'; workspace: string; name: string }>;

export type RunTarget = Readonly<{
  /** Target name for `each` capabilities; absent otherwise. */
  name?: string;
  workspace: string;
  conditions: readonly string[];
  subject: SubjectReference;
}>;

export type TargetResolution =
  | Readonly<{ ok: true; facet?: string; targets: readonly RunTarget[]; skipped: readonly Readonly<{ name: string; reason: string }>[] }>
  | Readonly<{ ok: false; reason: string }>;

function conditionsOf(value: { conditions?: readonly string[] } | true | undefined): readonly string[] {
  return value && value !== true ? value.conditions ?? [] : [];
}

type WithoutKind<Placement> = Placement extends unknown ? Omit<Placement, 'kind'> : never;
type FacetPlacement = WithoutKind<Extract<OperationContract['runsIn'], { kind: 'each' }>>;

/** Every declared Worker or ruleset a placement can run in; `unavailable` says why `target` leaves one out. */
function facetCandidates(placement: FacetPlacement, declarations: readonly LoadedDeclaration[], target?: unknown) {
  return placement.facet === 'worker'
    ? declarations.flatMap(({ workspace, declaration }) => {
      const worker = declaration.worker;
      if (!worker || (placement.requires && !worker[placement.requires])) return [];
      const environment = typeof target === 'string' ? target as keyof typeof worker.workers : undefined;
      return [{
        name: worker.name,
        workspace,
        conditions: conditionsOf(placement.requires ? worker[placement.requires] : undefined),
        subject: { kind: 'worker', workspace, name: worker.name } as const,
        unavailable: environment && !worker.workers[environment] ? `${worker.name} has no ${environment} Worker` : undefined,
      }];
    })
    : declarations.flatMap(({ workspace, declaration }) => Object.entries(declaration.waf?.rulesets ?? {}).flatMap(([name, ruleset]) => {
      if (placement.requires && !ruleset.emergency) return [];
      return [{
        name,
        workspace,
        conditions: conditionsOf(placement.requires ? ruleset.emergency : ruleset),
        subject: { kind: 'ruleset', workspace, name } as const,
        unavailable: undefined as string | undefined,
      }];
    }));
}

/** The targets one run acts on, from the contract's placement, the parsed input and the declarations. */
export function resolveTargets(
  contract: OperationContract,
  input: Readonly<Record<string, unknown>>,
  declarations: readonly LoadedDeclaration[],
): TargetResolution {
  const placement = contract.runsIn;
  if (placement.kind === 'cli') {
    return {
      ok: true,
      targets: [{ workspace: CLI_WORKSPACE, conditions: placement.conditions ?? [], subject: { kind: 'cli' } }],
      skipped: [],
    };
  }
  if (placement.kind === 'provision') {
    const providers = declarations.filter(({ declaration }) => declaration.provides?.[placement.provision]);
    if (providers.length !== 1) {
      return { ok: false, reason: `${providers.length} Apps provide ${placement.provision}; exactly one must` };
    }
    const { workspace, declaration } = providers[0]!;
    return {
      ok: true,
      targets: [{
        workspace,
        conditions: conditionsOf(declaration.provides?.[placement.provision]),
        subject: { kind: 'provision', workspace, provision: placement.provision },
      }],
      skipped: [],
    };
  }

  const candidates = facetCandidates(placement, declarations, input.target);

  // The contract's enum makes the narrowing flag a string.
  const requested = input[placement.facet] as string | undefined;
  if (requested !== undefined) {
    const match = candidates.find((candidate) => candidate.name === requested);
    if (!match) return { ok: false, reason: `No ${placement.facet} ${requested} supports this command` };
    if (match.unavailable) return { ok: false, reason: match.unavailable };
    const { unavailable: _unavailable, ...target } = match;
    return { ok: true, facet: placement.facet, targets: [target], skipped: [] };
  }
  return {
    ok: true,
    facet: placement.facet,
    targets: candidates.filter((candidate) => !candidate.unavailable).map(({ unavailable: _unavailable, ...target }) => target),
    skipped: candidates.flatMap(({ name, unavailable }) => (unavailable ? [{ name, reason: unavailable }] : [])),
  };
}

/** The declared names an `each` placement accepts, for checking its flag's enum. */
export function declaredNames(declarations: readonly LoadedDeclaration[], placement: FacetPlacement): readonly string[] {
  return facetCandidates(placement, declarations).map(({ name }) => name);
}
