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
  // apps/wiki
  'apps/wiki/src/modules/auth/dpop-consumer/server/redis/redis-dpop-attempt-repository.ts':
    'DPoP attempt state v2（创建/完成两臂）',
  'apps/wiki/src/modules/auth/embed-session/server/redis/redis-embed-grant-repository.ts':
    'embed grant legacy 标量 + v1',
  'apps/wiki/src/modules/auth/external-embed/server/redis/redis-external-attempt-repository.ts':
    'external embed attempt state v2（创建/完成两臂）',
  'apps/wiki/src/modules/catalog/applause/client/quota.ts':
    'quota session v2-v4 与 broadcast v2-v4',
  'apps/wiki/src/modules/catalog/applause/server/redis/account-day-state.ts':
    'account-day legacy tuple + v2',
  'apps/wiki/src/modules/catalog/applause/server/redis/scripts/state-codecs.ts':
    'global/source limiter legacy tuple + v2',
  'apps/wiki/src/modules/catalog/client-data/domain/contracts.ts':
    'fortune v1 + modal links v2',
  'apps/wiki/src/modules/catalog/modal/client/modal-history.ts':
    '标量 legacy、session v1/v2、scalar storage legacy/v1',
  'apps/wiki/src/modules/catalog/modal/contracts/route-path.ts':
    'route path legacy + v1',
  'apps/wiki/src/modules/catalog/preferences/domain/preference-storage-codecs.ts':
    'favorites/version/portrait（legacy v1-v3）/image',
  'apps/wiki/src/modules/catalog/preferences/migration/preference-migration.ts':
    'migration payload v1（base64url 冻结码）',
  'apps/wiki/src/modules/catalog/preferences/migration/storage-codecs.ts':
    'migration timestamp/dismissed legacy + v1',
  'apps/wiki/src/modules/catalog/sharing/server/share-repository.ts':
    'share legacy + v2',
  // packages/auth + apps/scripts
  'packages/auth/src/contracts/browser-flow.ts':
    'result/channel legacy、pending redirect、embed bootstrap、error response v2',
  'packages/auth/src/contracts/browser-session.ts':
    'session response v2+legacy、broadcast legacy+v2',
  'packages/auth/src/contracts/discord-navigation.ts': 'start request/response v1',
  'packages/auth/src/contracts/dpop-consumer.ts': 'DPoP consumer 7 codec v2',
  'packages/auth/src/contracts/embed-cookie-probe.ts': 'cookie probe request/response v1',
  'packages/auth/src/contracts/external-embed-auth.ts': 'external embed 6 codec v2',
  'packages/auth/src/contracts/workshop-auth-recovery.ts': 'workshop recovery v1 两臂',
  'apps/scripts/tooling/script-release-manifest.ts': 'manifest flat v1 与 envelope v2-v5 全分支',
  'apps/scripts/src/modules/workshop/tavern/domain/durable-state.ts':
    'Tavern ledger v1/v2 与 component selection v1',
  // packages/catalog + catalog-data
  'packages/catalog/src/agent-knowledge/contracts.ts': 'agent knowledge search/read/error v1',
  'packages/catalog/src/applause/domain/registry.ts': 'applause registry flat v1 + v2',
  'packages/catalog/src/applause/protocol/applause-embed-messages.ts':
    'applause host/embed flat v2 + v3',
  'packages/catalog/src/applause/protocol/wire-codecs.ts':
    'applause weekly/ranking/postResponse/error 的 flat legacy 与 v2 lineage',
  'packages/catalog/src/embed/protocol/embed-messages.ts': 'embed message flat v1 + v2',
  'packages/catalog/src/embed/protocol/workshop-tavern.ts':
    'Tavern 快照 raw v1 与 envelope v2/v3/v4、host 消息 v1 failure diagnostic',
  'packages/catalog/src/terms/index/term-index-codec.ts': 'term index flat v1/v2 + envelope v3',
  'packages/catalog-data/src/applause/applause-character-registry.ts':
    'public registry flat v1 + v2',
  'packages/catalog-data/src/terms/term-summary-contract.ts': 'term summary flat v1 + v2',
  'packages/catalog-data/src/workshop/card-manifests/definition/contracts.ts':
    'card manifest v1 envelope',
  // apps/workshop
  'apps/workshop/src/app/workshop/api/configurations/_lib/retirement.ts': 'retirement response v1',
  'apps/workshop/src/modules/administration/domain/cleanup.ts':
    'cleanup 列表/重试/audit 10 codec v1',
  'apps/workshop/src/modules/administration/domain/contracts.ts': 'card manifest 管理响应 v1',
  'apps/workshop/src/modules/cleanup/domain/messages.ts': '资产过期/GC/发布清理消息 v1',
  'apps/workshop/src/modules/content/domain/draft-slices.ts':
    'draft slice v1/v2 envelope 与 basic/ordering slice value',
  'apps/workshop/src/modules/content/domain/draft.ts': 'authoring draft v1→v2 迁移 + v2',
  'apps/workshop/src/modules/content/domain/validation.ts': 'validation report v1 两臂',
  'apps/workshop/src/modules/dymod/domain/key-registry.ts': 'dymod public key registry v1',
  'apps/workshop/src/modules/dymod/server/signing-config.ts': 'signing keyring config v1',
  'apps/workshop/src/modules/identity/domain/administration.ts':
    'publisher administration audit v1',
  'apps/workshop/src/modules/identity/domain/audit.ts': 'security audit v1 两臂',
  'apps/workshop/src/modules/identity/server/config.ts': 'identity keyring/publisher key v1（经公开 reader）',
  'apps/workshop/src/modules/local-preview/worker/protocol.ts':
    'Preview Worker v1/v2 request/response 含 state 投影（发布版无 closure 字节）',
  'apps/workshop/src/modules/moderation/domain/release-contracts.ts':
    'yank/restore 命令、HTTP 响应、audit v1',
  'apps/workshop/src/modules/moderation/domain/release-governance.ts': 'governance 响应 v1',
  'apps/workshop/src/modules/publication/domain/attempt.ts': 'attempt/lease v1',
  'apps/workshop/src/modules/publication/domain/build-plan.ts': 'build plan v1/v2',
  'apps/workshop/src/modules/publication/domain/build.ts':
    'build v1-v3（嵌套 plan/manifest 历史形态保留）',
  'apps/workshop/src/modules/publication/domain/cleanup.ts': 'blob cleanup run/batch/item v1',
  'apps/workshop/src/modules/publication/domain/execution.ts': 'execution 12 codec v1/v2',
  'apps/workshop/src/modules/publication/domain/release.ts': 'package release v1-v3',
  'apps/workshop/src/modules/publication/domain/shared.ts': 'publication failure v1',
  'apps/workshop/src/platform/workflow-dispatch/contract.ts': 'workflow dispatch failure v1',
  'apps/workshop/src/modules/registry/client/lkg-cache.ts': 'LKG pointer v1',
  'apps/workshop/src/modules/registry/domain/artifact-download-capability.ts':
    'download capability v1',
  'apps/workshop/src/modules/registry/domain/contracts.ts':
    'registry HTTP 查询与 detail/entries v1→v2（presets 归零）',
  'apps/workshop/src/modules/registry/domain/cursor.ts': 'list/targets cursor v1（指纹绑定）',
  'apps/workshop/src/modules/registry/domain/download-rankings.ts': 'download rankings 4 codec v1',
  'apps/workshop/src/modules/registry/domain/metadata-queue-message.ts': 'metadata queue v1',
  'apps/workshop/src/modules/registry/domain/release-document-presentation.ts':
    'browser RD presentation 7 codec v1',
  'apps/workshop/src/modules/registry/domain/snapshot-publication.ts':
    'publication source v1/v2→v3（presets 归零）',
  'apps/workshop/src/modules/registry/server/publication/persistence.ts': 'publication failure v1',
  'apps/workshop/src/modules/review/domain/contracts.ts': 'review feedback/decision v1',
  'apps/workshop/src/modules/review/domain/transport.ts': 'review transport v1→v2（presetCount 归零）',
  'apps/workshop/src/modules/validation/domain/contracts.ts':
    'validation snapshot v1→v2 + report v1 两臂',
  'apps/workshop/src/modules/validation/domain/published-authoring-snapshot.ts':
    'authoring snapshot v1→v2',
  'apps/workshop/src/modules/validation/domain/submission-content.ts':
    'submission content v1→v2 + queue summary v1',
  'apps/workshop/src/modules/validation/domain/workflow.ts': 'workflow input/result v1',
  'apps/workshop/tooling/http/public-route-registry-fixture-file.ts':
    '路由注册表夹具 v1（经公开 reader）',
  'apps/scripts/src/modules/character-creator/persistence/contracts.ts':
    'shipped opening ownership v1 与 chat draft v1/v2',
};

/** Local harness owners with no independently shipped bytes. */
const GRANDFATHERED_FILES: Record<string, string> = {
  'apps/workshop/src/modules/assets/server/image-normalizer-resource-harness.ts':
    '本地资源测量 harness：import 即运行、同进程树读写，不消费已发布字节',
  'apps/workshop/tooling/browser-fixtures/navigation/app.tsx':
    '浏览器 e2e harness：sessionStorage 同 build 读写，无跨版本字节',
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
