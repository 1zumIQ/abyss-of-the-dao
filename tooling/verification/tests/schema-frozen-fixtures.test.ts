import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Schema compatibility gate (schema-evolution.md §7, versioned-schema-envelopes
 * ADR decision 8). Every production file that declares a multi-version codec
 * must be registered here. `fixture` entries must keep a frozen-byte test in
 * the same directory; `grandfathered` entries carry a one-line reason and are
 * migrated to `fixture` as their lineages receive frozen-byte fixtures.
 */

const root = process.cwd();
const FACTORY_CALL = /createVersionedEnvelopeCodec[<(]/;
const FROZEN_BYTES_HELPER = '@daoyuan/schema/versioned-envelope-testing';
const FACTORY_OWNER = 'packages/schema/src/versioned-envelope.ts';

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
    .filter((path) => FACTORY_CALL.test(readFileSync(join(root, path), 'utf8')))
    .sort();
}

function hasFrozenByteMarker(moduleDir: string): boolean {
  return readdirSync(moduleDir, { withFileTypes: true })
    .filter((entry) => /\.test\.(ts|tsx)$/.test(entry.name))
    .some(({ name }) => {
      const test = readFileSync(join(moduleDir, name), 'utf8');
      return test.includes(FROZEN_BYTES_HELPER) || /const frozen[A-Z]/.test(test);
    });
}

/** Codecs whose multi-version lineages have frozen-byte fixtures. */
const FIXTURE_FILES: Record<string, string> = {
  'apps/workshop/src/modules/local-preview/worker/protocol.ts':
    'Preview Worker v1/v2 request/response 含 state 投影（发布版无 closure 字节）',
  'apps/scripts/src/modules/workshop/tavern/domain/durable-state.ts':
    'Tavern ledger v1/v2 与 component selection v1',
  'apps/workshop/src/modules/content/domain/draft-slices.ts':
    'draft slice v1/v2 envelope 与 basic/ordering slice value',
  'packages/catalog/src/embed/protocol/workshop-tavern.ts':
    'Tavern 快照 raw v1 与 envelope v2/v3/v4、host 消息 v1 failure diagnostic',
  'packages/catalog/src/applause/protocol/wire-codecs.ts':
    'applause weekly/ranking/postResponse/error 的 flat legacy 与 v2 lineage',
  'packages/auth/src/contracts/browser-flow.ts':
    'auth popup result 与 result channel 的无版本 legacy 路径',
  'apps/scripts/src/modules/character-creator/persistence/contracts.ts':
    'shipped opening ownership v1',
};

