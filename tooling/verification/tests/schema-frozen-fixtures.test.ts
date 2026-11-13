import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Versioned-codec ownership inventory (schema-evolution.md §7). Registration
 * records the owning lineage; actual historical bytes are decoded by the owner
 * tests. A helper import or a variable name cannot prove compatibility.
 */

const root = process.cwd();
const FACTORY_OWNER = 'packages/schema/src/versioned-envelope.ts';
/** Factories whose codecs carry a persisted-reader lifecycle. */
const VERSIONED_CODEC_FACTORIES = new Set([
  'createSingleVersionEnvelopeCodec',
  'createVersionedEnvelopeCodec',
]);

function declaresVersionedCodec(file: string): boolean {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const factories = new Set<string>();
  const namespaces = new Set<string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)
      || !ts.isStringLiteral(statement.moduleSpecifier)
      || statement.moduleSpecifier.text !== '@daoyuan/schema/versioned-envelope'
      || statement.importClause?.isTypeOnly) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) {
      for (const binding of bindings.elements) {
        if (VERSIONED_CODEC_FACTORIES.has((binding.propertyName ?? binding.name).text)) {
          factories.add(binding.name.text);
        }
      }
    }
  }
  let found = false;
  function visit(node: ts.Node): void {
    if (found) return;
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      found = ts.isIdentifier(expression)
        ? factories.has(expression.text)
        : ts.isPropertyAccessExpression(expression)
          && ts.isIdentifier(expression.expression)
          && namespaces.has(expression.expression.text)
          && VERSIONED_CODEC_FACTORIES.has(expression.name.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return found;
}

function walkProductionFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return walkProductionFiles(path);
    if (!/\.(ts|tsx)$/.test(entry.name)) return [];
    if (/\.test\.(ts|tsx)$/.test(entry.name)) return [];
    return [path];
  });
}

function scannedCodecFiles(): string[] {
  return ['apps', 'packages'].flatMap((workspace) => readdirSync(
    join(root, workspace),
    { withFileTypes: true },
  )
    .filter((entry) => entry.isDirectory())
    .flatMap(({ name }) => ['src', 'tooling', 'app'].map((leaf) => join(root, workspace, name, leaf)))
    .flatMap(walkProductionFiles))
    .map((path) => path.slice(root.length + 1))
    .filter((path) => path !== FACTORY_OWNER)
    .filter((path) => declaresVersionedCodec(join(root, path)))
    .sort();
}

