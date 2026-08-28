import {
  WorkshopEmbedStatus,
} from '@/modules/registry/ui/client/WorkshopEmbedStatus';

export default function WorkshopModalEntryEmbedLoading() {
  return (
    <WorkshopEmbedStatus
      canonicalPath="/workshop/embed/loading"
      title="正在载入 Workshop 词条"
      description="正在校验发布版本与词条内容。"
      busy
    />
  );
}
