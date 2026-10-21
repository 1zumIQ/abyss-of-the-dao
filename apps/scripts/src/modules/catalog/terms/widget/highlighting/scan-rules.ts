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

export type ScanBoundary = Document | DocumentFragment | Element;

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

const DEFAULT_SKIPPED_TAG_NAMES = [
  'a',
  'button',
  'code',
  'daoyuan-applause',
  'input',
  'kbd',
  'noscript',
  'option',
  'pre',
  'samp',
  'script',
  'select',
  'style',
  'textarea',
] as const;
const DEFAULT_SKIPPED_TAG_NAME_SET = new Set<string>(DEFAULT_SKIPPED_TAG_NAMES);
const TERM_IGNORE_ATTRIBUTE = 'data-daoyuan-term-ignore';
const ARIA_HIDDEN_ATTRIBUTE = 'aria-hidden';
const CONTENTEDITABLE_ATTRIBUTE = 'contenteditable';
const DEFAULT_SKIPPED_ATTRIBUTE_SELECTOR = [
  `[${TERM_IGNORE_ATTRIBUTE}]`,
  `[${ARIA_HIDDEN_ATTRIBUTE}="true"]`,
  `[${CONTENTEDITABLE_ATTRIBUTE}]:not([${CONTENTEDITABLE_ATTRIBUTE}="false"])`,
].join(', ');
const DEFAULT_SKIPPED_TAG_PREFIX = 'dao-';
const DEFAULT_SKIP_POLICY_SIGNATURES = [
  {
    mode: 'closest-ancestor',
    matchType: 'selector',
    matchValue: DEFAULT_SKIPPED_TAG_NAMES.join(', '),
  },
  {
    mode: 'closest-ancestor',
    matchType: 'selector',
    matchValue: DEFAULT_SKIPPED_ATTRIBUTE_SELECTOR,
  },
  {
    mode: 'closest-ancestor',
    matchType: 'tag-prefix',
    matchValue: DEFAULT_SKIPPED_TAG_PREFIX,
  },
] as const;

export const DEFAULT_AUTO_INSTALL_SCAN_RULES: ScanRules = {
  roots: [
    {
      match: { type: 'selector', value: '#chat > .mes .mes_text' },
      eligibility: 'tavern-assistant-message',
    },
  ],
  skip: [
    {
      match: {
        type: DEFAULT_SKIP_POLICY_SIGNATURES[0].matchType,
        value: DEFAULT_SKIP_POLICY_SIGNATURES[0].matchValue,
      },
      mode: DEFAULT_SKIP_POLICY_SIGNATURES[0].mode,
    },
    {
      match: {
        type: DEFAULT_SKIP_POLICY_SIGNATURES[1].matchType,
        value: DEFAULT_SKIP_POLICY_SIGNATURES[1].matchValue,
      },
      mode: DEFAULT_SKIP_POLICY_SIGNATURES[1].mode,
    },
    {
      match: {
        type: DEFAULT_SKIP_POLICY_SIGNATURES[2].matchType,
        value: DEFAULT_SKIP_POLICY_SIGNATURES[2].matchValue,
      },
      mode: DEFAULT_SKIP_POLICY_SIGNATURES[2].mode,
    },
  ],
};

/**
 * Whether a caller is using the exact built-in skip contract. Specialized
 * traversal strategies may only bypass generic selector matching under this
 * policy; custom rules always retain the general compiled path.
 */
export function usesDefaultAutoInstallSkipPolicy(
  skip: readonly ScanSkipRule[],
): boolean {
  const expected = DEFAULT_SKIP_POLICY_SIGNATURES;
  if (skip.length !== expected.length) {
    return false;
  }
  return skip.every((rule, index) => {
    const target = expected[index];
    return rule.mode === target.mode
      && rule.match.type === target.matchType
      && rule.match.value === target.matchValue;
  });
}

/**
 * Selector-free equivalent of the built-in skip rules for one element.
 * Kept beside the declarative rules so optimized walkers cannot silently drift
 * from the public scan contract.
 */
export function matchesDefaultAutoInstallSkip(element: Element): boolean {
  const tagName = element.tagName.toLowerCase();
  if (DEFAULT_SKIPPED_TAG_NAME_SET.has(tagName)
    || tagName.startsWith(DEFAULT_SKIPPED_TAG_PREFIX)) {
    return true;
  }
  if (element.hasAttribute(TERM_IGNORE_ATTRIBUTE)
    || element.getAttribute(ARIA_HIDDEN_ATTRIBUTE) === 'true') {
    return true;
  }
  return element.hasAttribute(CONTENTEDITABLE_ATTRIBUTE)
    && element.getAttribute(CONTENTEDITABLE_ATTRIBUTE) !== 'false';
}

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
        if (!matched || !scanBoundaryContains(boundary, matched)) {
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

export function scanBoundaryContains(boundary: ScanBoundary, element: Element): boolean {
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
