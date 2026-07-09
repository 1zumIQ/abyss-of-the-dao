export type ScanRootEligibility = 'any' | 'tavern-assistant-message';

export type ScanRootRule = {
  match: {
    type: 'selector';
    value: string;
  };
  eligibility: ScanRootEligibility;
};

export type ScanSkipRule = {
  match:
    | { type: 'selector'; value: string }
    | { type: 'tag-prefix'; value: string };
  mode: 'self' | 'closest-ancestor';
};

export type ScanRules = {
  roots: ScanRootRule[];
  skip: ScanSkipRule[];
};

type ScanBoundary = Document | DocumentFragment | Element;

export type CompiledScanRootRule = ScanRootRule & {
  matches(element: Element): boolean;
  closest(element: Element): Element | null;
  query(root: ScanBoundary): Element[];
};

export type CompiledScanSkipRule = ScanSkipRule & {
  matches(element: Element): boolean;
};

export type CompiledRootMatch = {
  element: Element;
  rule: CompiledScanRootRule;
};

export type CompiledScanRules = {
  raw: ScanRules;
  roots: readonly CompiledScanRootRule[];
  skip: readonly CompiledScanSkipRule[];
  queryRoots(root: ScanBoundary): CompiledRootMatch[];
  findClosestRoot(element: Element, boundary: ScanBoundary): CompiledRootMatch | undefined;
  shouldSkipSelf(element: Element): boolean;
  shouldSkipClosestAncestor(element: Element, boundary?: Element): boolean;
};

export const DEFAULT_AUTO_INSTALL_SCAN_RULES: ScanRules = {
  roots: [
    {
      match: { type: 'selector', value: '#chat > .mes .mes_text' },
      eligibility: 'tavern-assistant-message',
    },
    {
      match: { type: 'selector', value: 'span.npc-name' },
      eligibility: 'any',
    },
  ],
  skip: [
    {
      match: {
        type: 'selector',
        value: 'a, button, code, input, kbd, noscript, option, pre, samp, script, select, style, textarea',
      },
      mode: 'closest-ancestor',
    },
    {
      match: {
        type: 'selector',
        value: '[data-daoyuan-term-ignore], [aria-hidden="true"], [contenteditable]:not([contenteditable="false"])',
      },
      mode: 'closest-ancestor',
    },
    {
      match: { type: 'tag-prefix', value: 'dao-' },
      mode: 'closest-ancestor',
    },
  ],
};

export function validateScanRules(scanRules: ScanRules): void {
  for (const rootRule of scanRules.roots) {
    validateSelector(rootRule.match.value);
  }

  for (const skipRule of scanRules.skip) {
    if (skipRule.match.type === 'selector') {
      validateSelector(skipRule.match.value);
    }
  }
}

export function compileScanRules(scanRules: ScanRules): CompiledScanRules {
  validateScanRules(scanRules);

  const roots = scanRules.roots.map<CompiledScanRootRule>((rule) => ({
    ...rule,
    matches(element) {
      return element.matches(rule.match.value);
    },
    closest(element) {
      return element.closest(rule.match.value);
    },
    query(root) {
      return Array.from(root.querySelectorAll(rule.match.value));
    },
  }));

  const skip = scanRules.skip.map<CompiledScanSkipRule>((rule) => ({
    ...rule,
    matches(element) {
      if (rule.match.type === 'selector') {
        return element.matches(rule.match.value);
      }

      return element.tagName.toLowerCase().startsWith(rule.match.value.toLowerCase());
    },
  }));

  return {
    raw: scanRules,
    roots,
    skip,
    queryRoots(root) {
      const matches = new Map<Element, CompiledRootMatch>();
      for (const rule of roots) {
        if (root instanceof Element && rule.matches(root) && !matches.has(root)) {
          matches.set(root, { element: root, rule });
        }

        for (const element of rule.query(root)) {
          if (!matches.has(element)) {
            matches.set(element, { element, rule });
          }
        }
      }

      return Array.from(matches.values());
    },
    findClosestRoot(element, boundary) {
      let closestMatch: CompiledRootMatch | undefined;
      let bestDepth = Number.POSITIVE_INFINITY;

      for (const rule of roots) {
        const matched = rule.closest(element);
        if (!matched || !contains(boundary, matched)) {
          continue;
        }

        const depth = ancestorDistance(element, matched);
        if (depth < bestDepth) {
          bestDepth = depth;
          closestMatch = { element: matched, rule };
        }
      }

      return closestMatch;
    },
    shouldSkipSelf(element) {
      return skip.some((rule) => rule.mode === 'self' && rule.matches(element));
    },
    shouldSkipClosestAncestor(element, boundary) {
      let current: Element | null = element;
      while (current) {
        const currentElement: Element = current;
        if (skip.some((rule) => rule.mode === 'closest-ancestor' && rule.matches(currentElement))) {
          return true;
        }
        if (boundary && currentElement === boundary) {
          return false;
        }
        current = currentElement.parentElement;
      }
      return false;
    },
  };
}

function validateSelector(selector: string): void {
  try {
    document.createDocumentFragment().querySelector(selector);
  } catch (error) {
    throw new Error(`Invalid scan rule selector: ${selector}`, { cause: error });
  }
}

function contains(boundary: ScanBoundary, element: Element): boolean {
  if (boundary instanceof Document) {
    return boundary.documentElement.contains(element);
  }

  if (boundary instanceof Element) {
    return boundary === element || boundary.contains(element);
  }

  return boundary.contains(element);
}

function ancestorDistance(element: Element, ancestor: Element): number {
  let current: Element | null = element;
  let depth = 0;

  while (current) {
    if (current === ancestor) {
      return depth;
    }
    current = current.parentElement;
    depth += 1;
  }

  return Number.POSITIVE_INFINITY;
}
