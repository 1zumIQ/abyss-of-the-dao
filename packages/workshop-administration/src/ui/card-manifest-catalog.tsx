'use client';
import type { MessageParameters } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './card-manifest-messages';

import { Badge } from '@daoyuan/ui/badge';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { ChevronRight } from 'lucide-react';
import { usePageRouter } from '@daoyuan/ui/page-link';
import { Fragment, useId, useMemo, useState } from 'react';

import type { CardManifestAdministrationView } from '@daoyuan/workshop-administration/domain';
import { cardManifestAdministrationRoute } from '@daoyuan/workshop-administration/routes';

import { AdministrationFactBar, AdministrationIdChip } from './administration-detail';

type ManifestCore = CardManifestAdministrationView['selected'];
type ManifestEntry = ManifestCore['entries'][number];
type ManifestEntryGroup = ManifestCore['entryGroups'][number];
type ManifestGroupMember = ManifestEntryGroup['members'][number];
type CatalogCopy = (key: keyof typeof messages.en, parameters?: MessageParameters) => string;

/**
 * The page head's core version picker. Versions are views of one catalog page, so picking one
 * replaces the history entry.
 */
export function CardManifestVersionPicker({
  view,
}: Readonly<{ view: Pick<CardManifestAdministrationView, 'items' | 'selected'> }>) {
  const translateCopy = useTranslations(messages);
  const router = usePageRouter();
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
              groups: item.entryGroupCount === 1
                ? translateCopy("cardmanifestcatalog.groupsOne")
                : translateCopy("cardmanifestcatalog.groupsMany", { count: item.entryGroupCount }),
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
 * The selected core: its catalog, facts and checksums, then its Entry Groups as one table whose
 * rows open to their members, then every built-in entry the core owns.
 */
export function CardManifestCatalog({
  view,
}: Readonly<{ view: CardManifestAdministrationView }>) {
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
              {
                label: translateCopy("cardmanifestcatalog.publishedSchemaVersion"),
                value: selected.publishedSchemaVersion,
              },
              { label: translateCopy("cardmanifestcatalog.entryGroups"), value: selected.entryGroupCount },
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

      <section aria-labelledby="manifest-entry-groups-title" className="c-admin-section">
        <div className="c-admin-section-head">
          <h2 id="manifest-entry-groups-title">{translateCopy("cardmanifestcatalog.entryGroups")}</h2>
          <p>{translateCopy("cardmanifestcatalog.entryGroupsLead")}</p>
        </div>
        {selected.entryGroups.length === 0 ? (
          <p className="c-empty-note">{translateCopy("cardmanifestcatalog.noEntryGroups")}</p>
        ) : (
          <ManifestEntryGroups entries={selected.entries} groups={selected.entryGroups} />
        )}
      </section>

      <section aria-labelledby="manifest-entries-title" className="c-admin-section">
        <div className="c-admin-section-head">
          <h2 id="manifest-entries-title">{translateCopy("cardmanifestcatalog.builtinEntries")}</h2>
          <p>{translateCopy("cardmanifestcatalog.ownedByCore", { id: selected.coreId })}</p>
        </div>
        <ManifestEntries entries={selected.entries} />
      </section>
    </div>
  );
}

