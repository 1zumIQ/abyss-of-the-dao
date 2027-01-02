'use client';

import type { MessageParts } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { Button } from '@daoyuan/ui/button';
import { Info } from 'lucide-react';
import { Fragment, useId, useState, type ReactNode } from 'react';

import type { LocalPreviewDiagnosticFindingCopy } from '../diagnostic-copy';
import type { LocalPreviewDiagnosticEvidence, LocalPreviewDiagnosticPart, LocalPreviewDiagnosticText } from '../diagnostic-text';
import styles from './configuration.module.css';

/** Which items a finding can open, and how. */
export type ConfigurationFindingLinks = Readonly<{
  has(nodeId: string): boolean;
  onSelectItem(nodeId: string, entryId?: string): void;
  entryAction(detail: NonNullable<LocalPreviewDiagnosticEvidence['repair']>): Readonly<{ button: ReactNode; failure: ReactNode }>;
}>;

/** An item's display name as a finding's sentence marks it. */
export function findingItem(nodeId: string, name: string): LocalPreviewDiagnosticPart {
  return { kind: 'item', nodeId, text: name };
}

/** A finding's sentence: an item or entry in the configuration opens its details, and recorded values are set in mono. */
export function FindingText({ text, links }: Readonly<{
  text: MessageParts<LocalPreviewDiagnosticPart>;
  links: Pick<ConfigurationFindingLinks, 'has' | 'onSelectItem'>;
}>) {
  return text.map((part, index) => {
    if (typeof part === 'string') return <Fragment key={index}>{part}</Fragment>;
    if (part.kind === 'code') return <code className={styles.finding__code} key={index} title={part.title}>{part.text}</code>;
    if (!links.has(part.nodeId)) return <strong className={styles.finding__name} key={index}>{part.text}</strong>;
    return (
      <button
        className={styles.finding__link}
        key={index}
        onClick={() => links.onSelectItem(part.nodeId, part.kind === 'entry' ? part.entryId : undefined)}
        type="button"
      >
        {part.text}
      </button>
    );
  });
}

/** What to do about a finding, apart from what is wrong. */
export function FindingGuidance({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <p className={styles.finding__guidance}>
      <Info aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

function Evidence({ evidence, links }: Readonly<{ evidence: LocalPreviewDiagnosticEvidence; links: ConfigurationFindingLinks }>) {
  if (!evidence.repair && evidence.reason === null && evidence.facts.length === 0) return <li><FindingText links={links} text={evidence.text} /></li>;
  const action = evidence.repair && links.entryAction(evidence.repair);
  return (
    <li className={styles.finding__evidence}>
      <div className={styles.finding__subject}>
        <p><FindingText links={links} text={evidence.text} /></p>
        {action?.button}
      </div>
      {action?.failure}
      {evidence.reason ? <p><FindingText links={links} text={evidence.reason} /></p> : null}
      {evidence.facts.length > 0 ? (
        <dl>
          {evidence.facts.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd><FindingText links={links} text={value} /></dd>
            </div>
          ))}
        </dl>
      ) : null}
    </li>
  );
}

const EVIDENCE_SHOWN = 4;

/** A finding's evidence: the first few lines, with the rest a press away. */
export function FindingEvidence({ evidence, links }: Readonly<{
  evidence: readonly (LocalPreviewDiagnosticEvidence | LocalPreviewDiagnosticText)[];
  links: ConfigurationFindingLinks;
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const listId = useId();
  const [open, setOpen] = useState(false);
  if (evidence.length === 0) return null;
  // One more line takes no more room than the button that would hide it.
  const folds = evidence.length > EVIDENCE_SHOWN + 1;
  return (
    <>
      <ul aria-label={t('checks.details')} id={listId}>
        {(folds && !open ? evidence.slice(0, EVIDENCE_SHOWN) : evidence).map((line, index) => (
          <Evidence evidence={'text' in line ? line : { text: line, reason: null, facts: [] }} key={index} links={links} />
        ))}
      </ul>
      {folds ? (
        <Button
          aria-controls={listId}
          aria-expanded={open}
          className={styles.finding__more}
          onClick={() => setOpen(!open)}
          size="sm"
          type="button"
          variant="ghost"
        >
          {open ? t('checks.showFewer') : t('checks.showMore', { count: evidence.length - EVIDENCE_SHOWN })}
        </Button>
      ) : null}
    </>
  );
}

/** A finding in the catalog's words: what is wrong, whom it affects, the evidence and what to do. */
export function FindingBody({ copy, affected, impact, links }: Readonly<{
  copy: LocalPreviewDiagnosticFindingCopy;
  /** The items no line names, as the pane draws them. */
  affected: ReactNode;
  impact: ReactNode;
  links: ConfigurationFindingLinks;
}>) {
  return (
    <>
      <h5>{copy.title}</h5>
      {affected}
      {copy.explanationsIntro && copy.relations.length === 0 ? <p>{copy.explanationsIntro}</p> : null}
      <FindingEvidence evidence={[...copy.relations.map(({ text }) => text), ...copy.explanations, ...copy.details]} links={links} />
      {copy.omitted ? <p>{copy.omitted}</p> : null}
      {impact}
      <FindingGuidance>{copy.guidance}</FindingGuidance>
    </>
  );
}
