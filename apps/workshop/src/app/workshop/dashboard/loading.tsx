export default function AuthoringDashboardLoading() {
  return (
    <div className="c-dashboard-skel" role="status" aria-label="正在载入创作中心">
      <div className="c-dashboard-skel__head">
        <div className="c-skeleton c-dashboard-skel__title" />
        <div className="c-skeleton c-dashboard-skel__desc" />
      </div>
      <div className="c-dashboard-skel__stats">
        {Array.from({ length: 5 }, (_, index) => (
          <div className="c-skeleton c-dashboard-skel__stat" key={index} />
        ))}
      </div>
      <div className="c-skeleton c-dashboard-skel__panel" />
      <div className="c-dashboard-skel__rows">
        {Array.from({ length: 4 }, (_, index) => (
          <div className="c-skeleton c-dashboard-skel__row" key={index} />
        ))}
      </div>
    </div>
  );
}
