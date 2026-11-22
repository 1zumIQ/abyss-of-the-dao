'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './card-manifest-messages';

import { Badge } from '@daoyuan/ui/badge';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { ChevronRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Fragment, useId, useState } from 'react';

import type { CardManifestAdministrationViewV1 } from '@daoyuan/workshop-governance/administration/domain';
import { cardManifestAdministrationRoute } from '@daoyuan/workshop-governance/administration/routes';

import { AdministrationFactBar, AdministrationIdChip } from './administration-detail';

type ManifestComponent = CardManifestAdministrationViewV1['selected']['components'][number];
type ManifestEntry = ManifestComponent['entries'][number];

/**
 * The page head's core version picker. Versions are views of one catalog page, so picking one
 * replaces the history entry.
 */
export function CardManifestVersionPicker({
  view,
}: Readonly<{ view: Pick<CardManifestAdministrationViewV1, 'items' | 'selected'> }>) {
  const translateCopy = useTranslations(messages);
  const router = useRouter();
  const id = useId();
  return (
    <div className="c-admin-version-picker">
      <label htmlFor={id}>{translateCopy("cardmanifestcatalog.coreVersion")}</label>
      <NativeSelect
        // The page's version owns the picker: a new selection shows at once and the next page resets it.
        key={view.selected.coreVersion}
        defaultValue={view.selected.coreVersion}
        id={id}
        onChange={(event) => {
          router.replace(cardManifestAdministrationRoute(event.currentTarget.value), { scroll: false });
        }}
      >
        {view.items.map((item) => (
          <NativeSelectOption key={item.coreVersion} value={item.coreVersion}>
            {translateCopy("cardmanifestcatalog.versionOption", {
              version: item.coreVersion,
              components: item.componentCount === 1
                ? translateCopy("cardmanifestcatalog.componentsOne")
                : translateCopy("cardmanifestcatalog.componentsMany", { count: item.componentCount }),
              entries: item.entryCount === 1
                ? translateCopy("cardmanifestcatalog.entriesOne")
                : translateCopy("cardmanifestcatalog.entriesMany", { count: item.entryCount }),
            })}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}

/**
 * The selected card manifest: its catalog, facts and checksums, then its components as one table
 * whose rows open to their entries, dependencies and conflicts.
 */
export function CardManifestCatalog({
  view,
}: Readonly<{ view: CardManifestAdministrationViewV1 }>) {
  const translateCopy = useTranslations(messages);
  const { selected } = view;

  return (
    <div className="c-admin-detail">
      <section aria-labelledby="card-manifest-selected-title" className="c-panel">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="card-manifest-selected-title">
            {translateCopy("cardmanifestcatalog.selectedTitle", {
              name: selected.source.formalName,
              version: selected.coreVersion,
            })}
          </h2>
          <div className="c-admin-entity__tags">
            <Badge variant="success">{translateCopy("cardmanifestcatalog.checksPassed")}</Badge>
            <Badge variant="outline">{translateCopy("cardmanifestcatalog.readOnly")}</Badge>
          </div>
        </div>
        <div className="c-panel__body l-stack">
          <AdministrationFactBar
            bare
            facts={[
              { label: translateCopy("cardmanifestcatalog.coreVersion"), value: selected.coreVersion },
              {
                label: translateCopy("cardmanifestcatalog.contentDirectoryVersion"),
                value: selected.source.catalogVersion,
              },
              { label: translateCopy("cardmanifestcatalog.componentCount"), value: selected.componentCount },
              { label: translateCopy("cardmanifestcatalog.entryCount"), value: selected.entryCount },
            ]}
          />
          <div className="c-admin-entity__tags">
            <AdministrationIdChip
              copyLabel={translateCopy("cardmanifestcatalog.copyManifestChecksum")}
              display={abbreviateChecksum(selected.cardManifestHash)}
              label={translateCopy("cardmanifestcatalog.manifestChecksum")}
              operation="copy-card-manifest-hash"
              value={selected.cardManifestHash}
            />
            <AdministrationIdChip
              copyLabel={translateCopy("cardmanifestcatalog.copySourceContentChecksum")}
              display={abbreviateChecksum(selected.source.contentHash)}
              label={translateCopy("cardmanifestcatalog.sourceContentChecksum")}
              operation="copy-card-manifest-hash"
              value={selected.source.contentHash}
            />
          </div>
        </div>
      </section>

      <section aria-labelledby="manifest-components-title" className="c-admin-section">
        <div className="c-admin-section-head">
          <h2 id="manifest-components-title">{translateCopy("cardmanifestcatalog.componentsAndEntries")}</h2>
          <p>{translateCopy("cardmanifestcatalog.componentsLead")}</p>
        </div>
        <ManifestComponents components={selected.components} />
      </section>
    </div>
  );
}

/** The components, one row each; a row opens to its entries, dependencies and conflicts. */
function ManifestComponents({
  components,
}: Readonly<{ components: readonly ManifestComponent[] }>) {
  const translateCopy = useTranslations(messages);
  const idPrefix = useId();
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(components.slice(0, 1).map((component) => component.id)),
  );
  function toggle(componentId: string) {
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(componentId)) next.add(componentId);
      return next;
    });
  }

  return (
    <div className="c-admin-table">
      <table>
        <thead>
          <tr>
            <th data-cell="toggle" scope="col">
              <span className="sr-only">{translateCopy("cardmanifestcatalog.expand")}</span>
            </th>
            <th scope="col">{translateCopy("cardmanifestcatalog.component")}</th>
            <th scope="col">{translateCopy("cardmanifestcatalog.requirement")}</th>
            <th data-align="end" scope="col">{translateCopy("cardmanifestcatalog.entriesColumn")}</th>
            <th scope="col">{translateCopy("cardmanifestcatalog.dependsOn")}</th>
          </tr>
        </thead>
        <tbody>
          {components.map((component, index) => {
            const expanded = open.has(component.id);
            const detailId = `${idPrefix}-component-${index}`;
            const dependencies = relationText(component.dependencies);
            return (
              <Fragment key={component.id}>
                <tr>
                  <td data-cell="toggle">
                    <button
                      aria-controls={detailId}
                      aria-expanded={expanded}
                      aria-label={translateCopy(
                        expanded ? "cardmanifestcatalog.collapseComponent" : "cardmanifestcatalog.expandComponent",
                        { name: component.displayName },
                      )}
                      className="c-admin-expand"
                      onClick={() => toggle(component.id)}
                      type="button"
                    >
                      <ChevronRight aria-hidden="true" />
                    </button>
                  </td>
                  <td data-cell="primary">
                    <div className="c-admin-ident__text">
                      <span className="c-admin-ident__title">{component.displayName}</span>
                      <span className="c-admin-ident__sub c-mono">{component.id}</span>
                    </div>
                  </td>
                  <td>
                    {component.required
                      ? translateCopy("cardmanifestcatalog.required")
                      : translateCopy("cardmanifestcatalog.optional")}
                  </td>
                  <td data-align="end">{component.entries.length}</td>
                  <td data-cell="detail" title={dependencies ?? undefined}>
                    <span className="c-admin-table__detail">
                      <span>{dependencies ?? '—'}</span>
                    </span>
                  </td>
                </tr>
                <tr className="c-admin-expand-row" hidden={!expanded} id={detailId}>
                  <td colSpan={5}>
                    <ComponentDetail component={component} />
                  </td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function relationText(relations: ManifestComponent['dependencies']): string | null {
  return relations.length === 0
    ? null
    : relations.map((relation) => `${relation.targetId} ${relation.range}`).join(' · ');
}

/** A checksum's hex ends without its algorithm: `sha256:3f9a1c…e07b` shows as `3f9a1c…e07b`. */
function abbreviateChecksum(value: string): string {
  const hex = value.replace(/^sha256:/u, '');
  return hex.length > 12 ? `${hex.slice(0, 6)}…${hex.slice(-4)}` : hex;
}

/** A component's entries, after its description and conflicts when it has them. */
function ComponentDetail({ component }: Readonly<{ component: ManifestComponent }>) {
  const translateCopy = useTranslations(messages);
  const conflicts = relationText(component.conflicts);
  return (
    <div className="c-admin-manifest-component">
      {component.description ? (
        <p className="c-admin-manifest-component__description">{component.description}</p>
      ) : null}
      {conflicts === null ? null : (
        <p className="c-admin-manifest-component__conflicts">
          {translateCopy("cardmanifestcatalog.conflictsWith", { conflicts })}
        </p>
      )}
      {component.entries.length === 0 ? null : (
        <ul
          aria-label={translateCopy("cardmanifestcatalog.entriesOf", { name: component.displayName })}
          className="c-admin-manifest-entries"
        >
          {component.entries.map((entry) => <ManifestEntryRow entry={entry} key={entry.entryId} />)}
        </ul>
      )}
    </div>
  );
}

/** An entry: its name over its ID, which names its source and checksum on hover; its kind and default. */
function ManifestEntryRow({ entry }: Readonly<{ entry: ManifestEntry }>) {
  const translateCopy = useTranslations(messages);
  const sourceBacked = entry.provenance === 'source-backed';
  const provenance = [
    sourceBacked
      ? translateCopy("cardmanifestcatalog.source", { value1: String(entry.sourceBinding.sourceId) })
      : translateCopy("cardmanifestcatalog.builtFrom", { value1: entry.derivedFromEntryId }),
    sourceBacked
      ? translateCopy("cardmanifestcatalog.checksumValue", { value: entry.sourceBinding.contentHash })
      : translateCopy("cardmanifestcatalog.targetValue", { value: entry.targetIdentity.id }),
  ].join(' · ');
  return (
    <li>
      <span className="c-admin-manifest-entries__name">
        {sourceBacked ? entry.sourceBinding.sourceName : entry.targetIdentity.scriptName}
        <small title={provenance}>{entry.entryId}</small>
      </span>
      <span>{translateCopy(`cardmanifestcatalog.kind.${entry.kind}`)}</span>
      <span>
        {entry.defaultEnabled
          ? translateCopy("cardmanifestcatalog.enabledByDefault")
          : translateCopy("cardmanifestcatalog.disabledByDefault")}
      </span>
    </li>
  );
}
