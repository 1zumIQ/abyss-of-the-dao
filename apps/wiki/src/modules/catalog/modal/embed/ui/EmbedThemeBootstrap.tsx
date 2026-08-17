import { EmbedThemeBootstrap as SharedEmbedThemeBootstrap } from '@daoyuan/catalog/embed/ui/theme-bootstrap';
import { THEME_STORAGE_KEY } from '@daoyuan/ui/theme';

/**
 * embed 首绘前主题引导脚本:在浏览器解析到它时同步执行(早于 React
 * 水合),把宿主经 `?theme=` 传入的主题写入 `<html data-theme>` 并同步
 * localStorage,使 next-themes 在水合时读到同一值、不发生二次翻转。
 * 无参数或参数非法时不做任何事,维持现有"本地偏好 → 暗色兜底"行为。
 * 页面 HTML 保持主题无关,CDN 缓存不受影响。
 */
export function EmbedThemeBootstrap() {
  return <SharedEmbedThemeBootstrap storageKey={THEME_STORAGE_KEY} />;
}
