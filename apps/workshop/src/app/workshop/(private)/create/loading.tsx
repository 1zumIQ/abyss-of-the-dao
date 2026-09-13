export default function CreatePackageLoading() {
  return (
    <div className="c-create-page" role="status" aria-label="正在确认创作权限">
      <header className="c-page-head" aria-hidden="true">
        <div className="c-page-head__copy">
          <div className="c-skeleton c-create-loading__title" />
          <div className="c-skeleton c-create-loading__description" />
        </div>
      </header>
      <div className="c-package-create-form l-stack l-stack--lg" aria-hidden="true">
        <div className="c-skeleton c-create-loading__identity" />
        {Array.from({ length: 2 }, (_, index) => (
          <div className="l-stack" key={index}>
            <div className="c-skeleton c-create-loading__label" />
            <div className="c-skeleton c-create-loading__input" />
          </div>
        ))}
        <div className="c-package-create-form__footer">
          <div className="c-skeleton c-create-loading__description" />
          <div className="c-skeleton c-create-loading__action" />
        </div>
      </div>
      <span className="sr-only">正在确认创作权限</span>
    </div>
  );
}
