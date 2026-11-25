import { markdownSitemap } from '@/app/composition/markdown-sitemap';

export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export function GET() {
  return markdownSitemap(false);
}
