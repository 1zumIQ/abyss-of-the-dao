import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

export function EntryDetailSettings({
  children,
  entryId,
}: Readonly<{
  children: React.ReactNode;
  entryId: string;
}>) {
  const t = useTranslations(registryMessages);
  return (
    <details className="c-pub-entry-detail__settings">
      <summary>{t("detailed_settings")}</summary>
      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>{t("entry_id")}</dt>
          <dd><code>{entryId}</code></dd>
        </div>
        {children}
      </dl>
    </details>
  );
}

export function EntryModalSummaryHead({
  children,
  kindLabel,
  title,
}: Readonly<{
  children?: React.ReactNode;
  kindLabel: string;
  title: string;
}>) {
  return (
    <header className="c-workshop-modal__header">
      <span className="c-workshop-modal__badge">{kindLabel}</span>
      <h1 className="c-workshop-modal__title">{title}</h1>
      {children}
    </header>
  );
}
