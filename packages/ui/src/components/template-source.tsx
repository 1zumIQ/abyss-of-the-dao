'use client';

import { Suspense, useState, type ReactNode } from 'react';

import { useTranslations } from '@daoyuan/i18n/react';
import { lazyWithFallback } from '@daoyuan/ui/lazy-with-fallback';
import { uiMessages } from '@daoyuan/ui/messages';
import styles from './template-source.module.css';

function PlainSource({ source }: Readonly<{ source: string }>) {
  return <pre className={styles.plain}>{source}</pre>;
}

// The first reading loads neither the code viewer nor what it draws with.
const TemplateSource = lazyWithFallback(() => import('./template-source-code'), (module) => module.TemplateSource, () => PlainSource);

/** The text of an entry with template code: `children` for reading, or its source as written. */
export function TemplateSourceSwitch({ source, children }: Readonly<{ source: string; children: ReactNode }>) {
  const t = useTranslations(uiMessages);
  const [showsSource, setShowsSource] = useState(false);
  return (
    <div>
      <div className={styles.head}>
        <h3 className={styles.title}>{t('entryContent')}</h3>
        <div className={`c-segmented ${styles.switch}`} role="group" aria-label={t('entryContentView')}>
          <button type="button" className="c-segmented__item" aria-pressed={!showsSource} onClick={() => setShowsSource(false)}>
            {t('readContent')}
          </button>
          <button type="button" className="c-segmented__item" aria-pressed={showsSource} onClick={() => setShowsSource(true)}>
            {t('sourceContent')}
          </button>
        </div>
      </div>
      {showsSource ? <Suspense fallback={<PlainSource source={source} />}><TemplateSource source={source} /></Suspense> : children}
    </div>
  );
}
