'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { Button } from '@daoyuan/ui/button';
import type { MouseEvent } from 'react';

import { returnToEarlierEntry } from '@daoyuan/workshop-client/browser/return-navigation';
import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';

import { authoringDashboardPath } from '../routes';

export interface EditorBackLinkProps {
  className: string;
  appearance?: 'link' | 'ghost';
}

/**
 * Shared editor escape hatch; the mobile variant hides only the visual label. It returns to the Creation
 * Center entry the author came from, keeping its filters and page, and opens a fresh one otherwise.
 */
export function EditorBackLink({ appearance = 'link', className }: EditorBackLinkProps) {
  const translateCopy = useTranslations(messages);
  const returnToDashboard = (event: MouseEvent<HTMLAnchorElement>) => {
    returnToEarlierEntry(event, authoringDashboardPath);
  };
  const content = (
    <>
      <svg
        className="c-ed-back__icon"
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="m9.75 3.5-4.5 4.5 4.5 4.5M5.5 8h5.75"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="c-ed-back__label">{translateCopy("creationCenter")}</span>
    </>
  );

  if (appearance === 'ghost') {
    return (
      <Button asChild className={className} size="sm" variant="ghost">
        <NavigationLink href={authoringDashboardPath} onClick={returnToDashboard} aria-label={translateCopy("drafteditormobilechrome.returnToCreationCenter")}>
          {content}
        </NavigationLink>
      </Button>
    );
  }

  return (
    <NavigationLink className={className} href={authoringDashboardPath} onClick={returnToDashboard} aria-label={translateCopy("drafteditormobilechrome.returnToCreationCenter")}>
      {content}
    </NavigationLink>
  );
}