/** The Entry Groups, one row each; a row opens to its description and members. */
function ManifestEntryGroups({
  entries,
  groups,
}: Readonly<{ entries: readonly ManifestEntry[]; groups: readonly ManifestEntryGroup[] }>) {
  const translateCopy = useTranslations(messages);
  const idPrefix = useId();
  const entriesById = useMemo(
    () => new Map(entries.map((entry) => [entry.entryId, entry])),
    [entries],
  );
  // Every group starts closed: the core's entries are listed in full below.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  function toggle(groupId: string) {
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(groupId)) next.add(groupId);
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
            <th scope="col">{translateCopy("cardmanifestcatalog.group")}</th>
            <th data-align="end" scope="col">{translateCopy("cardmanifestcatalog.membersColumn")}</th>
            <th scope="col">{translateCopy("cardmanifestcatalog.byKind")}</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group, index) => {
            const expanded = open.has(group.id);
            const detailId = `${idPrefix}-group-${index}`;
            const counts = group.memberCounts.map(({ kind, count }) => translateCopy(
              "cardmanifestcatalog.kindCount",
              { kind: translateCopy(`cardmanifestcatalog.kind.${kind}`), count },
            )).join(' · ');
            return (
              <Fragment key={group.id}>
                <tr>
                  <td data-cell="toggle">
                    <button
                      aria-controls={detailId}
                      aria-expanded={expanded}
                      aria-label={translateCopy(
                        expanded ? "cardmanifestcatalog.collapseGroup" : "cardmanifestcatalog.expandGroup",
                        { name: group.displayName },
                      )}
                      className="c-admin-expand"
                      onClick={() => toggle(group.id)}
                      type="button"
                    >
                      <ChevronRight aria-hidden="true" />
                    </button>
                  </td>
                  <td data-cell="primary">
                    <div className="c-admin-ident__text">
                      <span className="c-admin-ident__title">{group.displayName}</span>
                      <span className="c-admin-ident__sub c-mono">{group.id}</span>
                    </div>
                  </td>
                  <td data-align="end">{group.members.length}</td>
                  <td data-cell="detail" title={counts}>
                    <span className="c-admin-table__detail">
                      <span>{counts}</span>
                    </span>
                  </td>
                </tr>
                <tr className="c-admin-expand-row" hidden={!expanded} id={detailId}>
                  <td colSpan={4}>
                    <EntryGroupDetail entriesById={entriesById} group={group} />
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

/** A checksum's hex ends without its algorithm: `sha256:3f9a1c…e07b` shows as `3f9a1c…e07b`. */
function abbreviateChecksum(value: string): string {
  const hex = value.replace(/^sha256:/u, '');
  return hex.length > 12 ? `${hex.slice(0, 6)}…${hex.slice(-4)}` : hex;
}

/** Where an entry's content comes from: its base-card source and that source's checksum. */
function sourceText(
  translateCopy: CatalogCopy,
  entry: ManifestEntry,
): string {
  return [
    translateCopy("cardmanifestcatalog.source", { value1: String(entry.sourceBinding.sourceId) }),
    translateCopy("cardmanifestcatalog.checksumValue", { value: entry.sourceBinding.contentHash }),
  ].join(' · ');
}

/** A group's description when it has one, then its members. */
function EntryGroupDetail({
  entriesById,
  group,
}: Readonly<{ entriesById: ReadonlyMap<string, ManifestEntry>; group: ManifestEntryGroup }>) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-admin-manifest-group">
      {group.description ? (
        <p className="c-admin-manifest-group__description">{group.description}</p>
      ) : null}
      <ul
        aria-label={translateCopy("cardmanifestcatalog.membersOf", { name: group.displayName })}
        className="c-admin-manifest-entries"
      >
        {group.members.map((member) => (
          <GroupMemberRow entry={entriesById.get(member.entryId)} key={member.entryId} member={member} />
        ))}
      </ul>
    </div>
  );
}

/** A member: its name over its ID, which names its source and checksum on hover; its kind and default. */
function GroupMemberRow({
  entry,
  member,
}: Readonly<{ entry: ManifestEntry | undefined; member: ManifestGroupMember }>) {
  const translateCopy = useTranslations(messages);
  return (
    <li>
      <span className="c-admin-manifest-entries__name">
        {entry?.sourceBinding.sourceName ?? member.entryId}
        <small title={entry === undefined ? undefined : sourceText(translateCopy, entry)}>{member.entryId}</small>
      </span>
      <span>{translateCopy(`cardmanifestcatalog.kind.${member.kind}`)}</span>
      <span>{defaultText(translateCopy, member.defaultEnabled)}</span>
    </li>
  );
}

function defaultText(
  translateCopy: CatalogCopy,
  defaultEnabled: boolean,
): string {
  return defaultEnabled
    ? translateCopy("cardmanifestcatalog.enabledByDefault")
    : translateCopy("cardmanifestcatalog.disabledByDefault");
}

/** Every built-in entry of the core in manifest order: its name and ID, kind, default and source. */
function ManifestEntries({ entries }: Readonly<{ entries: readonly ManifestEntry[] }>) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-admin-table">
      <table>
        <thead>
          <tr>
            <th scope="col">{translateCopy("cardmanifestcatalog.entry")}</th>
            <th scope="col">{translateCopy("cardmanifestcatalog.kindColumn")}</th>
            <th scope="col">{translateCopy("cardmanifestcatalog.defaultColumn")}</th>
            <th scope="col">{translateCopy("cardmanifestcatalog.sourceColumn")}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.entryId}>
              <td data-cell="primary">
                <div className="c-admin-ident__text">
                  <span className="c-admin-ident__title">{entry.sourceBinding.sourceName}</span>
                  <span className="c-admin-ident__sub c-mono">{entry.entryId}</span>
                </div>
              </td>
              <td>{translateCopy(`cardmanifestcatalog.kind.${entry.kind}`)}</td>
              <td>{defaultText(translateCopy, entry.defaultEnabled)}</td>
              <td data-cell="detail" title={sourceText(translateCopy, entry)}>
                <span className="c-admin-table__detail">
                  <span>
                    {translateCopy("cardmanifestcatalog.source", { value1: String(entry.sourceBinding.sourceId) })}
                  </span>
                  <small>
                    {translateCopy("cardmanifestcatalog.checksumValue", {
                      value: abbreviateChecksum(entry.sourceBinding.contentHash),
                    })}
                  </small>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
