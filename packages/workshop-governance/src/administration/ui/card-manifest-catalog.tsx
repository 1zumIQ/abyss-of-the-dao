'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { useState } from 'react';

import type { CardManifestAdministrationViewV1 } from '@daoyuan/workshop-governance/administration/domain';
import { cardManifestAdministrationRoute } from '@daoyuan/workshop-governance/administration/routes';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

function CopyableHash({
  label,
  value,
}: Readonly<{ label: string; value: string }>) {
  const translateCopy = useTranslations(messages);
  const [copied, setCopied] = useState(false);

  async function copy() {
    const result = await writeClipboardText(value, { operation: 'copy-card-manifest-hash' });
    // Stay silent when every copy method fails; the hash is rendered beside this control.
    setCopied(result.ok);
    if (result.ok) window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="c-admin-hash">
      <dt>{label}</dt>
      <dd>
        <code className="c-mono c-truncate" title={value}>{value}</code>
        <Button onClick={() => { void copy(); }} size="sm" type="button" variant="ghost">
          {copied ? translateCopy("copyablehash.copied") : translateCopy("copyablehash.copy")}
        </Button>
      </dd>
    </div>
  );
}

export function CardManifestCatalog({
  view,
}: Readonly<{ view: CardManifestAdministrationViewV1 }>) {
  const translateCopy = useTranslations(messages);
  const { selected } = view;

  return (
    <>
      <section aria-labelledby="card-manifest-versions-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="card-manifest-versions-title">{translateCopy("cardmanifestcatalog.coreVersion")}</h2>
          <span className="c-panel__meta">
            {translateCopy("cardmanifestcatalog.total")}{view.items.length} {translateCopy("cardmanifestcatalog.publishedVersionsAllPublicationChecksComplete")}</span>
        </div>
        <div className="c-panel__body">
          <ul aria-label={translateCopy("cardmanifestcatalog.cardManifestCoreVersion")} className="c-admin-versions">
            {view.items.map((item) => (
              <li key={item.coreVersion}>
                <NavigationLink
                  aria-current={item.coreVersion === selected.coreVersion ? 'page' : undefined}
                  className="c-admin-version-card"
                  href={cardManifestAdministrationRoute(item.coreVersion)}
                  // Versions are views of one catalog page: switching replaces the entry.
                  replace
                >
                  <strong>{translateCopy("cardmanifestcatalog.coreVersion")}{item.coreVersion}</strong>
                  <span className="c-admin-version-card__meta">
                    {item.componentCount} {translateCopy("cardmanifestcatalog.components")}{item.entryCount} {translateCopy("cardmanifestcatalog.entries")}</span>
                </NavigationLink>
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
            <Badge variant="success">{translateCopy("cardmanifestcatalog.checksPassed")}</Badge>
            <Badge variant="outline">{translateCopy("cardmanifestcatalog.readOnly")}</Badge>
          </div>
        </div>
        <div className="c-panel__body l-stack">
          <dl className="c-admin-fact-grid">
            <div className="c-admin-fact-grid__item">
              <dt>{translateCopy("cardmanifestcatalog.coreVersion")}</dt>
              <dd>{selected.coreVersion}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>{translateCopy("cardmanifestcatalog.contentDirectoryVersion")}</dt>
              <dd>{selected.source.catalogVersion}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>{translateCopy("cardmanifestcatalog.componentCount")}</dt>
              <dd>{selected.componentCount}</dd>
            </div>
            <div className="c-admin-fact-grid__item">
              <dt>{translateCopy("cardmanifestcatalog.entryCount")}</dt>
              <dd>{selected.entryCount}</dd>
            </div>
          </dl>
          <dl className="c-admin-hashes">
            <CopyableHash label={translateCopy("cardmanifestcatalog.manifestChecksum")} value={selected.cardManifestHash} />
            <CopyableHash label={translateCopy("cardmanifestcatalog.sourceContentChecksum")} value={selected.source.contentHash} />
          </dl>
          <p className="c-workshop-notice" data-tone="neutral">
            {translateCopy("cardmanifestcatalog.viewReleaseManifestsAndChecksumsForVerificationThisPage")}</p>
        </div>
      </section>

      <section aria-labelledby="manifest-components-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="manifest-components-title">{translateCopy("cardmanifestcatalog.componentsAndEntries")}</h2>
          <span className="c-panel__meta">
            {translateCopy("cardmanifestcatalog.showsComponentInformationDependenciesDefaultSettingsAndChecksumsWithout")}</span>
        </div>
        <div className="c-panel__body">
          <div className="c-admin-components">
            {selected.components.map((component) => (
              <details
                className="c-disclosure c-disclosure--boxed"
                key={component.id}
                open={component.required || undefined}
              >
                <summary className="c-admin-component">
                  <span className="c-admin-component__head">
                    <strong>{component.displayName}</strong>
                    <code className="c-mono">{component.id}</code>
                  </span>
                  <span className="c-admin-badges">
                    {component.required ? <Badge variant="outline">{translateCopy("cardmanifestcatalog.required")}</Badge> : null}
                    <Badge variant="outline">{component.entries.length} {translateCopy("cardmanifestcatalog.entries")}</Badge>
                  </span>
                </summary>
                <div className="c-disclosure__body">
                  <p className="c-admin-component__description">
                    {component.description || translateCopy("cardmanifestcatalog.noDescriptionProvided")}
                  </p>
                  <div className="c-admin-relations">
                    <div>
                      <h3>{translateCopy("cardmanifestcatalog.dependency")}</h3>
                      {component.dependencies.length === 0 ? (
                        <p className="c-admin-relations__empty">{translateCopy("cardmanifestcatalog.none")}</p>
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
                      <h3>{translateCopy("cardmanifestcatalog.conflict")}</h3>
                      {component.conflicts.length === 0 ? (
                        <p className="c-admin-relations__empty">{translateCopy("cardmanifestcatalog.none")}</p>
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
                            {entry.defaultEnabled ? translateCopy("cardmanifestcatalog.enabledByDefault") : translateCopy("cardmanifestcatalog.disabledByDefault")}
                          </Badge>
                        </div>
                        <p className="c-admin-entry__meta">
                          <code className="c-mono">{entry.entryId}</code>
                          {' · '}
                          {entry.kind}
                          {' · '}
                          {entry.provenance === 'source-backed'
                            ? translateCopy("cardmanifestcatalog.source", { value1: String(entry.sourceBinding.sourceId) })
                            : translateCopy("cardmanifestcatalog.builtFrom", { value1: String(entry.derivedFromEntryId) })}
                        </p>
                        {entry.provenance === 'source-backed' ? (
                          <p
                            className="c-admin-entry__hash c-mono c-truncate"
                            title={entry.sourceBinding.contentHash}
                          >
                            {translateCopy("cardmanifestcatalog.checksum")}{entry.sourceBinding.contentHash}
                          </p>
                        ) : (
                          <p className="c-admin-entry__hash c-mono c-truncate">
                            {translateCopy("cardmanifestcatalog.target")}{entry.targetIdentity.id}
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
