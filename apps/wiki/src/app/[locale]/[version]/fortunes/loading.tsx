import { CatalogRouteLoadingState } from '@/app/composition/CatalogRouteLoading';
import { AppEntranceHold } from '@daoyuan/ui/app-entrance';

export default function FortuneLoading() {
  return <><AppEntranceHold /><CatalogRouteLoadingState section="fortune" /></>;
}
