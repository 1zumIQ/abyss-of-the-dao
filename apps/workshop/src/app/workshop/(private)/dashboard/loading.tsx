export default function AuthoringDashboardLoading() {
  return (
    <div className="c-dashboard-skel" role="status" aria-label="正在载入创作中心">
      <div className="c-dashboard-skel__head">
        <div className="c-skeleton c-dashboard-skel__title" />
        <div className="c-skeleton c-dashboard-skel__desc" />
      </div>
      <div className="c-dashboard-skel__overview">
        <div className="c-dashboard-skel__stats">
          {Array.from({ length: 5 }, (_, index) => (
            <div className="c-skeleton c-dashboard-skel__stat" key={index} />
          ))}
        </div>
        <div className="c-dashboard-skel__usage">
          {Array.from({ length: 2 }, (_, index) => (
            <div className="c-skeleton c-dashboard-skel__meter" key={index} />
          ))}
        </div>
      </div>
      <div className="c-dashboard-skel__workspace">
        <div className="c-skeleton c-dashboard-skel__toolbar" />
        {Array.from({ length: 4 }, (_, index) => (
          <div className="c-skeleton c-dashboard-skel__row" key={index} />
        ))}
      </div>
    </div>
  );
}
