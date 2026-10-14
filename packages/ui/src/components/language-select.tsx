'use client';

import { parseLocale } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { cn } from '@daoyuan/ui/cn';

import { uiMessages } from '@daoyuan/ui/messages';

export function LanguageSelect({ className }: { className?: string }) {
  const { locale, setLocale } = useLocale();
  const t = useTranslations(uiMessages);
  return (
    <label className={cn('inline-flex items-center gap-2 text-sm', className)}>
      <span>{t('language')}</span>
      <select
        value={locale}
        className="min-h-10 rounded-md border border-input bg-background px-2 text-foreground"
        onChange={(event) => {
          const selected = parseLocale(event.currentTarget.value);
          if (selected) setLocale(selected);
        }}
      >
        <option value="en">{t('english')}</option>
        <option value="zh">{t('chinese')}</option>
      </select>
    </label>
  );
}
