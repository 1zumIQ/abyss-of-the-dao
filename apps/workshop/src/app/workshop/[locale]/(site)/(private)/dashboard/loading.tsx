'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';
import { AppEntranceHold } from '@daoyuan/ui/app-entrance';
export default function AuthoringDashboardLoading() {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-dashboard-skel" role="status" aria-label={translateCopy("loadingCreationCenter")}>
      <AppEntranceHold />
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
