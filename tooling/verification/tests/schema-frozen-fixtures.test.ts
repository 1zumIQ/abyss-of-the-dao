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
        if ((binding.propertyName ?? binding.name).text === 'createVersionedEnvelopeCodec') {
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
          && expression.name.text === 'createVersionedEnvelopeCodec';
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
  'packages/i18n/src/browser.ts': 'locale preference envelope v1',
  // apps/wiki
  'apps/wiki/src/modules/auth/dpop-consumer/server/redis/redis-dpop-attempt-repository.ts':
    'DPoP attempt state v2 (created/completed variants)',
  'apps/wiki/src/modules/auth/embed-session/server/redis/redis-embed-grant-repository.ts':
    'embed grant legacy scalar + v1',
  'apps/wiki/src/modules/auth/external-embed/server/redis/redis-external-attempt-repository.ts':
    'external embed attempt state v2 (created/completed variants)',
  'apps/wiki/src/modules/catalog/applause/client/quota.ts':
    'quota session v2-v4 and broadcast v2-v4',
  'apps/wiki/src/modules/catalog/applause/server/redis/account-day-state.ts':
    'account-day legacy tuple + v2',
  'apps/wiki/src/modules/catalog/applause/server/redis/scripts/state-codecs.ts':
    'global/source limiter legacy tuple + v2',
  'apps/wiki/src/modules/catalog/client-data/domain/contracts.ts':
    'fortune v1 + modal links v2',
  'apps/wiki/src/modules/catalog/modal/client/modal-history.ts':
    'legacy scalar, session v1/v2 and scalar storage legacy/v1',
  'apps/wiki/src/modules/catalog/modal/contracts/route-path.ts':
    'route path legacy + v1',
  'apps/wiki/src/modules/catalog/preferences/domain/preference-storage-codecs.ts':
    'favorites/version/portrait (legacy v1-v3)/image',
  'apps/wiki/src/modules/catalog/preferences/migration/preference-migration.ts':
    'migration payload v1 (frozen base64url bytes)',
  'apps/wiki/src/modules/catalog/preferences/migration/storage-codecs.ts':
    'migration timestamp/dismissed legacy + v1',
  'apps/wiki/src/modules/catalog/sharing/server/share-repository.ts':
    'share legacy + v2',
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
  'apps/scripts/tooling/script-release-manifest.ts': 'manifest flat v1 and envelope v2-v5 all variants',
  'apps/scripts/src/modules/workshop/tavern/domain/durable-state.ts':
    'Tavern ledger v1/v2 and component selection v1',
  // packages/catalog + catalog-data
  'packages/catalog/src/agent-knowledge/contracts.ts': 'agent knowledge search/read/error v1',
  'packages/catalog/src/applause/domain/registry.ts': 'applause registry flat v1 + v2',
  'packages/catalog/src/applause/protocol/applause-embed-messages.ts':
    'applause host/embed flat v2 + v3',
  'packages/catalog/src/applause/protocol/wire-codecs.ts':
    'applause weekly/ranking/postResponse/error flat legacy and v2 lineage',
  'packages/catalog/src/embed/protocol/embed-messages.ts': 'embed message flat v1 + v2',
  'packages/catalog/src/embed/protocol/workshop-tavern.ts':
    'Tavern raw snapshot v1 and envelope v2/v3/v4, host message v1 failure diagnostic',
  'packages/catalog/src/terms/index/term-index-codec.ts': 'term index flat v1/v2 + envelope v3',
  'packages/catalog-data/src/applause/applause-character-registry.ts':
    'public registry flat v1 + v2',
  'packages/catalog-data/src/terms/term-summary-contract.ts': 'term summary flat v1 + v2',
  'packages/catalog-data/src/workshop/card-manifests/definition/contracts.ts':
    'card manifest v1 envelope',
  // apps/workshop
  'apps/workshop/src/app/workshop/api/configurations/_lib/retirement.ts': 'retirement response v1',
  'apps/workshop/src/modules/administration/domain/cleanup.ts':
    'cleanup list/retry/audit 10 codec v1',
  'apps/workshop/src/modules/administration/domain/contracts.ts': 'card manifest administration response v1',
  'apps/workshop/src/modules/cleanup/domain/messages.ts': 'asset expiry/GC/publication cleanup messages v1',
  'apps/workshop/src/modules/content/domain/draft-slices.ts':
    'draft slice v1/v2 envelope and basic/ordering slice value',
  'apps/workshop/src/modules/content/domain/draft.ts': 'authoring draft v1 to v2 migration + v2',
  'apps/workshop/src/modules/content/domain/validation.ts': 'validation report v1 variants',
  'apps/workshop/src/modules/dymod/domain/key-registry.ts': 'dymod public key registry v1',
  'apps/workshop/src/modules/dymod/server/signing-config.ts': 'signing keyring config v1',
  'apps/workshop/src/modules/identity/domain/administration.ts':
    'publisher administration audit v1',
  'apps/workshop/src/modules/identity/domain/audit.ts': 'security audit v1 variants',
  'apps/workshop/src/modules/identity/server/config.ts': 'identity keyring/publisher key v1 (through public readers)',
  'apps/workshop/src/modules/local-preview/worker/protocol.ts':
    'Preview Worker v1/v2 request/response with state projection (shipped bytes omit closure)',
  'apps/workshop/src/modules/moderation/domain/release-contracts.ts':
    'yank/restore commands, HTTP responses and audit v1',
  'apps/workshop/src/modules/moderation/domain/release-governance.ts': 'governance response v1',
  'apps/workshop/src/modules/publication/domain/attempt.ts': 'attempt/lease v1',
  'apps/workshop/src/modules/publication/domain/build-plan.ts': 'build plan v1/v2',
  'apps/workshop/src/modules/publication/domain/build.ts':
    'build v1-v3 (retains historical nested plan/manifest shapes)',
  'apps/workshop/src/modules/publication/domain/cleanup.ts': 'blob cleanup run/batch/item v1',
  'apps/workshop/src/modules/publication/domain/execution.ts': 'execution 12 codec v1/v2',
  'apps/workshop/src/modules/publication/domain/release.ts': 'package release v1-v3',
  'apps/workshop/src/modules/publication/domain/shared.ts': 'publication failure v1',
  'apps/workshop/src/platform/workflow-dispatch/contract.ts': 'workflow dispatch failure v1',
  'apps/workshop/src/modules/registry/client/lkg-cache.ts': 'LKG pointer v1',
  'apps/workshop/src/modules/registry/domain/artifact-download-capability.ts':
    'download capability v1',
  'apps/workshop/src/modules/registry/domain/contracts.ts':
    'registry HTTP query and detail/entries v1 to v2 (zero preset count)',
  'apps/workshop/src/modules/registry/domain/cursor.ts': 'list/targets cursor v1 (bound fingerprint)',
  'apps/workshop/src/modules/registry/domain/download-rankings.ts': 'download rankings 4 codec v1',
  'apps/workshop/src/modules/registry/domain/metadata-queue-message.ts': 'metadata queue v1',
  'apps/workshop/src/modules/registry/domain/release-document-presentation.ts':
    'browser RD presentation 7 codec v1',
  'apps/workshop/src/modules/registry/domain/snapshot-publication.ts':
    'publication source v1/v2→v3 (zero preset count)',
  'apps/workshop/src/modules/registry/server/publication/persistence.ts': 'publication failure v1',
  'apps/workshop/src/modules/review/domain/contracts.ts': 'review feedback/decision v1',
  'apps/workshop/src/modules/review/domain/transport.ts': 'review decision v1 to v2 English labels; detail v1/v2 to v3',
  'apps/workshop/src/modules/validation/domain/contracts.ts':
    'validation snapshot v1→v2 + report v1 variants',
  'apps/workshop/src/modules/validation/domain/published-authoring-snapshot.ts':
    'authoring snapshot v1→v2',
  'apps/workshop/src/modules/validation/domain/submission-content.ts':
    'submission content v1→v2 + queue summary v1',
  'apps/workshop/src/modules/validation/domain/workflow.ts': 'workflow input/result v1',
  'apps/workshop/tooling/http/public-route-registry-fixture-file.ts':
    'route registry fixture v1 (through public readers)',
  'apps/scripts/src/modules/character-creator/persistence/contracts.ts':
    'shipped opening ownership v1 and chat draft v1/v2',
};

/** Local harness owners with no independently shipped bytes. */
const GRANDFATHERED_FILES: Record<string, string> = {
  'apps/workshop/src/modules/assets/server/image-normalizer-resource-harness.ts':
    'Local resource measurement harness: executes on import, same-process tree, no shipped bytes',
  'apps/workshop/tooling/browser-fixtures/navigation/app.tsx':
    'Browser e2e harness: same-build sessionStorage, no cross-version bytes',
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
