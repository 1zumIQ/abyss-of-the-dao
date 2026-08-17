'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { useState } from 'react';

import type { CardManifestAdministrationViewV1 } from '@/modules/administration/domain';
import { cardManifestAdministrationRoute } from '@/modules/administration/routes';
import { WorkshopNavigationLink } from '@/modules/shell/ui';

function CopyableHash({
  label,
  value,
}: Readonly<{ label: string; value: string }>) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="c-admin-hash">
      <dt>{label}</dt>
      <dd>
        <code className="c-mono c-truncate" title={value}>{value}</code>
        <Button onClick={() => { void copy(); }} size="sm" type="button" variant="ghost">
          {copied ? '已复制' : '复制'}
        </Button>
      </dd>
    </div>
  );
}

export function CardManifestCatalog({
  view,
}: Readonly<{ view: CardManifestAdministrationViewV1 }>) {
  const { selected } = view;

  return (
    <>
      <section aria-labelledby="card-manifest-versions-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="card-manifest-versions-title">Core 版本</h2>
          <span className="c-panel__meta">
            共 {view.items.length} 个已发布版本，均已完成发布检查
          </span>
        </div>
        <div className="c-panel__body">
          <ul aria-label="卡片清单 Core 版本" className="c-admin-versions">
            {view.items.map((item) => (
              <li key={item.coreVersion}>
                <WorkshopNavigationLink
                  aria-current={item.coreVersion === selected.coreVersion ? 'page' : undefined}
                  className="c-admin-version-card"
                  href={cardManifestAdministrationRoute(item.coreVersion)}
                >
                  <strong>Core {item.coreVersion}</strong>
                  <span className="c-admin-version-card__meta">
                    {item.componentCount} 个组件 · {item.entryCount} 个条目
                  </span>
                </WorkshopNavigationLink>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="card-manifest-selected-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="card-manifest-selected-title">
            {selected.source.formalName}
          </h2>
          <div className="c-admin-badges">
            <Badge variant="secondary">检查通过</Badge>
            <Badge variant="outline">只读</Badge>
          </div>
        </div>
        <div className="c-panel__body l-stack">
          <dl className="c-admin-fact-grid">
            <div className="c-admin-fact-grid__item">
              <dt>Core 版本</dt>
              <dd>{selected.coreVersion}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>Catalog 版本</dt>
              <dd>{selected.source.catalogVersion}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>组件数</dt>
              <dd>{selected.componentCount}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>条目数</dt>
              <dd>{selected.entryCount}</dd>
            </div>
          </dl>
          <dl className="c-admin-hashes">
            <CopyableHash label="清单校验值(JCS)" value={selected.cardManifestHash} />
            <CopyableHash label="源内容校验值" value={selected.source.contentHash} />
          </dl>
          <p className="c-admin-note">
            这里展示发布内容的清单与校验值，方便核对；如需修改，请通过代码评审。
          </p>
        </div>
      </section>

      <section aria-labelledby="manifest-components-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="manifest-components-title">组件与条目</h2>
          <span className="c-panel__meta">
            只显示组件身份、依赖、默认开关与校验值，不展示正文内容
          </span>
        </div>
        <div className="c-panel__body">
          <div className="c-admin-components">
            {selected.components.map((component) => (
              <details
                className="c-admin-component"
                key={component.id}
                open={component.required || undefined}
              >
                <summary>
                  <span className="c-admin-component__head">
                    <strong>{component.displayName}</strong>
                    <code className="c-mono">{component.id}</code>
                  </span>
                  <span className="c-admin-badges">
                    {component.required ? <Badge variant="default">必选</Badge> : null}
                    <Badge variant="outline">{component.entries.length} 个条目</Badge>
                  </span>
                </summary>
                <div className="c-admin-component__body">
                  <p className="c-admin-component__description">
                    {component.description || '未提供描述'}
                  </p>
                  <div className="c-admin-relations">
                    <div>
                      <h3>依赖</h3>
                      {component.dependencies.length === 0 ? (
                        <p className="c-admin-relations__empty">无</p>
                      ) : (
                        <ul>
                          {component.dependencies.map((dependency) => (
                            <li key={`${dependency.targetId}:${dependency.range}`}>
                              <code className="c-mono">{dependency.targetId}</code>{' '}
                              <span>{dependency.range}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div>
                      <h3>冲突</h3>
                      {component.conflicts.length === 0 ? (
                        <p className="c-admin-relations__empty">无</p>
                      ) : (
                        <ul>
                          {component.conflicts.map((conflict) => (
                            <li key={`${conflict.targetId}:${conflict.range}`}>
                              <code className="c-mono">{conflict.targetId}</code>{' '}
                              <span>{conflict.range}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                  <ul className="c-admin-entries">
                    {component.entries.map((entry) => (
                      <li className="c-admin-entry" key={entry.entryId}>
                        <div className="c-admin-entry__head">
                          <strong>
                            {entry.provenance === 'source-backed'
                              ? entry.sourceBinding.sourceName
                              : entry.targetIdentity.scriptName}
                          </strong>
                          <Badge variant="outline">
                            {entry.defaultEnabled ? '默认启用' : '默认关闭'}
                          </Badge>
                        </div>
                        <p className="c-admin-entry__meta">
                          <code className="c-mono">{entry.entryId}</code>
                          {' · '}
                          {entry.kind}
                          {' · '}
                          {entry.provenance === 'source-backed'
                            ? `源 ${String(entry.sourceBinding.sourceId)}`
                            : `构建自 ${entry.derivedFromEntryId}`}
                        </p>
                        {entry.provenance === 'source-backed' ? (
                          <p
                            className="c-admin-entry__hash c-mono c-truncate"
                            title={entry.sourceBinding.contentHash}
                          >
                            校验值 {entry.sourceBinding.contentHash}
                          </p>
                        ) : (
                          <p className="c-admin-entry__hash c-mono c-truncate">
                            目标 {entry.targetIdentity.id}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
