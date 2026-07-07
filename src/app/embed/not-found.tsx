import { EmbedCloseSurface } from '../../components/EmbedCloseSurface';
import { EmbedModalBridge } from '../../components/EmbedModalBridge';

export default function EmbedNotFound() {
  return (
    <EmbedModalBridge canonicalPath="/embed/not-found">
      <EmbedCloseSurface
        title="未找到嵌入内容"
        description="这个词条的嵌入页面不存在或已经移动。"
      />
    </EmbedModalBridge>
  );
}
