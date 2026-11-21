import { wikiSitemap } from '@/app/composition/sitemap';

export const revalidate = 31_536_000;

export default function sitemap() {
  return wikiSitemap(false);
}
