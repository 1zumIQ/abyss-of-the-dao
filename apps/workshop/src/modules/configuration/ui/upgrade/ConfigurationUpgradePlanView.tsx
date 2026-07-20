import { Badge } from '@daoyuan/ui/badge';

import type {
  ConfigurationUpgradePlanResultV1,
} from '@/modules/configuration/domain';

export interface ConfigurationUpgradePlanViewProps {
  planResult: ConfigurationUpgradePlanResultV1;
}

type UpgradeChange = ConfigurationUpgradePlanResultV1['plan']['data']['changes'][number];
type EntryMigration = UpgradeChange['entryMigrations'][number];
type GraphDiff = ConfigurationUpgradePlanResultV1['plan']['data']['graphDiff'];
type GraphNode = GraphDiff['loadOrder']['before'][number];
type GraphRelation = GraphDiff['dependencies']['added'][number];

const changePresentation = {
  version_changed: { label: '版本升级', variant: 'outline' },
  added: { label: '新增依赖', variant: 'secondary' },
  removed: { label: '移除依赖', variant: 'destructive' },
} as const;

const migrationPresentation = {
  preserved: { label: '保留', variant: 'outline' },
  added: { label: '新增', variant: 'secondary' },
  removed: { label: '移除', variant: 'destructive' },
} as const;

const entryKindLabel = {
  worldbook: '世界书',
  character: '角色',
  regex: '正则',
} as const;

function graphNodeKey(node: GraphNode): string {
  return `${node.kind}:${node.id}`;
}

function graphRelationKey(relation: GraphRelation): string {
  return [
    graphNodeKey(relation.declaredBy),
    graphNodeKey(relation.target),
    relation.range,
  ].join(':');
}

function enabledLabel(enabled: boolean) {
  return enabled ? '开启' : '关闭';
}

function GraphNodeList({
  emptyLabel,
  nodes,
}: Readonly<{
  emptyLabel: string;
  nodes: readonly GraphNode[];
}>) {
  if (nodes.length === 0) {
    return <p className="c-config-plan-empty">{emptyLabel}</p>;
  }

  return (
    <ol className="c-config-plan-list">
      {nodes.map((node, index) => (
        <li className="c-config-plan-node" key={graphNodeKey(node)}>
          <span className="c-config-plan-node__index" aria-hidden="true">{index + 1}</span>
          <Badge variant="outline">
            {node.kind === 'package' ? 'package' : '组件'}
          </Badge>
          <code className="c-mono">{node.id}</code>
        </li>
      ))}
    </ol>
  );
}

function GraphRelationList({
  connector,
  emptyLabel,
  relations,
  status,
}: Readonly<{
  connector: string;
  emptyLabel: string;
  relations: readonly GraphRelation[];
  status: 'added' | 'removed';
}>) {
  if (relations.length === 0) {
    return <p className="c-config-plan-empty">{emptyLabel}</p>;
  }

  return (
    <ul className="c-config-plan-list">
      {relations.map((relation) => (
        <li
          className="c-config-plan-relation"
          key={graphRelationKey(relation)}
        >
          <Badge variant={status === 'added' ? 'secondary' : 'destructive'}>
            {status === 'added' ? '新增' : '移除'}
          </Badge>
          <span>
            <code className="c-mono">{relation.declaredBy.id}</code>
            <span>{` ${connector} `}</span>
            <code className="c-mono">{relation.target.id}</code>
          </span>
          <code className="c-config-plan-relation__range c-mono">
            {relation.range}
          </code>
        </li>
      ))}
    </ul>
  );
}

function RelationDiff({
  connector,
  label,
  relationDiff,
}: Readonly<{
  connector: string;
  label: string;
  relationDiff: GraphDiff['dependencies'];
}>) {
  return (
    <section className="c-config-plan-section" aria-label={`${label}变化`}>
      <header className="c-config-plan-section__head">
        <h4 className="c-config-plan-section__title">{label}</h4>
        <div className="c-config-plan-counts">
          <Badge variant="secondary">新增 {relationDiff.added.length}</Badge>
          <Badge variant="destructive">移除 {relationDiff.removed.length}</Badge>
        </div>
      </header>
      <div className="c-config-plan-columns">
        <section className="c-config-plan-column" aria-label={`新增${label}`}>
          <h5 className="c-config-plan-column__title">新增</h5>
          <GraphRelationList
            connector={connector}
            emptyLabel={`没有新增${label}。`}
            relations={relationDiff.added}
            status="added"
          />
        </section>
        <section className="c-config-plan-column" aria-label={`移除${label}`}>
          <h5 className="c-config-plan-column__title">移除</h5>
          <GraphRelationList
            connector={connector}
            emptyLabel={`没有移除${label}。`}
            relations={relationDiff.removed}
            status="removed"
          />
        </section>
      </div>
    </section>
  );
}