/** Registered codecs without frozen-byte fixtures yet; migrate to FIXTURE_FILES incrementally. */
const GRANDFATHERED_FILES: Record<string, string> = {
  'apps/wiki/src/modules/auth/dpop-consumer/server/redis/redis-dpop-attempt-repository.ts':
    '已登记 §3「Auth DPoP consumer attempt」；5 分钟 attempt 重建，冻结夹具待补',
  'apps/wiki/src/modules/auth/embed-session/server/redis/redis-embed-grant-repository.ts':
    '已登记 §3 Auth embed/external-embed 行；短时 grant 重建，冻结夹具待补',
  'apps/wiki/src/modules/auth/external-embed/server/redis/redis-external-attempt-repository.ts':
    '已登记 §3「Auth external embed bridge/attempt 与 Redis attempt」；冻结夹具待补',
  'apps/wiki/src/modules/catalog/applause/client/quota.ts':
    '已登记 §3「Applause HTTP、Runtime Cache」；冻结夹具待补',
  'apps/wiki/src/modules/catalog/applause/server/redis/account-day-state.ts':
    '已登记 §3「Redis account/source/global limiter」；冻结夹具待补',
  'apps/wiki/src/modules/catalog/applause/server/redis/scripts/state-codecs.ts':
    '已登记 §3「Redis account/source/global limiter」；冻结夹具待补',
  'apps/wiki/src/modules/catalog/client-data/domain/contracts.ts':
    '已登记 §3「Wiki Fortune 描述 HTTP」；冻结夹具待补',
  'apps/wiki/src/modules/catalog/modal/client/modal-history.ts':
    '已登记 §3「浏览器 quota / preferences / modal history 与 marker」；冻结夹具待补',
  'apps/wiki/src/modules/catalog/modal/contracts/route-path.ts':
    '已登记 §3「浏览器 quota / preferences / modal history 与 marker」；冻结夹具待补',
  'apps/wiki/src/modules/catalog/preferences/domain/preference-storage-codecs.ts':
    '已登记 §3「浏览器 quota / preferences / modal history 与 marker」；冻结夹具待补',
  'apps/wiki/src/modules/catalog/preferences/migration/preference-migration.ts':
    '已登记 §3「Share payload / migration code」；冻结夹具待补',
  'apps/wiki/src/modules/catalog/preferences/migration/storage-codecs.ts':
    '已登记 §3「Share payload / migration code」；冻结夹具待补',
  'apps/wiki/src/modules/catalog/sharing/server/share-repository.ts':
    '已登记 §3「Share payload / migration code」；冻结夹具待补',
  'apps/workshop/src/app/workshop/api/configurations/_lib/retirement.ts':
    '未登记 lineage；冻结夹具待补',
  'apps/workshop/src/modules/administration/domain/cleanup.ts':
    '未登记 lineage；冻结夹具待补',
  'apps/workshop/src/modules/administration/domain/contracts.ts':
    '已登记 §3「Workshop CardManifest 管理响应」；冻结夹具待补',
  'apps/workshop/src/modules/assets/server/image-normalizer-resource-harness.ts':
    '本地资源测量 harness，不消费已发布字节',
  'apps/workshop/src/modules/cleanup/domain/messages.ts':
    '已登记 §3「Workshop assets / 其余 publication persistence」cleanup 行；冻结夹具待补',
  'apps/workshop/src/modules/content/domain/draft.ts':
    '已登记 §3「Workshop Authoring Draft persistence」；冻结夹具待补',
  'apps/workshop/src/modules/content/domain/validation.ts':
    '未登记 lineage；冻结夹具待补',
  'apps/workshop/src/modules/dymod/domain/key-registry.ts':
    '未登记 lineage；冻结夹具待补',
  'apps/workshop/src/modules/dymod/server/signing-config.ts':
    '未登记 lineage；冻结夹具待补',
  'apps/workshop/src/modules/identity/domain/administration.ts':
    '未登记 lineage；冻结夹具待补',
  'apps/workshop/src/modules/identity/domain/audit.ts':
    '未登记 lineage；冻结夹具待补',
  'apps/workshop/src/modules/identity/server/config.ts':
    '未登记 lineage；冻结夹具待补',
  'apps/workshop/src/modules/moderation/domain/release-contracts.ts':
    '已登记 §3「Workshop authoring / moderation transports」；冻结夹具待补',
  'apps/workshop/src/modules/moderation/domain/release-governance.ts':
    '已登记 §3「Workshop authoring / moderation transports」；冻结夹具待补',
  'apps/workshop/src/modules/publication/domain/attempt.ts':
    '已登记 §3「Workshop 其余 review / validation / publication contracts」；冻结夹具待补',
  'apps/workshop/src/modules/publication/domain/build-plan.ts':
    '已登记 §3「Workshop PublicationBuildPlan / content compiler profile」；冻结夹具待补',
  'apps/workshop/src/modules/publication/domain/build.ts':
    '已登记 §3「Workshop PublicationBuild」；冻结夹具待补',
  'apps/workshop/src/modules/publication/domain/cleanup.ts':
    '已登记 §3「Workshop assets / 其余 publication persistence」cleanup 行；冻结夹具待补',
  'apps/workshop/src/modules/publication/domain/execution.ts':
    '已登记 §3「Workshop assets / 其余 publication persistence」；冻结夹具待补',
  'apps/workshop/src/modules/publication/domain/release.ts':
    '已登记 §3「Workshop PackageRelease」；冻结夹具待补',
  'apps/workshop/src/modules/publication/domain/shared.ts':
    '已登记 §3「Workshop 其余 review / validation / publication contracts」；冻结夹具待补',
  'apps/workshop/src/modules/registry/client/lkg-cache.ts':
    '未登记 lineage；冻结夹具待补',
  'apps/workshop/src/modules/registry/domain/artifact-download-capability.ts':
    '已登记 §3「Workshop private artifact 下载能力响应」；冻结夹具待补',
  'apps/workshop/src/modules/registry/domain/contracts.ts':
    '已登记 §3「Workshop Registry exact release / package detail / release entries HTTP」；冻结夹具待补',
  'apps/workshop/src/modules/registry/domain/cursor.ts':
    '已登记 §3「Workshop 其余 Registry HTTP / consumer page projections」；冻结夹具待补',
  'apps/workshop/src/modules/registry/domain/download-rankings.ts':
    '未登记 lineage；冻结夹具待补',
  'apps/workshop/src/modules/registry/domain/metadata-queue-message.ts':
    '已登记 §3「Workshop Registry metadata Queue wake-up」；冻结夹具待补',
  'apps/workshop/src/modules/registry/domain/release-document-presentation.ts':
    '已登记 §3「Workshop 浏览器内 ReleaseDocument 展示投影」；冻结夹具待补',
  'apps/workshop/src/modules/registry/domain/snapshot-publication.ts':
    '已登记 §3「Workshop RegistrySnapshotPublicationSource」；冻结夹具待补',
  'apps/workshop/src/modules/registry/server/publication/persistence.ts':
    '已登记 §3「Workshop RegistrySnapshotPublicationSource」；冻结夹具待补',
  'apps/workshop/src/modules/review/domain/contracts.ts':
    '已登记 §3「Workshop Review detail / section HTTP」；冻结夹具待补',
  'apps/workshop/src/modules/review/domain/transport.ts':
    '已登记 §3「Workshop Review detail / section HTTP」；冻结夹具待补',
  'apps/workshop/src/modules/validation/domain/contracts.ts':
    '已登记 §3「Workshop ValidationSnapshot」；冻结夹具待补',
  'apps/workshop/src/modules/validation/domain/published-authoring-snapshot.ts':
    '已登记 §3「Workshop PackageReleaseAuthoringSnapshot」；冻结夹具待补',
  'apps/workshop/src/modules/validation/domain/submission-content.ts':
    '已登记 §3「Workshop SubmissionContent」；冻结夹具待补',
  'apps/workshop/src/modules/validation/domain/workflow.ts':
    '已登记 §3「Workshop 其余 review / validation / publication contracts」；冻结夹具待补',
  'apps/workshop/src/platform/workflow-dispatch/contract.ts':
    '已登记 §3「Workshop assets / 其余 publication persistence」Workflow failure 行；冻结夹具待补',
  'apps/workshop/tooling/browser-fixtures/navigation/app.tsx':
    '浏览器 e2e 夹具工具，不消费已发布字节',
  'apps/workshop/tooling/http/public-route-registry-fixture-file.ts':
    '路由注册表夹具文件工具，不消费已发布字节',
  'packages/auth/src/contracts/browser-session.ts':
    '已登记 §3「Auth browser session response、session-changed 消息」；手写兼容拷贝与既有字面量覆盖，冻结夹具待补',
  'packages/auth/src/contracts/discord-navigation.ts':
    '未登记 lineage；冻结夹具待补',
  'packages/auth/src/contracts/dpop-consumer.ts':
    '已登记 §3「Auth DPoP consumer attempt/result」；冻结夹具待补',
  'packages/auth/src/contracts/embed-cookie-probe.ts':
    '已登记 §3「Auth embed Cookie 往返 probe」；冻结夹具待补',
  'packages/auth/src/contracts/external-embed-auth.ts':
    '已登记 §3「Auth external embed bridge/attempt/result」；冻结夹具待补',
  'packages/auth/src/contracts/workshop-auth-recovery.ts':
    'additive capability（无 shipped 历史字节）；冻结夹具待补',
  'packages/catalog-data/src/applause/applause-character-registry.ts':
    '已登记 §3「Script release manifest / public applause registry」；冻结夹具待补',
  'packages/catalog-data/src/workshop/card-manifests/definition/contracts.ts':
    '已登记 §3「Workshop CardManifest」；冻结夹具待补',
  'packages/catalog/src/agent-knowledge/contracts.ts':
    '已登记 §3「Wiki Agent 知识查询」；冻结夹具待补',
  'packages/catalog/src/applause/domain/registry.ts':
    '已登记 §3「Script release manifest / public applause registry」；冻结夹具待补',
  'packages/catalog/src/applause/protocol/applause-embed-messages.ts':
    '已登记 §3「Applause iframe / modal iframe postMessage」；冻结夹具待补',
  'packages/catalog/src/embed/protocol/embed-messages.ts':
    '已登记 §3「Applause iframe / modal iframe postMessage」；冻结夹具待补',
  'packages/catalog/src/terms/index/term-index-codec.ts':
    '已登记 §3「Term index / term summaries」；冻结夹具待补',
  'packages/catalog-data/src/terms/term-summary-contract.ts':
    '已登记 §3「Term index / term summaries」；冻结夹具待补',
  'apps/scripts/tooling/script-release-manifest.ts':
    '已登记 §3「Script release manifest / public applause registry」；冻结夹具待补',
};

describe('schema frozen-byte fixture gate', () => {
  it('registers every production file declaring a multi-version codec', () => {
    const registered = new Set([...Object.keys(FIXTURE_FILES), ...Object.keys(GRANDFATHERED_FILES)]);
    const unregistered = scannedCodecFiles()
      .filter((path) => !registered.has(path));
    expect(unregistered).toEqual([]);
  });

  it('does not register files that no longer declare a multi-version codec', () => {
    const scanned = new Set(scannedCodecFiles());
    const stale = [...Object.keys(FIXTURE_FILES), ...Object.keys(GRANDFATHERED_FILES)]
      .filter((path) => !scanned.has(path));
    expect(stale).toEqual([]);
  });

  it('keeps a frozen-byte test beside every fixture-covered codec', () => {
    const missing = Object.keys(FIXTURE_FILES)
      .filter((path) => !hasFrozenByteMarker(join(root, path, '..')));
    expect(missing).toEqual([]);
  });
});
