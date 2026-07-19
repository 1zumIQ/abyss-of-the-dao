import { Badge } from '@daoyuan/ui/badge';
import Link from 'next/link';

import type { CardManifestAdministrationViewV1 } from '@/modules/administration/domain';
import { cardManifestAdministrationRoute } from './routes';
import styles from './administration.module.css';

export function CardManifestCatalog({
  view,
}: Readonly<{ view: CardManifestAdministrationViewV1 }>) {
  return (
    <>
      <section className={styles.cAdministrationPanel}>
        <div className={styles.cAdministrationPanelHeader}>
          <div>
            <h2>Git-owned 发布快照</h2>
            <p>网页只读取经过 published loader 与严格 codec 校验的快照，不读取原始 source.json。</p>
          </div>
          <Badge variant="secondary">Loader + codec 校验通过</Badge>
        </div>
        <nav aria-label="CardManifest core 版本" className={styles.cManifestVersions}>
          {view.items.map((item) => (
            <Link
              aria-current={item.coreVersion === view.selected.coreVersion ? 'page' : undefined}
              href={cardManifestAdministrationRoute(item.coreVersion)}
              key={item.coreVersion}
            >
              <strong>Core {item.coreVersion}</strong>
              <span>{item.componentCount} components · {item.entryCount} entries</span>
            </Link>
          ))}
        </nav>
      </section>

      <section className={styles.cAdministrationPanel}>
        <div className={styles.cAdministrationPanelHeader}>
          <div>
            <p className={styles.cAdministrationEyebrow}>Core {view.selected.coreVersion}</p>
            <h2>{view.selected.source.cardName}</h2>
            <p>Catalog {view.selected.source.catalogVersion}</p>
          </div>
          <Badge variant="outline">只读</Badge>
        </div>
        <dl className={styles.cManifestHashes}>
          <div>
            <dt>CardManifest JCS hash</dt>
            <dd>{view.selected.cardManifestHash}</dd>
          </div>
          <div>
            <dt>Source content hash</dt>
            <dd>{view.selected.source.contentHash}</dd>
          </div>
        </dl>
        <p className={styles.cAdministrationNotice}>
          CardManifest、bindings 与规则变更必须通过仓库代码评审和生成校验；管理网页不编辑、迁移或执行任何规则内容。
        </p>
      </section>

      <section aria-labelledby="manifest-components-title" className={styles.cAdministrationPanel}>
        <div className={styles.cAdministrationPanelHeader}>
          <div>
            <h2 id="manifest-components-title">Components 与 bindings</h2>
            <p>这里只显示稳定身份、依赖、默认开关和 source hash，不传输 Worldbook、Regex 或 MVU 正文。</p>
          </div>
        </div>
        <div className={styles.cManifestComponents}>
          {view.selected.components.map((component) => (
            <details key={component.id} open={component.required || undefined}>
              <summary>
                <span>
                  <strong>{component.displayName}</strong>
                  <code>{component.id}</code>
                </span>
                <Badge variant={component.required ? 'default' : 'outline'}>
                  {component.required ? '必选' : `${component.entries.length} entries`}
                </Badge>
              </summary>
              <div className={styles.cManifestComponentBody}>
                <p>{component.description || '未提供描述'}</p>
                <div className={styles.cManifestRelations}>
                  <div>
                    <h3>依赖</h3>
                    {component.dependencies.length === 0 ? <p>无</p> : (
                      <ul>{component.dependencies.map((dependency) => (
                        <li key={`${dependency.targetId}:${dependency.range}`}>
                          <code>{dependency.targetId}</code> <span>{dependency.range}</span>
                        </li>
                      ))}</ul>
                    )}
                  </div>
                  <div>
                    <h3>冲突</h3>
                    {component.conflicts.length === 0 ? <p>无</p> : (
                      <ul>{component.conflicts.map((conflict) => (
                        <li key={`${conflict.targetId}:${conflict.range}`}>
                          <code>{conflict.targetId}</code> <span>{conflict.range}</span>
                        </li>
                      ))}</ul>
                    )}
                  </div>
                </div>
                <ul className={styles.cManifestEntries}>
                  {component.entries.map((entry) => (
                    <li key={entry.entryId}>
                      <div>
                        <strong>{entry.sourceBinding.sourceName}</strong>
                        <code>{entry.entryId}</code>
                      </div>
                      <p>
                        {entry.kind} · {entry.defaultEnabled ? '默认启用' : '默认关闭'} · source {String(entry.sourceBinding.sourceId)}
                      </p>
                      <code>{entry.sourceBinding.contentHash}</code>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
