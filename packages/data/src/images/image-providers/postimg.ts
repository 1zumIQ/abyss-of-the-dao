import { parse, type DefaultTreeAdapterTypes } from 'parse5';

import type {
  ImageProvider,
  ImageProviderContext,
} from '../image-provider-contract';

const POSTIMG_IMAGE_HOSTNAME = 'i.postimg.cc';
const POSTIMG_PAGE_BASE_URL = 'https://postimg.cc/';
const POSTIMG_PAGE_ID_PATTERN = /^[A-Za-z0-9]+$/u;

function getAttribute(
  element: DefaultTreeAdapterTypes.Element,
  name: string,
): string | undefined {
  return element.attrs.find((attribute) => attribute.name === name)?.value;
}

function findDownloadLink(
  node: DefaultTreeAdapterTypes.Node,
): DefaultTreeAdapterTypes.Element | undefined {
  if (
    'attrs' in node
    && node.tagName === 'a'
    && getAttribute(node, 'id') === 'download'
  ) {
    return node;
  }
  if (!('childNodes' in node)) return undefined;
  for (const child of node.childNodes) {
    const link = findDownloadLink(child);
    if (link) return link;
  }
  return undefined;
}

function postimgPageUrl(sourceUrl: URL): URL {
  const pageId = sourceUrl.pathname.split('/').filter(Boolean)[0];
  if (!pageId || !POSTIMG_PAGE_ID_PATTERN.test(pageId)) {
    throw new Error(`Invalid Postimg image URL: ${sourceUrl.href}`);
  }
  return new URL(pageId, POSTIMG_PAGE_BASE_URL);
}

async function resolvePostimgSourceUrl(
  sourceUrl: URL,
  context: ImageProviderContext,
): Promise<URL> {
  const pageUrl = postimgPageUrl(sourceUrl);
  const document = parse(await context.readText(pageUrl));
  const downloadLink = findDownloadLink(document);
  const href = downloadLink ? getAttribute(downloadLink, 'href') : undefined;
  if (!href) {
    throw new Error(`Postimg page does not expose an original image: ${pageUrl.href}`);
  }

  const originalUrl = new URL(href, pageUrl);
  if (
    originalUrl.protocol !== 'https:'
    || originalUrl.hostname !== POSTIMG_IMAGE_HOSTNAME
  ) {
    throw new Error(
      `Postimg page returned an untrusted original image URL: ${originalUrl.href}`,
    );
  }
  return originalUrl;
}

export const postimgImageProvider = Object.freeze({
  sourceKind: 'external',
  matches: (sourceUrl: URL) => sourceUrl.hostname === POSTIMG_IMAGE_HOSTNAME,
  resolveSourceUrl: resolvePostimgSourceUrl,
}) satisfies ImageProvider;
