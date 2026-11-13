'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { ArrowLeft } from 'lucide-react';

import { Button } from '@daoyuan/ui/button';

import { ReturnLink } from '@daoyuan/workshop-client/shell/ReturnLink';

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
  const content = (
    <>
      <ArrowLeft className="c-ed-back__icon" aria-hidden="true" />
      <span className="c-ed-back__label">{translateCopy("creationCenter")}</span>
    </>
  );

  if (appearance === 'ghost') {
    return (
      <Button asChild className={className} size="sm" variant="ghost">
        <ReturnLink href={authoringDashboardPath} aria-label={translateCopy("drafteditormobilechrome.returnToCreationCenter")}>
          {content}
        </ReturnLink>
      </Button>
    );
  }

  return (
    <ReturnLink className={className} href={authoringDashboardPath} aria-label={translateCopy("drafteditormobilechrome.returnToCreationCenter")}>
      {content}
    </ReturnLink>
  );
}
