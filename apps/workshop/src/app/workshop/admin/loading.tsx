export default function WorkshopAdministrationLoading() {
  return (
    <div className="l-container c-admin-skel" role="status" aria-label="正在加载管理区">
      <span className="c-skeleton c-admin-skel__head" aria-hidden="true" />
      <span className="c-skeleton c-admin-skel__tabs" aria-hidden="true" />
      <span className="c-skeleton c-admin-skel__panel" aria-hidden="true" />
      <span className="c-skeleton c-admin-skel__row" aria-hidden="true" />
      <span className="c-skeleton c-admin-skel__row" aria-hidden="true" />
      <span className="sr-only">正在加载管理区…</span>
    </div>
  );
}