function EntryMigrationList({ entries }: Readonly<{ entries: readonly EntryMigration[] }>) {
  if (entries.length === 0) {
    return <p className="c-config-plan-empty">没有条目迁移。</p>;
  }

  return (
    <ul className="c-config-plan-list">
      {entries.map((entry) => {
        const presentation = migrationPresentation[entry.status];

        return (
          <li className="c-config-plan-entry" key={entry.entryId}>
            <div className="c-config-plan-entry__head">
              <Badge variant={presentation.variant}>{presentation.label}</Badge>
              <Badge variant="outline">{entryKindLabel[entry.kind]}</Badge>
              <code className="c-mono">{entry.entryId}</code>
            </div>
            <p className="c-config-plan-entry__state">
              {entry.status === 'preserved'
                ? `${enabledLabel(entry.beforeEnabled)} → ${enabledLabel(entry.afterEnabled)}`
                : entry.status === 'added'
                  ? `默认状态：${enabledLabel(entry.afterEnabled)}`
                  : `原状态：${enabledLabel(entry.beforeEnabled)}`}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

function PackageChange({ change }: Readonly<{ change: UpgradeChange }>) {
  const presentation = changePresentation[change.kind];
  const fromVersion = change.kind === 'added' ? '未选择' : change.fromVersion;
  const fromArtifact = change.kind === 'added' ? '未选择' : change.fromArtifactSha256;
  const toVersion = change.kind === 'removed' ? '不再选择' : change.toVersion;
  const toArtifact = change.kind === 'removed' ? '不再选择' : change.toArtifactSha256;

  return (
    <article className="c-config-plan-package">
      <header className="c-config-plan-package__head">
        <div className="c-config-plan-package__title">
          <Badge variant={presentation.variant}>{presentation.label}</Badge>
          <h4><code className="c-mono">{change.packageId}</code></h4>
        </div>
        <Badge variant="outline">{change.entryMigrations.length} 个条目</Badge>
      </header>

      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>版本</dt>
          <dd>
            <code className="c-mono">{fromVersion}</code>
            <span aria-hidden="true"> → </span>
            <code className="c-mono">{toVersion}</code>
          </dd>
        </div>
        <div className="c-facts__row">
          <dt>内容校验值</dt>
          <dd>
            <code className="c-mono">{fromArtifact}</code>
            <span aria-hidden="true"> → </span>
            <code className="c-mono">{toArtifact}</code>
          </dd>
        </div>
      </dl>

      <section className="c-config-plan-section" aria-label={`${change.packageId} 条目迁移`}>
        <header className="c-config-plan-section__head">
          <h5 className="c-config-plan-section__title">条目迁移</h5>
          <div className="c-config-plan-counts">
            {(['preserved', 'added', 'removed'] as const).map((status) => (
              <Badge key={status} variant={migrationPresentation[status].variant}>
                {migrationPresentation[status].label}{' '}
                {change.entryMigrations.filter((entry) => entry.status === status).length}
              </Badge>
            ))}
          </div>
        </header>
        <EntryMigrationList entries={change.entryMigrations} />
      </section>
    </article>
  );
}

export function ConfigurationUpgradePlanView({
  planResult,
}: ConfigurationUpgradePlanViewProps) {
  const plan = planResult.plan.data;
  const graphDiff = plan.graphDiff;

  return (
    <section className="c-config-plan" aria-label="配置升级计划">
      <header className="c-config-plan__head">
        <h2 className="c-config-plan__title">确认配置升级</h2>
        <Badge variant="outline">{plan.changes.length} 个包变更</Badge>
      </header>

      <p className="c-config-plan__summary">
        计划基于配置修订 <strong>{plan.baseRevision}</strong>。
        应用时将再次校验计划校验值，并一次性更新 package 版本与条目状态。
      </p>

      <section className="c-config-plan-section" aria-label="依赖图变化">
        <header className="c-config-plan-section__head">
          <h3 className="c-config-plan-section__title">依赖图变化</h3>
          <div className="c-config-plan-counts">
            <Badge variant={graphDiff.loadOrder.changed ? 'secondary' : 'outline'}>
              {graphDiff.loadOrder.changed ? '加载顺序已变化' : '加载顺序未变化'}
            </Badge>
          </div>
        </header>
        <div className="c-config-plan-columns">
          <section className="c-config-plan-column" aria-label="升级前加载顺序">
            <h4 className="c-config-plan-column__title">升级前加载顺序</h4>
            <GraphNodeList
              emptyLabel="升级前没有加载节点。"
              nodes={graphDiff.loadOrder.before}
            />
          </section>
          <section className="c-config-plan-column" aria-label="升级后加载顺序">
            <h4 className="c-config-plan-column__title">升级后加载顺序</h4>
            <GraphNodeList
              emptyLabel="升级后没有加载节点。"
              nodes={graphDiff.loadOrder.after}
            />
          </section>
        </div>
        <RelationDiff
          connector="依赖"
          label="依赖边"
          relationDiff={graphDiff.dependencies}
        />
        <RelationDiff
          connector="冲突于"
          label="冲突声明"
          relationDiff={graphDiff.conflicts}
        />
      </section>

      <section className="c-config-plan-section" aria-label="包版本变化">
        <header className="c-config-plan-section__head">
          <h3 className="c-config-plan-section__title">包版本与条目迁移</h3>
          <Badge variant="outline">计划校验值已锁定</Badge>
        </header>
        <div className="l-stack">
          {plan.changes.map((change) => (
            <PackageChange change={change} key={change.packageId} />
          ))}
        </div>
      </section>
    </section>
  );
}
