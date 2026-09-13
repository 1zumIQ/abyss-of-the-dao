import { LoadingSkeleton } from '@/shared/ui/LoadingSkeleton';

type CatalogSection = 'lore' | 'fortune';

type CatalogLoadingProps = {
  section: CatalogSection;
};

const SECTION_CONFIG = {
  lore: {
    label: '设定集',
    message: '正在加载设定内容',
    pageClassName: 'c-lore-page',
    shellClassName: 'c-lore-page__shell',
    readerClassName: 'c-lore-page__reader',
    directoryClassName: 'c-lore-directory',
    tileCount: 4,
  },
  fortune: {
    label: '气运库',
    message: '正在加载气运内容',
    pageClassName: 'c-fortune-page',
    shellClassName: 'c-fortune-page__shell',
    readerClassName: 'c-fortune-page__reader',
    directoryClassName: 'c-fortune-directory',
    tileCount: 12,
  },
} as const satisfies Record<CatalogSection, {
  label: string;
  message: string;
  pageClassName: string;
  shellClassName: string;
  readerClassName: string;
  directoryClassName: string;
  tileCount: number;
}>;

const DIRECTORY_ROWS = Array.from({ length: 6 }, (_, index) => index);

export function CatalogRouteLoadingState({ section }: CatalogLoadingProps) {
  const config = SECTION_CONFIG[section];

  return (
    <main
      className={`l-app-shell c-character-detail ${config.pageClassName}`}
      aria-label={config.label}
    >
      <div className="c-character-detail__stage">
        <CatalogShellLoadingState section={section} />
      </div>
    </main>
  );
}

export function CatalogShellLoadingState({ section }: CatalogLoadingProps) {
  const config = SECTION_CONFIG[section];

  return (
    <>
      <article
        className={[
          'c-character-detail__shell',
          config.shellClassName,
          'c-catalog-loading__shell',
          `c-catalog-loading__shell--${section}`,
        ].join(' ')}
        aria-busy="true"
      >
        <aside
          className={[
            'c-character-detail__portrait-panel',
            config.directoryClassName,
            `${config.directoryClassName}--desktop`,
            'c-catalog-loading__directory',
            'c-scroll-region',
          ].join(' ')}
          aria-hidden="true"
        >
          <div className="c-catalog-loading__directory-heading">
            <LoadingSkeleton className="c-catalog-loading__directory-title" />
            <LoadingSkeleton className="c-catalog-loading__directory-count" />
          </div>
          <LoadingSkeleton className="c-catalog-loading__search" />
          <div className="c-catalog-loading__directory-rows">
            {DIRECTORY_ROWS.map((row) => (
              <LoadingSkeleton
                className="c-catalog-loading__directory-row"
                key={row}
              />
            ))}
          </div>
        </aside>

        <section
          className={[
            'c-character-detail__reader-panel',
            config.readerClassName,
            'c-catalog-loading__reader',
          ].join(' ')}
          aria-label={`${config.label}内容加载中`}
        >
          <CatalogReaderLoadingState section={section} />
        </section>
      </article>
      <p className="sr-only" role="status" aria-live="polite">
        {config.message}
      </p>
    </>
  );
}

export function CatalogReaderLoadingState({ section }: CatalogLoadingProps) {
  const config = SECTION_CONFIG[section];
  const tiles = Array.from({ length: config.tileCount }, (_, index) => index);

  return (
    <div
      className={[
        'c-catalog-loading__reader-content',
        `c-catalog-loading__reader-content--${section}`,
      ].join(' ')}
      aria-busy="true"
    >
      <div aria-hidden="true">
        <div className="c-character-detail__hero">
          <div className="c-character-detail__title-stack">
            <div className="c-character-detail__meta-badges">
              <LoadingSkeleton className="c-catalog-loading__badge" />
              <LoadingSkeleton className="c-catalog-loading__badge c-catalog-loading__badge--wide" />
            </div>
            <div className="c-character-detail__title-row">
              <h1><LoadingSkeleton className="c-catalog-loading__title" /></h1>
            </div>
            <LoadingSkeleton className="c-catalog-loading__intro" />
          </div>
        </div>

        <div className="c-character-detail__separator">
          <div className="c-character-detail__separator-line" />
          <span className="c-character-detail__separator-icon">✦</span>
          <div className="c-character-detail__separator-line" />
        </div>

        <div className="c-catalog-loading__tiles">
          {tiles.map((tile) => (
            <div className="c-catalog-loading__tile" key={tile}>
              <LoadingSkeleton className="c-catalog-loading__tile-title" />
              {section === 'lore' ? (
                <>
                  <LoadingSkeleton className="c-catalog-loading__tile-line" />
                  <LoadingSkeleton className="c-catalog-loading__tile-line c-catalog-loading__tile-line--short" />
                </>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
