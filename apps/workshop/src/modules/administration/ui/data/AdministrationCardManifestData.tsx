'use client';

import {
  cardManifestAdministrationRoute,
} from '@/modules/administration/routes';
import { shouldWithdrawWorkshopData } from '@/modules/client-data';

import { AdministrationPage } from '../admin-page';
import { CardManifestCatalog } from '../card-manifest-catalog';
import {
  AdministrationDataFailure,
  AdministrationDataLoading,
  AdministrationStaleData,
} from './AdministrationDataState';
import { useAdministrationCardManifest } from './hooks';

export function AdministrationCardManifestData({
  coreVersion,
}: Readonly<{ coreVersion?: string }>) {
  const state = useAdministrationCardManifest(coreVersion);
  const returnTo = cardManifestAdministrationRoute(coreVersion);

  return (
    <AdministrationPage
      lead="检查随代码发布的 Core 清单、组件、条目对应关系和内容校验值；如需修改，请通过代码评审。"
      section="card-manifests"
      title="卡片清单检查"
    >
      {shouldWithdrawWorkshopData(state.error) ? (
        <AdministrationDataFailure
          error={state.error}
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : state.data ? (
        state.error ? (
          <AdministrationStaleData
            error={state.error}
            reset={() => { void state.mutate(); }}
          >
            <CardManifestCatalog view={state.data} />
          </AdministrationStaleData>
        ) : <CardManifestCatalog view={state.data} />
      ) : state.error ? (
        <AdministrationDataFailure
          error={state.error}
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : (
        <AdministrationDataLoading
          title="正在读取卡片清单…"
          description="正在加载 Core 版本、组件关系与校验值。"
        />
      )}
    </AdministrationPage>
  );
}
