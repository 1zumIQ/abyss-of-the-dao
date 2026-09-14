import '@/modules/administration/ui/administration.css';

export default function WorkshopAdministrationLoading() {
  return (
    <div className="c-admin-page l-container l-stack l-stack--lg" role="status" aria-label="正在加载管理区">
      <header className="c-page-head" aria-hidden="true">
        <div className="c-page-head__copy">
          <span className="c-skeleton c-admin-skel__head" />
          <span className="c-skeleton c-admin-skel__description" />
        </div>
        <span className="c-skeleton c-admin-skel__tabs" />
      </header>
      <span className="c-skeleton c-admin-skel__panel" aria-hidden="true" />
      <span className="c-skeleton c-admin-skel__row" aria-hidden="true" />
      <span className="c-skeleton c-admin-skel__row" aria-hidden="true" />
      <span className="sr-only">正在加载管理区…</span>
    </div>
  );
}
