type NavigatorConnection = {
  saveData?: boolean;
  effectiveType?: string;
};

type HTMLScriptElementConstructorWithOptionalSupports = Omit<typeof HTMLScriptElement, 'supports'> & {
  supports?: (type: string) => boolean;
};

type WindowWithHTMLScriptElementConstructor = Window & {
  HTMLScriptElement?: HTMLScriptElementConstructorWithOptionalSupports;
};

type EmbedDocumentPrefetchPlan =
  | {
    kind: 'speculationrules';
    nonce: string;
  }
  | {
    kind: 'legacy-link';
  };

const EMBED_PREFETCH_ATTRIBUTE = 'data-dao-embed-prefetch';
const EMBED_PREFETCH_KIND_ATTRIBUTE = 'data-dao-embed-prefetch-kind';
const EMBED_PREFETCH_KIND_SPECULATION_RULES = 'speculationrules';
const EMBED_PREFETCH_KIND_LEGACY_LINK = 'legacy-link';
const EMBED_PREFETCH_FALLBACK_DELAY_MS = 250;
const EMBED_PREFETCH_IDLE_TIMEOUT_MS = 1500;

const prefetchedEmbedHrefs = new Set<string>();

export function scheduleEmbedDocumentPrefetch(doc: Document, href: string): void {
  const safeHref = sanitizeHttpUrl(href);
  const view = doc.defaultView;
  if (!safeHref || !view || prefetchedEmbedHrefs.has(safeHref) || shouldSkipEmbedPrefetch(view.navigator)) {
    return;
  }

  const plan = resolveEmbedDocumentPrefetchPlan(doc, view);
  const prefetch = () => appendEmbedDocumentPrefetch(doc, plan, safeHref);
  if (typeof view.requestIdleCallback === 'function') {
    view.requestIdleCallback(prefetch, { timeout: EMBED_PREFETCH_IDLE_TIMEOUT_MS });
    return;
  }

  view.setTimeout(prefetch, EMBED_PREFETCH_FALLBACK_DELAY_MS);
}

export function resetEmbedDocumentPrefetchState(): void {
  prefetchedEmbedHrefs.clear();
}

function resolveEmbedDocumentPrefetchPlan(doc: Document, view: Window): EmbedDocumentPrefetchPlan {
  if (!supportsDocumentSpeculationRules(view)) {
    return { kind: 'legacy-link' };
  }

  const nonce = findReusableScriptNonce(doc);
  if (!nonce) {
    return { kind: 'legacy-link' };
  }

  return {
    kind: 'speculationrules',
    nonce,
  };
}

function appendEmbedDocumentPrefetch(doc: Document, plan: EmbedDocumentPrefetchPlan, href: string): void {
  if (plan.kind === 'speculationrules') {
    appendEmbedSpeculationRule(doc, href, plan.nonce);
    return;
  }

  appendEmbedPrefetchLink(doc, href);
}

function supportsDocumentSpeculationRules(view: Window): boolean {
  const scriptConstructor = (view as WindowWithHTMLScriptElementConstructor).HTMLScriptElement;

  return typeof scriptConstructor?.supports === 'function'
    && scriptConstructor.supports(EMBED_PREFETCH_KIND_SPECULATION_RULES);
}

function findReusableScriptNonce(doc: Document): string | undefined {
  const scripts = Array.from(doc.querySelectorAll<HTMLScriptElement>('script'));
  for (let index = scripts.length - 1; index >= 0; index -= 1) {
    const nonce = readScriptNonce(scripts[index]);
    if (nonce) {
      return nonce;
    }
  }

  return undefined;
}

function readScriptNonce(script: HTMLScriptElement): string | undefined {
  const propertyNonce = typeof script.nonce === 'string' ? script.nonce.trim() : '';
  if (propertyNonce) {
    return propertyNonce;
  }

  const attributeNonce = script.getAttribute('nonce')?.trim();
  return attributeNonce || undefined;
}

function appendEmbedSpeculationRule(doc: Document, href: string, nonce: string): void {
  if (!doc.head) {
    return;
  }
  if (hasEmbedSpeculationRule(doc, href)) {
    prefetchedEmbedHrefs.add(href);
    return;
  }

  prefetchedEmbedHrefs.add(href);
  const script = doc.createElement('script');
  script.type = EMBED_PREFETCH_KIND_SPECULATION_RULES;
  script.nonce = nonce;
  script.textContent = JSON.stringify({
    prefetch: [
      {
        source: 'list',
        urls: [href],
      },
    ],
  });
  script.setAttribute(EMBED_PREFETCH_ATTRIBUTE, '');
  script.setAttribute(EMBED_PREFETCH_KIND_ATTRIBUTE, EMBED_PREFETCH_KIND_SPECULATION_RULES);
  doc.head.append(script);
}

function appendEmbedPrefetchLink(doc: Document, href: string): void {
  if (!doc.head) {
    return;
  }
  if (hasEmbedPrefetchLink(doc, href)) {
    prefetchedEmbedHrefs.add(href);
    return;
  }

  prefetchedEmbedHrefs.add(href);
  const link = doc.createElement('link');
  link.rel = 'prefetch';
  link.as = 'document';
  link.href = href;
  link.setAttribute(EMBED_PREFETCH_ATTRIBUTE, '');
  link.setAttribute(EMBED_PREFETCH_KIND_ATTRIBUTE, EMBED_PREFETCH_KIND_LEGACY_LINK);
  link.setAttribute('fetchpriority', 'low');
  doc.head.append(link);
}

function hasEmbedSpeculationRule(doc: Document, href: string): boolean {
  return Array.from(doc.head?.querySelectorAll<HTMLScriptElement>(
    `script[type="${EMBED_PREFETCH_KIND_SPECULATION_RULES}"][${EMBED_PREFETCH_ATTRIBUTE}]`,
  ) ?? []).some((script) => {
    try {
      const rules = JSON.parse(script.textContent ?? '{}') as {
        prefetch?: Array<{ urls?: string[] }>;
      };
      return Array.isArray(rules.prefetch)
        && rules.prefetch.some((rule) => Array.isArray(rule.urls) && rule.urls.includes(href));
    } catch {
      return false;
    }
  });
}

function hasEmbedPrefetchLink(doc: Document, href: string): boolean {
  return Array.from(doc.head?.querySelectorAll<HTMLLinkElement>(`link[${EMBED_PREFETCH_ATTRIBUTE}]`) ?? [])
    .some((link) => link.href === href);
}

function shouldSkipEmbedPrefetch(navigator: Navigator): boolean {
  const connection = (navigator as Navigator & { connection?: NavigatorConnection }).connection;
  return Boolean(
    connection?.saveData
      || connection?.effectiveType === 'slow-2g'
      || connection?.effectiveType === '2g',
  );
}

function sanitizeHttpUrl(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return undefined;
  }

  return url.href;
}
