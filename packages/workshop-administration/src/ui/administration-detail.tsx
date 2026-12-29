'use client';
import { WORKSHOP_PACKAGE_ID_PATTERN, workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import { useTranslations } from '@daoyuan/i18n/react';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import * as Effect from 'effect/Effect';
import { Copy } from 'lucide-react';
import type { Route } from 'next';
import { useCallback, useState, type ReactNode } from 'react';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { ReturnLink } from '@daoyuan/workshop-client/shell/ReturnLink';

import { AdministrationCoverMark, type AdministrationCover } from './administration-list';
import { messages } from './shared-messages';
import './administration-detail.css';

/** How long a copy confirmation stays beside the ID. */
const COPIED_NOTICE_MILLISECONDS = 1600;

/**
 * Copies an ID and says how it went: true for a moment after a copy, false
 * when the ID has to be copied by hand, null otherwise. `copy` stays the same
 * function while the ID does.
 */
export function useCopiedId(value: string, operation: string): readonly [copied: boolean | null, copy: () => void] {
  const [copied, setCopied] = useState<boolean | null>(null);
  const resetCopied = useTimerSlot();
  const copy = useCallback(() => {
    void runPromise(Effect.map(
      awaitPort(writeClipboardText(value, { operation })),
      (result) => {
        setCopied(result.ok);
        if (result.ok) resetCopied.arm(COPIED_NOTICE_MILLISECONDS, () => setCopied(null));
        else resetCopied.clear();
      },
    ));
  }, [operation, resetCopied, value]);
  return [copied, copy];
}

/**
 * The head of a detail page, which names the entity in place of a page title: crumbs back to its
 * list, a cover, the title, who it belongs to, its state and its actions.
 */
export function AdministrationEntityHead({
  actions,
  by,
  crumbs,
  identifier,
  phoneMenu = false,
  tags,
  title,
  ...cover
}: Readonly<{
  /** Pass `c-admin-entity__action` to each action button the phone top bar's menu also carries. */
  actions?: ReactNode;
  /** Who the entity belongs to, e.g. "by 清风 @qingfeng". */
  by?: ReactNode;
  /** The lists above this page, outermost first; the page itself closes the trail. */
  crumbs: readonly AdministrationCrumb[];
  /** The phone top bar's ⋯ menu carries the actions, so phones hide their buttons. */
  phoneMenu?: boolean;
  /** The badges. */
  tags: ReactNode;
  /** The raw ID chip: after the badges, on its own row on phones. */
  identifier?: ReactNode;
  title: string;
}> & AdministrationCover) {
  return (
    <div className={phoneMenu ? 'c-admin-entity c-admin-entity--phone-menu' : 'c-admin-entity'}>
      <div className="c-admin-entity__main">
        <AdministrationCoverMark cover={cover} title={title} />
        <div className="c-admin-entity__copy">
          <AdministrationCrumbs crumbs={crumbs} current={title} />
          <h1 className="c-admin-entity__title">{title}</h1>
          {by ? <p className="c-admin-entity__by">{by}</p> : null}
          <div className="c-admin-entity__tags">{tags}</div>
          {identifier ? <div className="c-admin-entity__id">{identifier}</div> : null}
        </div>
      </div>
      {actions ? <div className="c-admin-entity__actions">{actions}</div> : null}
    </div>
  );
}

/** A crumb: one of the lists or pages above the current one. */
export type AdministrationCrumb = Readonly<{ href: Route; label: string }>;

/** The trail back to the lists above a page, outermost first; the current page closes it. */
export function AdministrationCrumbs({
  crumbs,
  current,
}: Readonly<{ crumbs: readonly AdministrationCrumb[]; current: string }>) {
  const translateCopy = useTranslations(messages);
  return (
    <nav aria-label={translateCopy('administrationdetail.breadcrumb')}>
      <ol className="c-admin-crumbs">
        {crumbs.map((crumb) => (
          <li key={crumb.href}>
            <ReturnLink href={crumb.href}>{crumb.label}</ReturnLink>
          </li>
        ))}
        <li aria-current="page"><span>{current}</span></li>
      </ol>
    </nav>
  );
}

/** A publisher named on a detail page: the name links to the account, the @username follows. */
export function AdministrationAccountName({
  displayName,
  href,
  username,
}: Readonly<{ displayName: string; href: Route; username: string }>) {
  return (
    <>
      <NavigationLink href={href}>{displayName}</NavigationLink>
      {' '}
      <span className="c-admin-entity__username">@{username}</span>
    </>
  );
}

/**
 * A raw ID as its chip shows it: a package ID by the local name its author chose,
 * `azure_cloud_sect`, and any other ID with its long hexadecimal run shortened to its ends,
 * `pub_v1_6394…0745`. The chip's title and copy button keep the whole ID.
 */
function abbreviateAdministrationId(value: string): string {
  if (WORKSHOP_PACKAGE_ID_PATTERN.test(value)) return workshopPackageLocalNameOf(value);
  return value.replace(/[0-9a-f]{16,}/gu, (run) => `${run.slice(0, 4)}…${run.slice(-4)}`);
}

/**
 * A raw ID as one chip: a label, the ID shortened in the middle, and a button that copies it whole.
 * When every copy method fails, the whole ID is shown for manual copying. Without `copyLabel` the
 * chip only names the ID, as a missing record's "Requested" chip does.
 */
export function AdministrationIdChip(props: Readonly<{
  /** The shortened form shown in the chip; the ID with its hexadecimal run shortened by default. */
  display?: string;
  label: string;
  value: string;
} & (
  | {
    /** Names the button, e.g. "Copy package ID". */
    copyLabel: string;
    operation: string;
  }
  | { copyLabel?: undefined; operation?: undefined }
)>) {
  const { display, label, value } = props;
  const chip = (copy?: ReactNode) => (
    <span className="c-admin-id" title={value}>
      <span className="c-admin-id__label">{label}</span>
      <span className="c-admin-id__value">{display ?? abbreviateAdministrationId(value)}</span>
      {copy}
    </span>
  );
  if (props.copyLabel === undefined) return chip();
  return <CopyableIdChip chip={chip} copyLabel={props.copyLabel} operation={props.operation} value={value} />;
}

function CopyableIdChip({
  chip,
  copyLabel,
  operation,
  value,
}: Readonly<{
  chip: (copy: ReactNode) => ReactNode;
  copyLabel: string;
  operation: string;
  value: string;
}>) {
  const translateCopy = useTranslations(messages);
  const [copied, copy] = useCopiedId(value, operation);
  return (
    <>
      {chip(
        <button
          aria-label={copyLabel}
          className="c-admin-id__copy"
          onClick={copy}
          type="button"
        >
          <Copy aria-hidden="true" />
        </button>,
      )}
      <span
        className="c-admin-id__status"
        data-tone={copied === false ? 'manual' : undefined}
        role="status"
      >
        {copied === null ? null : copied ? translateCopy('administrationlist.copied') : value}
      </span>
    </>
  );
}

/** The values under a detail head, each a label over its value. */
export function AdministrationFactBar({
  bare = false,
  facts,
}: Readonly<{
  /** Inside a panel the bar loses its frame and its first value sits on the panel's edge. */
  bare?: boolean;
  facts: readonly Readonly<{ label: string; value: ReactNode }>[];
}>) {
  return (
    <dl className={bare ? 'c-admin-factbar c-admin-factbar--bare' : 'c-admin-factbar'}>
      {facts.map((fact) => (
        <div key={fact.label} className="c-admin-factbar__item">
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A detail page's sub-routes as tabs; each is a link, the current one marked, counts beside labels. */
export function AdministrationDetailTabs({
  label,
  tabs,
}: Readonly<{
  /** Names the entity the tabs belong to. */
  label: string;
  /** A count says how many the tab holds; an attention one waits for someone. */
  tabs: readonly Readonly<{
    href: Route;
    label: string;
    count?: number | string;
    attention?: boolean;
    current?: boolean;
  }>[];
}>) {
  return (
    <nav aria-label={label} className="c-admin-detail-tabs">
      {tabs.map((tab) => (
        <NavigationLink
          key={tab.href}
          aria-current={tab.current ? 'page' : undefined}
          href={tab.href}
        >
          {tab.label}
          {tab.count === undefined ? null : (
            <>
              {' '}
              <span className="c-admin-detail-tabs__count" data-tone={tab.attention ? 'attention' : undefined}>
                {tab.count}
              </span>
            </>
          )}
        </NavigationLink>
      ))}
    </nav>
  );
}
