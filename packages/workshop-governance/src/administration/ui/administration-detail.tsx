'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { Copy } from 'lucide-react';
import type { Route } from 'next';
import { useEffect, useState, type ReactNode } from 'react';

import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

import { AdministrationCoverMark, type AdministrationCover } from './administration-list';
import { messages } from './messages';
import './administration-detail.css';

/** How long a copy confirmation stays beside the ID. */
const COPIED_NOTICE_MILLISECONDS = 1600;

/**
 * The head of a detail page, which names the entity in place of a page title: crumbs back to its
 * list, a cover, the title, who it belongs to, its state and its actions.
 */
export function AdministrationEntityHead({
  actions,
  by,
  crumbs,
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
  /** Badges and the ID chip. */
  tags: ReactNode;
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
            <NavigationLink href={crumb.href}>{crumb.label}</NavigationLink>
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
 * Shortens the long hexadecimal run of a raw ID to its ends, so the chip shows which ID it is
 * without wrapping: `mod:pub_v1_6394…0745.azure_cloud_sect`.
 */
function abbreviateAdministrationId(value: string): string {
  return value.replace(/[0-9a-f]{16,}/gu, (run) => `${run.slice(0, 4)}…${run.slice(-4)}`);
}

/**
 * A raw ID as one chip: a label, the ID shortened in the middle, and a button that copies it whole.
 * When every copy method fails, the whole ID is shown for manual copying.
 */
export function AdministrationIdChip({
  copyLabel,
  label,
  operation,
  value,
}: Readonly<{
  /** Names the button, e.g. "Copy package ID". */
  copyLabel: string;
  label: string;
  operation: string;
  value: string;
}>) {
  const translateCopy = useTranslations(messages);
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => {
    if (copied !== true) return undefined;
    const timer = setTimeout(() => setCopied(null), COPIED_NOTICE_MILLISECONDS);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <>
      <span className="c-admin-id" title={value}>
        <span className="c-admin-id__label">{label}</span>
        <span className="c-admin-id__value">{abbreviateAdministrationId(value)}</span>
        <button
          aria-label={copyLabel}
          className="c-admin-id__copy"
          onClick={() => {
            void writeClipboardText(value, { operation }).then((result) => setCopied(result.ok));
          }}
          type="button"
        >
          <Copy aria-hidden="true" />
        </button>
      </span>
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
  facts,
}: Readonly<{ facts: readonly Readonly<{ label: string; value: ReactNode }>[] }>) {
  return (
    <dl className="c-admin-factbar">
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
