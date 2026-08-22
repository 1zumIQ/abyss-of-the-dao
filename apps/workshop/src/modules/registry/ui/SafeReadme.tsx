import { SafeMarkdown } from './SafeMarkdown';

export { isAllowedReadmeImageUrl } from './SafeMarkdown';

export interface SafeReadmeProps {
  source: string;
  allowedImageUrls: readonly string[];
}

/** 版本说明渲染: 通用安全 Markdown 管线 + README 专属锚点 id 与占位文案。 */
export function SafeReadme({ source, allowedImageUrls }: SafeReadmeProps) {
  return (
    <SafeMarkdown
      className="c-pub-readme"
      fragmentIdPrefix="readme-"
      hiddenImageLabel="README 图片已隐藏"
      source={source}
      allowedImageUrls={allowedImageUrls}
    />
  );
}
