'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';

import { Waypoints } from 'lucide-react';
import type { ReactNode } from 'react';

import type { LocalPreviewOverlayToneV1 } from '@daoyuan/previewer/view-model';

import styles from './configuration.module.css';

interface ConfigurationCommandBarProps {
  /** The page title and its help, as the page's one h1. */
  heading: ReactNode;
  /** File status, or the Tavern session line; auto-resolve feedback replaces it while shown. */
  setup: ReactNode;
  verdict: Readonly<{ title: string; description: string; tone: LocalPreviewOverlayToneV1 }>;
  onOpenChecks(): void;
  /** Auto-resolve, Undo and Reset all. */
  actions: ReactNode;
  /** The page task: the file picker, or Tavern's read and save steps. */
  task: ReactNode;
}

/**
 * The 56px command bar over the workbench: title, file or Tavern line, the verdict that opens Checks, the
 * adjustment actions and, after a rule, the page task. The task's busy steps keep their place and width.
 */
export function ConfigurationCommandBar({ heading, setup, verdict, onOpenChecks, actions, task }: ConfigurationCommandBarProps) {
  const t = useTranslations(configurationWorkbenchMessages);
  return (
    <div className={styles.commandBar}>
      <div className={styles.commandBar__title}>
        <span aria-hidden="true" className={styles.commandBar__icon}><Waypoints /></span>
        {heading}
      </div>
      <span aria-hidden="true" className={styles.commandBar__separator} />
      <div className={styles.commandBar__setup}>{setup}</div>
      <button
        aria-label={t('verdict.open', { title: verdict.title, description: verdict.description })}
        className={styles.commandBar__verdict}
        data-tone={verdict.tone}
        onClick={onOpenChecks}
        type="button"
      >
        <span aria-hidden="true" className={styles.commandBar__dot} />
        <strong>{verdict.title}</strong>
        <span>{verdict.description}</span>
      </button>
      <div className={styles.commandBar__actions}>
        {actions}
        {task ? <div className={styles.commandBar__task}>{task}</div> : null}
      </div>
    </div>
  );
}