/** Registered production codec owners and their supported lineages. */
const FIXTURE_FILES: Record<string, string> = {
  // Wiki capability packages
  'packages/auth/src/wiki/dpop-consumer/redis/attempt-repository.ts':
    'DPoP attempt state v2 (created/completed variants)',
  'packages/auth/src/wiki/embed-session/redis/grant-repository.ts':
    'embed grant legacy scalar + v1',
  'packages/auth/src/wiki/external-embed/redis/attempt-repository.ts':
    'external embed attempt state v2 (created/completed variants)',
  'apps/wiki/src/features/fortune/contracts.ts':
    'fortune descriptions v1',
  'apps/wiki/src/features/modal/navigation/modal-history.ts':
    'legacy scalar, session v1/v2 and scalar storage legacy/v1',
  'apps/wiki/src/features/modal/navigation/route-path.ts':
    'route path legacy + v1',
  'apps/wiki/src/features/preferences/preference-storage-codecs.ts':
    'favorites (legacy/v1 names to v2 IDs)/version/portrait (legacy v1-v3)/image',
  'apps/wiki/src/features/preferences/migration/preference-migration.ts':
    'migration payload v1/v2 names to v3 IDs (frozen base64url bytes)',
  'apps/wiki/src/features/preferences/migration/storage-codecs.ts':
    'migration timestamp/dismissed legacy + v1',
  // packages/applause
  'packages/applause/src/protocol/applause-embed-messages.ts':
    'applause host/embed flat v2 + v3',
  'packages/applause/src/protocol/wire-codecs.ts':
    'applause weekly/ranking/postResponse/error flat legacy and v2 lineage',
  'packages/applause/src/client/quota.ts':
    'quota session v2-v4 and broadcast v2-v4',
  'packages/applause/src/server/redis/testing/account-day-state.ts':
    'account-day legacy tuple + v2',
  // packages/sharing
  'packages/sharing/src/server/share-repository.ts':
    'share legacy + v2',
  // packages/publishing
  'packages/publishing/src/agent-knowledge/contracts.ts': 'agent knowledge search/read/error v1',
  // packages/auth + apps/scripts
  'packages/auth/src/contracts/browser-flow.ts':
    'result/channel legacy, pending redirect, embed bootstrap and error response v2',
  'packages/auth/src/contracts/browser-session.ts':
    'session response v2+legacy, broadcast legacy+v2',
  'packages/auth/src/contracts/discord-navigation.ts': 'start request/response v1',
  'packages/auth/src/contracts/dpop-consumer.ts': 'DPoP consumer 7 codec v2',
  'packages/auth/src/contracts/embed-cookie-probe.ts': 'cookie probe request/response v1',
  'packages/auth/src/contracts/external-embed-auth.ts': 'external embed 6 codec v2',
  'packages/auth/src/contracts/workshop-auth-recovery.ts': 'workshop recovery v1 variants',
  'apps/scripts/tooling/release/script-release-manifest.ts': 'manifest flat v1 and envelope v2-v6 all variants',
  'packages/tavern-runtime/src/domain/durable-state.ts':
    'Tavern ledger v1-v3 and component selection v1',
  // packages/content, domain, data and card-data
  'packages/content/src/character/registry/registry.ts': 'applause registry flat v1 + v2',
  'packages/modal/src/embed/protocol/embed-messages.ts': 'embed message flat v1 + v2',
  'packages/domain/src/dymod/key-registry.ts': 'dymod public key registry v1',
  'packages/domain/src/registry/artifact-download-capability.ts':
    'download capability v1',
  'packages/domain/src/tavern/contracts.ts':
    'Tavern raw snapshot v1 and envelope v2-v6, host messages v1-v9, frame v1/v2',
  'packages/content/src/terms/index/term-index-codec.ts': 'term index flat v1/v2 + envelope v3',
  'packages/data/src/applause/applause-character-registry.ts':
    'public registry flat v1 + v2',
  'packages/data/src/term-summaries/contracts.ts': 'term summary flat v1 + v2',
  'packages/domain/src/card-manifest/contracts.ts':
    'card manifest v1 envelope',
  // apps/workshop
  'apps/workshop/src/app/workshop/api/configurations/_lib/retirement.ts': 'retirement response v1',
  'packages/workshop-governance/src/administration/domain/cleanup.ts':
    'cleanup current views plus v1 command and audit codecs',
  'packages/workshop-governance/src/administration/domain/contracts.ts': 'card manifest administration response v1',
  'packages/database/src/workshop/cleanup-outbox/messages.ts': 'asset expiry/GC/publication cleanup messages v1',
  'packages/editor/src/authoring/domain/editor-read-model.ts':
    'entry list HTTP current-only v2 and entry read current-only v3; resource source v1',
  'packages/domain/src/mod-content/draft-slices.ts':
    'draft slice v1/v2/v3 envelope and version-bound entry/ordering slice values',
  'packages/domain/src/mod-content/draft.ts': 'authoring draft v1/v2 to v3 migration + v3',
  'packages/domain/src/resolution/contracts.ts': 'trusted catalog v1 read as v2 (script release entries)',
  'packages/review/src/domain/feedback.ts': 'validation report v1 variants',
  'apps/workshop/src/platform/dymod-keys/signing-config.ts': 'signing keyring config v1',
  'packages/workshop-governance/src/identity/domain/administration.ts':
    'publisher administration audit v1',
  'packages/workshop-governance/src/identity/domain/audit.ts': 'security audit v1 variants',
  'packages/workshop-governance/src/identity/server/config.ts': 'identity keyring/publisher key v1 (through public readers)',
  'packages/workshop-governance/src/moderation/domain/release-contracts.ts':
    'yank/restore commands, HTTP responses and audit v1',
  'packages/workshop-governance/src/moderation/domain/release-governance.ts': 'governance response v1',
  'packages/publication/src/domain/attempt.ts': 'attempt/lease v1',
  'packages/publication/src/domain/build-plan.ts': 'build plan v1-v3',
  'packages/publication/src/domain/build.ts':
    'build v1-v4 (retains historical nested plan/manifest shapes)',
  'packages/publication/src/domain/execution.ts': 'publication execution and Registry Queue handoff',
  'packages/publication/src/domain/release.ts': 'package release v1-v4',
  'packages/publication/src/domain/shared.ts': 'publication failure v1',
  'packages/content/src/wiki-dataset/index.ts':
    'Wiki Dataset pointer, catalog, manifest and entry document v1; catalog pointer advance and result v1',
  'apps/wiki/src/platform/providers/cloudflare/catalog-pointer/index.ts':
    'Wiki catalog pointer Durable Object state v1',
  'packages/wiki-authoring/src/agent/generation.ts': 'Wiki generation Workflow input v1',
  'packages/wiki-authoring/src/agent/sdk.ts': 'Wiki SDK publication manifest v1',
  'packages/wiki-authoring/src/publication/workflow-input.ts': 'Wiki publication Workflow input v1',
  'apps/workshop/src/app/workshop/_lib/wiki-package-publication.ts':
    'Wiki package publication answer v1',
  'packages/registry/src/client/lkg-cache.ts': 'LKG pointer v1',
  'packages/registry/src/domain/contracts.ts':
    'Registry query codecs v1; detail and entries HTTP projections current-only v3',
  'packages/registry/src/domain/cursor.ts': 'list/targets cursor v1 (bound fingerprint)',
  'packages/registry/src/domain/download-rankings.ts': 'download rankings 4 codec v1',
  'packages/registry/src/domain/favorite-packages.ts': 'Workshop package favorites browser v1',
  'packages/registry/src/domain/metadata-queue-message.ts': 'metadata queue v1',
  'packages/registry/src/domain/consumer-cache-invalidation.ts': 'optional internal cache refresh target v1; legacy unscoped GET',
  'packages/registry/src/domain/snapshot-publication.ts':
    'publication source v1-v3→v4 (zero preset and script counts)',
  'packages/registry/src/server/publication/persistence.ts': 'publication failure v1',
  'packages/review/src/domain/contracts.ts': 'review feedback/decision v1',
  'packages/script-review/src/domain/analysis-view.ts': 'script review analysis view v1',
  'packages/script-review/src/domain/attempt.ts': 'script review failure and workflow input v1',
  'packages/script-review/src/domain/references.ts': 'script review SDK publication manifest v1',
  'packages/script-review/src/domain/report.ts': 'script review report v1',
  'packages/review/src/domain/transport.ts':
    'review detail/section/raw-entry/diff current-only; decision v1 to v2 English labels',
  'packages/validation/src/domain/contracts.ts':
    'validation report v1 variants',
  'packages/domain/src/submission/validation-snapshot.ts':
    'validation snapshot v1/v2→v3',
  'packages/domain/src/submission/published-authoring-snapshot.ts':
    'authoring snapshot v1/v2→v3',
  'packages/domain/src/submission/content.ts':
    'submission content v1/v2→v3 + queue summary v1',
  'packages/validation/src/domain/workflow.ts': 'workflow input/result v1',
  'apps/workshop/tooling/testing/http/public-route-registry-fixture-file.ts':
    'route registry fixture v1 (through public readers)',
  'packages/character-creator/src/persistence/contracts.ts':
    'shipped opening ownership v1 and chat draft v1/v2',
};

/** Local harness owners with no independently shipped bytes. */
const GRANDFATHERED_FILES: Record<string, string> = {
  'packages/assets/src/server/image-normalizer-resource-harness.ts':
    'Local resource measurement harness: executes on import, same-process tree, no shipped bytes',
};

describe('versioned codec ownership inventory', () => {
  const scanned = new Set(scannedCodecFiles());
  const registered = new Set([...Object.keys(FIXTURE_FILES), ...Object.keys(GRANDFATHERED_FILES)]);

  it('registers every production file declaring a versioned codec', () => {
    const unregistered = [...scanned]
      .filter((path) => !registered.has(path));
    expect(unregistered).toEqual([]);
  });

  it('does not register files that no longer declare a versioned codec', () => {
    const stale = [...registered]
      .filter((path) => !scanned.has(path));
    expect(stale).toEqual([]);
  });
});
