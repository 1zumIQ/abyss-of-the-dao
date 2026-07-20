export default function CreatePackageLoading() {
  return (
    <div className="c-create-page" role="status" aria-label="正在确认创作权限">
      <header className="c-page-head">
        <div className="c-page-head__copy c-dashboard-skel__head">
          <div className="c-skeleton c-dashboard-skel__title" />
          <div className="c-skeleton c-dashboard-skel__desc" />
        </div>
      </header>
      <div className="c-skeleton c-dashboard-skel__panel" />
    </div>
  );
}
