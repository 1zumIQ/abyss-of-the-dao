// src/widget/dom-scanner.ts
var PROCESSED_ATTRIBUTE = "data-daoyuan-term-processed";
var FILTER_ACCEPT = 1;
var FILTER_REJECT = 2;
var SHOW_TEXT = 4;
var DEFAULT_MAX_MATCHES_PER_ROOT = 100;
var DEFAULT_MAX_TEXT_NODES_PER_ROOT = 500;
var DEFAULT_MAX_TEXT_CHARACTERS_PER_ROOT = 1e5;
var SKIPPED_TAGS = /* @__PURE__ */ new Set([
  "a",
  "button",
  "code",
  "input",
  "kbd",
  "noscript",
  "option",
  "pre",
  "samp",
  "script",
  "select",
  "style",
  "textarea"
]);
function scanElementForTerms(root, matcher, options) {
  if (root.getAttribute(PROCESSED_ATTRIBUTE) === "true") {
    return { replacementCount: 0 };
  }
  const maxMatchesPerRoot = normalizeNonNegativeLimit(options?.maxMatchesPerRoot, DEFAULT_MAX_MATCHES_PER_ROOT);
  const maxTextNodesPerRoot = normalizeNonNegativeLimit(
    options?.maxTextNodesPerRoot,
    DEFAULT_MAX_TEXT_NODES_PER_ROOT
  );
  const maxTextCharactersPerRoot = normalizeNonNegativeLimit(
    options?.maxTextCharactersPerRoot,
    DEFAULT_MAX_TEXT_CHARACTERS_PER_ROOT
  );
  if (maxMatchesPerRoot <= 0 || maxTextNodesPerRoot <= 0 || maxTextCharactersPerRoot <= 0 || isInSkippedRegion(root)) {
    return { replacementCount: 0 };
  }
  let replacementCount = 0;
  let textNodeCount = 0;
  let textCharacterCount = 0;
  const textNodes = createTextNodeWalker(root);
  let textNode = textNodes.nextNode();
  while (textNode && textNodeCount < maxTextNodesPerRoot && textCharacterCount < maxTextCharactersPerRoot) {
    const remainingMatches = maxMatchesPerRoot - replacementCount;
    if (remainingMatches <= 0) {
      break;
    }
    textNodeCount += 1;
    const text = textNode.nodeValue ?? "";
    const remainingCharacters = maxTextCharactersPerRoot - textCharacterCount;
    const searchableText = text.length > remainingCharacters ? text.slice(0, remainingCharacters) : text;
    textCharacterCount += searchableText.length;
    const matches = matcher.findMatches(searchableText, { maxMatches: remainingMatches });
    if (matches.length === 0) {
      textNode = textNodes.nextNode();
      continue;
    }
    const nextTextNode = textNodes.nextNode();
    replaceTextNode(textNode, matches);
    replacementCount += matches.length;
    textNode = nextTextNode;
  }
  if (replacementCount > 0) {
    root.setAttribute(PROCESSED_ATTRIBUTE, "true");
  }
  return { replacementCount };
}
function createTextNodeWalker(root) {
  const ownerDocument = root.ownerDocument;
  return ownerDocument.createTreeWalker(root, SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue?.trim() || !node.parentElement) {
        return FILTER_REJECT;
      }
      return hasSkippedAncestor(node.parentElement, root) || isInEditableRegion(node.parentElement, root) ? FILTER_REJECT : FILTER_ACCEPT;
    }
  });
}
function hasSkippedAncestor(element, root) {
  let current = element;
  while (current) {
    if (shouldSkipElement(current)) {
      return true;
    }
    if (current === root) {
      return false;
    }
    current = current.parentElement;
  }
  return false;
}
function shouldSkipElement(element) {
  const tagName = element.tagName.toLowerCase();
  return tagName.startsWith("dao-") || SKIPPED_TAGS.has(tagName) || element.hasAttribute("data-daoyuan-term-ignore") || element.getAttribute("aria-hidden") === "true";
}
function isInSkippedRegion(element) {
  let current = element;
  while (current) {
    if (shouldSkipElement(current)) {
      return true;
    }
    current = current.parentElement;
  }
  return isInEditableRegion(element);
}
function isInEditableRegion(element, boundary) {
  let current = element;
  while (current) {
    if (current.hasAttribute("contenteditable")) {
      return current.getAttribute("contenteditable")?.trim().toLowerCase() !== "false";
    }
    if (boundary && current === boundary) {
      return false;
    }
    current = current.parentElement;
  }
  return false;
}
function replaceTextNode(textNode, matches) {
  const ownerDocument = textNode.ownerDocument;
  const text = textNode.nodeValue ?? "";
  const fragment = ownerDocument.createDocumentFragment();
  let cursor = 0;
  for (const match of matches) {
    if (match.start < cursor) {
      continue;
    }
    if (match.start > cursor) {
      fragment.append(ownerDocument.createTextNode(text.slice(cursor, match.start)));
    }
    const termElement = ownerDocument.createElement("dao-term");
    termElement.setAttribute("data-term-id", match.recordId);
    termElement.textContent = text.slice(match.start, match.end);
    fragment.append(termElement);
    cursor = match.end;
  }
  if (cursor < text.length) {
    fragment.append(ownerDocument.createTextNode(text.slice(cursor)));
  }
  textNode.parentNode?.replaceChild(fragment, textNode);
}
function normalizeNonNegativeLimit(value, fallback) {
  if (value === void 0) {
    return fallback;
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? Number.POSITIVE_INFINITY : 0;
  }
  return Math.max(0, Math.trunc(value));
}

// src/widget/term-matcher.ts
function createTermMatcher(index) {
  const recordsById = normalizeRecords(index.records);
  const candidatesByTerm = buildCandidatesByTerm(recordsById);
  const terms = Array.from(candidatesByTerm.keys()).sort(compareTermsForRegex);
  const matcherRegex = terms.length > 0 ? new RegExp(`(?=(${terms.map(escapeRegExp).join("|")}))`, "y") : null;
  return {
    findMatches(text, options) {
      const maxMatches = normalizeMaxMatches(options?.maxMatches);
      if (!matcherRegex || maxMatches <= 0 || text.length === 0) {
        return [];
      }
      return collectAcceptedMatches(text, matcherRegex, candidatesByTerm, maxMatches);
    },
    getRecord(recordId) {
      return recordsById.get(recordId);
    }
  };
}
function normalizeRecords(records) {
  const recordsById = /* @__PURE__ */ new Map();
  for (const record of records) {
    const existing = recordsById.get(record.id);
    if (!existing) {
      recordsById.set(record.id, {
        ...record,
        terms: normalizeTerms(record.terms)
      });
      continue;
    }
    existing.terms = normalizeTerms([...existing.terms, ...record.terms]);
  }
  return recordsById;
}
function normalizeTerms(terms) {
  return Array.from(new Set(terms.map((term) => term.trim()).filter(Boolean)));
}
function buildCandidatesByTerm(recordsById) {
  const candidatesByTerm = /* @__PURE__ */ new Map();
  for (const record of recordsById.values()) {
    for (const term of record.terms) {
      const candidate = {
        term,
        recordId: record.id,
        record
      };
      const current = candidatesByTerm.get(term);
      if (!current || compareCandidate(candidate, current) < 0) {
        candidatesByTerm.set(term, candidate);
      }
    }
  }
  return candidatesByTerm;
}
function collectAcceptedMatches(text, matcherRegex, candidatesByTerm, maxMatches) {
  const acceptedMatches = [];
  let bestMatch;
  for (let position = 0; position < text.length; position += 1) {
    if (bestMatch && position >= bestMatch.end) {
      acceptedMatches.push(bestMatch);
      bestMatch = void 0;
      if (acceptedMatches.length >= maxMatches) {
        return acceptedMatches;
      }
    }
    matcherRegex.lastIndex = position;
    const match = matcherRegex.exec(text);
    if (!match) {
      continue;
    }
    const matchedTerm = match[1];
    const candidate = candidatesByTerm.get(matchedTerm);
    if (candidate) {
      const termMatch = {
        start: position,
        end: position + matchedTerm.length,
        text: matchedTerm,
        recordId: candidate.recordId,
        record: candidate.record
      };
      if (!bestMatch || compareMatchesForOverlap(termMatch, bestMatch) < 0) {
        bestMatch = termMatch;
      }
    }
  }
  if (bestMatch && acceptedMatches.length < maxMatches) {
    acceptedMatches.push(bestMatch);
  }
  return acceptedMatches;
}
function compareMatchesForOverlap(a, b) {
  const lengthDelta = matchLength(b) - matchLength(a);
  if (lengthDelta !== 0) {
    return lengthDelta;
  }
  return a.start - b.start;
}
function matchLength(match) {
  return match.end - match.start;
}
function compareCandidate(a, b) {
  const priorityDelta = priorityValue(a.record.priority) - priorityValue(b.record.priority);
  if (priorityDelta !== 0) {
    return priorityDelta;
  }
  const kindDelta = kindRank(a.record.kind) - kindRank(b.record.kind);
  if (kindDelta !== 0) {
    return kindDelta;
  }
  return a.record.id.localeCompare(b.record.id);
}
function priorityValue(priority) {
  return priority ?? Number.POSITIVE_INFINITY;
}
function normalizeMaxMatches(maxMatches) {
  if (maxMatches === void 0) {
    return Number.POSITIVE_INFINITY;
  }
  if (!Number.isFinite(maxMatches)) {
    return maxMatches > 0 ? Number.POSITIVE_INFINITY : 0;
  }
  return Math.max(0, Math.trunc(maxMatches));
}
function kindRank(kind) {
  return kind === "character" ? 0 : 1;
}
function compareTermsForRegex(a, b) {
  const lengthDelta = b.length - a.length;
  if (lengthDelta !== 0) {
    return lengthDelta;
  }
  return a.localeCompare(b);
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// src/widget/daoyuan-term-widget.ts
var DEFAULT_VERSION = "v52";
var AUTO_INSTALL_VERSION = "latest";
var DEFAULT_TAVERN_MESSAGE_SELECTOR = '#chat > .mes:not([is_user="true"]):not([is_system="true"]) .mes_text';
var STATE_KEY = "__DaoYuanTermWidgetState__";
var TAVERN_BRIDGE_KEY = "__DaoYuanTermWidgetTavernBridge__";
var PROCESSED_ATTRIBUTE2 = "data-daoyuan-term-processed";
var TERM_ID_ATTRIBUTE = "data-term-id";
var TERM_KIND_ATTRIBUTE = "data-term-kind";
var REGISTRY_KEY_ATTRIBUTE = "data-dao-registry-key";
var WIDGET_ID_ATTRIBUTE = "data-dao-widget-id";
var FRAME_LOAD_TIMEOUT_MS = 12e3;
var EMBED_MESSAGE_SOURCE = "daoyuan-embed";
var EMBED_PREFETCH_ATTRIBUTE = "data-dao-embed-prefetch";
var EMBED_PREFETCH_FALLBACK_DELAY_MS = 250;
var EMBED_PREFETCH_IDLE_TIMEOUT_MS = 1500;
var state = getWidgetState();
var instances = state.instances;
var recordRegistry = state.recordRegistry;
var prefetchedEmbedHrefs = /* @__PURE__ */ new Set();
var DaoTermElement = class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.addEventListener("click", this.handleClick);
  }
  connectedCallback() {
    this.render();
  }
  focus(options) {
    const button = this.shadowRoot?.querySelector("button");
    if (button) {
      button.focus(options);
      return;
    }
    super.focus(options);
  }
  handleClick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    openTermPopover(this);
  };
  render() {
    if (!this.shadowRoot) {
      return;
    }
    const label = escapeHtml(this.textContent ?? "");
    this.shadowRoot.innerHTML = `<style>
        :host {
          --dao-term-character-color: var(--gold-bright, #e4c878);
          --dao-term-character-decoration: rgba(228, 200, 120, 0.4);
          --dao-term-character-decoration-hover: rgba(228, 200, 120, 0.8);
          --dao-term-character-focus: var(--ring, rgba(228, 200, 120, 0.5));
          --dao-term-lore-color: #9ed8cf;
          --dao-term-lore-decoration: rgba(121, 205, 193, 0.48);
          --dao-term-lore-decoration-hover: rgba(158, 216, 207, 0.86);
          --dao-term-color: var(--dao-term-lore-color);
          --dao-term-decoration-color: var(--dao-term-lore-decoration);
          --dao-term-decoration-style: dotted;
          --dao-term-focus: rgba(121, 205, 193, 0.6);
          --dao-term-hover-bg: rgba(121, 205, 193, 0.1);
          --dao-term-hover-color: #c4eee7;
          --dao-term-hover-decoration-color: var(--dao-term-lore-decoration-hover);
          --dao-term-font: inherit;
          display: inline;
          font: var(--dao-term-font);
        }

        :host([data-term-kind="character"]) {
          --dao-term-color: var(--dao-term-character-color);
          --dao-term-decoration-color: var(--dao-term-character-decoration);
          --dao-term-decoration-style: solid;
          --dao-term-focus: var(--dao-term-character-focus);
          --dao-term-hover-bg: rgba(228, 200, 120, 0.08);
          --dao-term-hover-color: #f0d891;
          --dao-term-hover-decoration-color: var(--dao-term-character-decoration-hover);
        }

        :host([data-term-kind="lore"]) {
          --dao-term-color: var(--dao-term-lore-color);
          --dao-term-decoration-color: var(--dao-term-lore-decoration);
          --dao-term-decoration-style: dotted;
          --dao-term-focus: rgba(121, 205, 193, 0.6);
          --dao-term-hover-bg: rgba(121, 205, 193, 0.1);
          --dao-term-hover-color: #c4eee7;
          --dao-term-hover-decoration-color: var(--dao-term-lore-decoration-hover);
        }

        button {
          all: unset;
          border-radius: 0.125rem;
          color: var(--dao-term-color);
          cursor: pointer;
          display: inline;
          font: inherit;
          line-height: inherit;
          text-decoration: underline;
          text-decoration-color: var(--dao-term-decoration-color);
          text-decoration-style: var(--dao-term-decoration-style);
          text-decoration-thickness: 0.0625rem;
          text-underline-offset: 0.125rem;
          transition: color 140ms ease, background-color 140ms ease, text-decoration-color 140ms ease;
        }

        button:hover {
          background-color: var(--dao-term-hover-bg);
          color: var(--dao-term-hover-color);
          text-decoration-color: var(--dao-term-hover-decoration-color);
        }

        button:focus-visible {
          outline: 0.125rem solid var(--dao-term-focus);
          outline-offset: 0.0625rem;
        }
      </style><button type="button" aria-haspopup="dialog">${label}</button>`;
  }
};
var DaoTermPopoverElement = class extends HTMLElement {
  registeredRecord;
  anchor;
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }
  connectedCallback() {
    this.render();
    this.ownerDocument.addEventListener("pointerdown", this.handleOutsidePointerDown, true);
    this.ownerDocument.addEventListener("keydown", this.handleKeyDown);
    this.ownerDocument.defaultView?.addEventListener("resize", this.handleViewportChange);
    this.ownerDocument.defaultView?.addEventListener("scroll", this.handleViewportChange, true);
    if (this.anchor) {
      positionPopover(this, this.anchor);
    }
    this.scheduleEmbedPrefetch();
  }
  disconnectedCallback() {
    this.ownerDocument.removeEventListener("pointerdown", this.handleOutsidePointerDown, true);
    this.ownerDocument.removeEventListener("keydown", this.handleKeyDown);
    this.ownerDocument.defaultView?.removeEventListener("resize", this.handleViewportChange);
    this.ownerDocument.defaultView?.removeEventListener("scroll", this.handleViewportChange, true);
  }
  setRecord(record, anchor) {
    this.registeredRecord = record;
    this.anchor = anchor instanceof HTMLElement ? anchor : void 0;
    this.render();
    if (this.isConnected) {
      this.scheduleEmbedPrefetch();
    }
  }
  handleOutsidePointerDown = (event) => {
    if (!event.composedPath().includes(this)) {
      this.close();
    }
  };
  handleKeyDown = (event) => {
    if (event.key === "Escape") {
      this.close();
    }
  };
  handleViewportChange = () => {
    if (this.anchor) {
      positionPopover(this, this.anchor);
    }
  };
  handleOpenEmbed = () => {
    if (!this.registeredRecord?.safeEmbedHref) {
      return;
    }
    const frame = this.ownerDocument.createElement("dao-modal-frame");
    frame.setAttribute("src", this.registeredRecord.safeEmbedHref);
    if (this.registeredRecord.safeHref) {
      frame.setAttribute("fallback-href", this.registeredRecord.safeHref);
    }
    frame.setReturnFocusElement(this.anchor);
    copyOwnershipAttributes(this, frame);
    this.ownerDocument.body.append(frame);
    this.remove();
  };
  scheduleEmbedPrefetch() {
    if (this.registeredRecord?.safeEmbedHref) {
      scheduleEmbedDocumentPrefetch(this.ownerDocument, this.registeredRecord.safeEmbedHref);
    }
  }
  close() {
    this.remove();
    if (this.anchor?.isConnected) {
      this.anchor.focus({ preventScroll: true });
    }
  }
  render() {
    if (!this.shadowRoot || !this.registeredRecord) {
      return;
    }
    const { record } = this.registeredRecord;
    const summary = record.summary?.trim() ? `<p class="summary">${escapeHtml(record.summary.trim())}</p>` : "";
    const kindLabel = kindLabelForRecord(record);
    const embedButton = this.registeredRecord.safeEmbedHref ? '<button class="action-button action-button--embed" type="button" data-open-embed aria-label="\u7AA5\u63A2\u5929\u9053">\u7AA5\u63A2\u5929\u9053</button>' : "";
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          --dao-popover-bg: rgba(18, 20, 15, 0.98);
          --dao-popover-bg-solid: rgb(18, 20, 15);
          --dao-popover-border: rgba(242, 234, 216, 0.18);
          --dao-popover-border-strong: rgba(228, 200, 120, 0.36);
          --dao-popover-border-soft: rgba(242, 234, 216, 0.14);
          --dao-popover-button-bg: rgba(18, 20, 15, 0.72);
          --dao-popover-button-bg-hover: rgba(31, 31, 22, 0.9);
          --dao-popover-text: #f2ead8;
          --dao-popover-muted: #aaa08c;
          --dao-popover-gold: #e4c878;
          --dao-popover-jade: #85ad95;
          --dao-popover-arrow-inline: 1.5rem;
          box-sizing: border-box;
          color: var(--dao-popover-text);
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inline-size: min(calc(100dvw - 1.5rem), 17.5rem);
          max-inline-size: min(calc(100dvw - 1.5rem), 17.5rem);
          position: fixed;
          z-index: 2147483646;
        }

        .popover-shell {
          isolation: isolate;
          position: relative;
        }

        .popover-shell::before {
          background: var(--dao-popover-bg-solid);
          block-size: 0.625rem;
          border: 0.0625rem solid var(--dao-popover-border);
          box-sizing: border-box;
          content: "";
          inline-size: 0.625rem;
          inset-inline-start: var(--dao-popover-arrow-inline);
          position: absolute;
          transform: translateX(-50%) rotate(45deg);
          z-index: 0;
        }

        :host([data-placement="bottom"]) .popover-shell::before {
          border-block-end: 0;
          border-inline-end: 0;
          inset-block-start: -0.3125rem;
        }

        :host([data-placement="top"]) .popover-shell::before {
          border-block-start: 0;
          border-inline-start: 0;
          inset-block-end: -0.3125rem;
        }

        .card {
          background: var(--dao-popover-bg);
          border: 0.0625rem solid var(--dao-popover-border);
          border-radius: 0.5rem;
          box-shadow:
            0 0.875rem 2rem rgba(6, 7, 4, 0.36),
            0 0.25rem 0.75rem rgba(6, 7, 4, 0.24),
            inset 0 0 0 0.0625rem rgba(242, 234, 216, 0.055);
          box-sizing: border-box;
          max-block-size: min(52dvh, 16rem);
          overflow: auto;
          padding: 0.5625rem;
          position: relative;
          scrollbar-width: thin;
          z-index: 1;
        }

        .header {
          align-items: center;
          display: flex;
          gap: 0.5rem;
          justify-content: space-between;
        }

        .identity {
          align-items: baseline;
          display: flex;
          flex: 1 1 auto;
          gap: 0.375rem;
          min-inline-size: 0;
        }

        .kind {
          background: rgba(200, 164, 90, 0.12);
          border: 0.0625rem solid rgba(228, 200, 120, 0.2);
          border-radius: 999rem;
          color: var(--dao-popover-gold);
          flex: 0 0 auto;
          font-size: 0.6875rem;
          font-weight: 700;
          line-height: 1.2;
          padding-block: 0.125rem;
          padding-inline: 0.375rem;
        }

        .title {
          color: var(--dao-popover-text);
          flex: 1 1 auto;
          font-size: 0.875rem;
          font-weight: 700;
          line-height: 1.3;
          margin: 0;
          min-inline-size: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .summary {
          color: var(--dao-popover-muted);
          font-size: 0.8125rem;
          line-height: 1.45;
          margin: 0.375rem 0 0;
        }

        .actions {
          align-items: center;
          display: flex;
          flex: 0 0 auto;
          gap: 0.375rem;
        }

        .action-button {
          align-items: center;
          background: var(--dao-popover-button-bg);
          border: 0.0625rem solid rgba(228, 200, 120, 0.44);
          border-radius: 0.3125rem;
          box-sizing: border-box;
          color: var(--dao-popover-gold);
          cursor: pointer;
          display: inline-flex;
          font-family: inherit;
          font-size: 0.6875rem;
          font-weight: 700;
          block-size: 1.375rem;
          inline-size: auto;
          justify-content: center;
          letter-spacing: 0;
          line-height: 1;
          margin: 0;
          min-inline-size: 0;
          padding-block: 0;
          padding-inline: 0.375rem;
          text-decoration: none;
          transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 140ms ease;
          white-space: nowrap;
        }

        .action-button:hover {
          background: var(--dao-popover-button-bg-hover);
          border-color: rgba(228, 200, 120, 0.68);
          color: #f8e8aa;
        }

        .action-button:active {
          transform: translateY(0.0625rem) scale(0.98);
        }

        .action-button:focus-visible {
          outline: 0.125rem solid rgba(228, 200, 120, 0.72);
          outline-offset: 0.125rem;
        }
      </style>
      <div class="popover-shell">
        <article class="card" role="dialog" aria-label="${escapeHtml(record.title)}">
          <div class="header">
            <div class="identity">
              <h2 class="title">${escapeHtml(record.title)}</h2>
              <span class="kind" data-kind-badge>${escapeHtml(kindLabel)}</span>
            </div>
            <div class="actions">
              ${embedButton}
            </div>
          </div>
          ${summary}
        </article>
      </div>
    `;
    this.shadowRoot.querySelector("[data-open-embed]")?.addEventListener("click", this.handleOpenEmbed);
  }
};
var DaoModalFrameElement = class extends HTMLElement {
  static get observedAttributes() {
    return ["src", "fallback-href"];
  }
  returnFocusElement;
  frameLoadTimeoutId;
  iframeFailed = false;
  focusRestored = false;
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }
  connectedCallback() {
    this.render();
    this.ownerDocument.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("message", this.handleMessage);
    this.focusFrame();
  }
  disconnectedCallback() {
    this.ownerDocument.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("message", this.handleMessage);
    this.clearFrameLoadTimeout();
    this.restoreFocus();
  }
  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) {
      return;
    }
    if (name === "src") {
      this.iframeFailed = false;
    }
    this.render();
  }
  setReturnFocusElement(element) {
    this.returnFocusElement = element;
  }
  handleKeyDown = (event) => {
    if (event.key === "Escape") {
      this.requestClose();
    }
  };
  handleMessage = (event) => {
    const sourceOrigin = originForUrl(sanitizeHttpUrl(this.src) ?? "");
    const frameWindow = this.shadowRoot?.querySelector("iframe")?.contentWindow;
    if (event.origin !== sourceOrigin || event.source !== frameWindow) {
      return;
    }
    if (isEmbedCloseMessage(event.data)) {
      this.closeModal();
    }
  };
  handleFrameLoad = () => {
    this.clearFrameLoadTimeout();
    this.postEmbedMessage("focus-request");
  };
  handleFrameError = () => {
    this.showFallback();
  };
  get src() {
    return this.getAttribute("src") ?? "";
  }
  get fallbackHref() {
    return this.getAttribute("fallback-href") ?? "";
  }
  requestClose() {
    this.postEmbedMessage("close-request");
    this.closeModal();
  }
  closeModal() {
    if (this.isConnected) {
      this.remove();
    } else {
      this.restoreFocus();
    }
  }
  focusFrame() {
    this.shadowRoot?.querySelector("iframe")?.focus({ preventScroll: true });
  }
  postEmbedMessage(type) {
    const targetOrigin = originForUrl(sanitizeHttpUrl(this.src) ?? "");
    const frameWindow = this.shadowRoot?.querySelector("iframe")?.contentWindow;
    if (!targetOrigin || !frameWindow) {
      return;
    }
    frameWindow.postMessage({ source: EMBED_MESSAGE_SOURCE, version: 1, type }, targetOrigin);
  }
  showFallback = () => {
    if (this.iframeFailed) {
      return;
    }
    this.iframeFailed = true;
    this.clearFrameLoadTimeout();
    this.render();
  };
  scheduleFrameLoadTimeout() {
    this.clearFrameLoadTimeout();
    const view = this.ownerDocument.defaultView;
    if (!view || !this.isConnected) {
      return;
    }
    this.frameLoadTimeoutId = view.setTimeout(this.showFallback, FRAME_LOAD_TIMEOUT_MS);
  }
  clearFrameLoadTimeout() {
    if (this.frameLoadTimeoutId === void 0) {
      return;
    }
    this.ownerDocument.defaultView?.clearTimeout(this.frameLoadTimeoutId);
    this.frameLoadTimeoutId = void 0;
  }
  restoreFocus() {
    if (this.focusRestored) {
      return;
    }
    this.focusRestored = true;
    if (this.returnFocusElement?.isConnected) {
      this.returnFocusElement.focus({ preventScroll: true });
    }
  }
  render() {
    if (!this.shadowRoot) {
      return;
    }
    const src = sanitizeHttpUrl(this.src);
    const fallbackHref = safeFallbackHref(this.fallbackHref, src);
    const frameMarkup = src ? `<iframe title="DaoYuan embed" src="${escapeHtml(src)}" allow="clipboard-write; fullscreen; web-share"></iframe>` : "";
    const fallbackLink = fallbackHref ? `<a href="${escapeHtml(fallbackHref)}" target="_blank" rel="noopener noreferrer">Open full page</a>` : "";
    const fallbackMarkup = this.iframeFailed ? `<div class="fallback" data-frame-fallback role="status">
          <p class="fallback__title">Embed could not load</p>
          <p class="fallback__text">Open the full page instead.</p>
          ${fallbackLink}
        </div>` : "";
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          color: #f2ead8;
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inset: 0;
          position: fixed;
          z-index: 2147483647;
        }

        .overlay {
          background: transparent;
          box-sizing: border-box;
          display: block;
          inset: 0;
          padding: 0;
          position: fixed;
        }

        .frame {
          background: transparent;
          border: 0;
          border-radius: 0;
          box-sizing: border-box;
          display: grid;
          grid-template-rows: 1fr;
          inline-size: 100dvw;
          block-size: 100dvh;
          overflow: hidden;
          position: relative;
        }

        iframe {
          background: transparent;
          border: 0;
          block-size: 100%;
          grid-area: 1 / 1;
          inline-size: 100%;
        }

        .fallback {
          align-self: center;
          box-sizing: border-box;
          color: #aaa08c;
          grid-area: 1 / 1;
          justify-self: center;
          max-inline-size: 28rem;
          padding: 1.25rem;
          text-align: center;
        }

        .fallback__title {
          color: #f2ead8;
          font-size: 1rem;
          font-weight: 700;
          margin: 0;
        }

        .fallback__text {
          font-size: 0.875rem;
          line-height: 1.5;
          margin-block: 0.5rem 1rem;
        }

        .fallback a {
          border: 0.0625rem solid rgba(228, 200, 120, 0.28);
          border-radius: 0.375rem;
          color: #e4c878;
          display: inline-flex;
          font-size: 0.875rem;
          padding-block: 0.5rem;
          padding-inline: 0.75rem;
          text-decoration: none;
        }

        .fallback a:focus-visible {
          outline: 0.125rem solid rgba(228, 200, 120, 0.72);
          outline-offset: 0.125rem;
        }
      </style>
      <div class="overlay">
        <section class="frame" role="dialog" aria-modal="true" aria-label="DaoYuan embed">
          ${this.iframeFailed ? fallbackMarkup : frameMarkup}
        </section>
      </div>
    `;
    const iframe = this.shadowRoot.querySelector("iframe");
    if (iframe) {
      iframe.addEventListener("load", this.handleFrameLoad);
      iframe.addEventListener("error", this.handleFrameError);
      this.scheduleFrameLoadTimeout();
    } else {
      this.clearFrameLoadTimeout();
    }
  }
};
var DaoTermWidgetElement = class extends HTMLElement {
};
async function install(options = {}) {
  if (!supportsWidgetRuntime()) {
    throw new Error("DaoYuanTermWidget is not supported in this browser.");
  }
  defineElements();
  const version = options.version ?? DEFAULT_VERSION;
  const hasExplicitOrigin = Boolean(options.origin);
  const origin = normalizeOrigin(options.origin ?? new URL(import.meta.url).origin);
  const indexVersion = version === AUTO_INSTALL_VERSION ? AUTO_INSTALL_VERSION : version;
  const indexUrl = options.indexUrl ?? defaultTermIndexUrl(indexVersion, origin, hasExplicitOrigin);
  const root = normalizeRoot(options.root);
  validateSelector(root, options.messageSelector);
  const scanContext = {
    root,
    selector: options.messageSelector,
    target: options.target ?? "selector",
    tavernBridge: options.tavernBridge ?? resolveTavernBridge()
  };
  let index;
  try {
    index = await loadTermIndex(indexUrl);
  } catch (error) {
    if (options.debug) {
      console.warn("DaoYuanTermWidget failed to load term index.", error);
    }
    throw error;
  }
  const id = `dao-widget-${state.nextInstanceId += 1}`;
  const appOrigin = normalizeOrigin(index.appOrigin ?? index.canonicalOrigin);
  const allowedOrigins = allowedRecordOrigins(origin, index.canonicalOrigin, appOrigin, index.assetOrigin);
  const registryKeys = registerRecords(
    id,
    index.records,
    allowedOrigins,
    origin,
    index.canonicalOrigin,
    appOrigin
  );
  const matcher = createTermMatcher(index);
  let scanScheduled = false;
  const pendingScanRoots = /* @__PURE__ */ new Set();
  const instanceRef = {};
  const observerOptions = {
    childList: true,
    characterData: true,
    subtree: true
  };
  const refresh = () => {
    const currentInstance = instanceRef.current;
    if (!currentInstance || currentInstance.disposed || !instances.has(id)) {
      return;
    }
    runScan(currentInstance);
  };
  const runScan = (currentInstance, scanRoots) => {
    observer.disconnect();
    try {
      if (scanRoots) {
        scanElements(scanRoots, matcher, options.maxMatchesPerRoot, id);
      } else {
        scanRoot(root, matcher, scanContext, options.maxMatchesPerRoot, id);
      }
    } finally {
      observer.takeRecords();
      if (!currentInstance.disposed && instances.has(id)) {
        observer.observe(root, observerOptions);
      }
    }
  };
  const scheduleRefresh = (scanRoots) => {
    for (const scanRoot2 of scanRoots) {
      pendingScanRoots.add(scanRoot2);
    }
    if (pendingScanRoots.size === 0) {
      return;
    }
    if (scanScheduled) {
      return;
    }
    scanScheduled = true;
    queueMicrotask(() => {
      scanScheduled = false;
      const currentInstance = instanceRef.current;
      if (currentInstance && !currentInstance.disposed && instances.has(id)) {
        const scanRoots2 = Array.from(pendingScanRoots);
        pendingScanRoots.clear();
        runScan(currentInstance, scanRoots2);
      } else {
        pendingScanRoots.clear();
      }
    });
  };
  const observer = new MutationObserver((mutationRecords) => {
    const affectedRoots = collectAffectedScanRootsForMutations(root, scanContext, mutationRecords);
    if (affectedRoots.size > 0) {
      scheduleRefresh(affectedRoots);
    }
  });
  const instance = {
    id,
    observer,
    registryKeys,
    eventStops: [],
    root,
    disposed: false,
    refresh,
    uninstall() {
      uninstall(id);
    }
  };
  instanceRef.current = instance;
  try {
    observer.observe(root, observerOptions);
    instances.set(id, instance);
    instance.eventStops.push(...subscribeTavernEvents(scanContext, {
      scanMessageById(messageId) {
        const currentInstance = instanceRef.current;
        if (!currentInstance || currentInstance.disposed || !instances.has(id)) {
          return;
        }
        const messageRoot = findTavernMessageBodyById(scanContext, messageId);
        if (messageRoot) {
          messageRoot.removeAttribute(PROCESSED_ATTRIBUTE2);
          runScan(currentInstance, [messageRoot]);
        }
      },
      refreshVisibleMessages() {
        refresh();
      },
      scanLatestMessage() {
        const currentInstance = instanceRef.current;
        if (!currentInstance || currentInstance.disposed || !instances.has(id)) {
          return;
        }
        const roots = collectScanRoots(root, scanContext);
        const latestRoot = roots.at(-1);
        if (latestRoot) {
          latestRoot.removeAttribute(PROCESSED_ATTRIBUTE2);
          runScan(currentInstance, [latestRoot]);
        }
      }
    }));
    refresh();
  } catch (error) {
    rollbackInstall(instance);
    throw error;
  }
  return {
    id,
    refresh,
    uninstall: instance.uninstall
  };
}
async function autoInstall(options = {}) {
  if (!supportsWidgetRuntime()) {
    return void 0;
  }
  const existingDefault = state.defaultInstanceId ? instances.get(state.defaultInstanceId) : void 0;
  if (existingDefault && !existingDefault.disposed) {
    existingDefault.refresh();
    return existingDefault;
  }
  if (state.defaultInstallPromise) {
    return state.defaultInstallPromise;
  }
  const origin = normalizeOrigin(options.origin ?? new URL(import.meta.url).origin);
  const hasExplicitOrigin = Boolean(options.origin);
  const root = normalizeRoot(options.root);
  if (!hasTavernChatSurface(root) && !options.messageSelector?.trim()) {
    return void 0;
  }
  state.defaultInstallPromise = install({
    ...options,
    root,
    origin,
    version: options.version ?? AUTO_INSTALL_VERSION,
    indexUrl: options.indexUrl ?? defaultTermIndexUrl(AUTO_INSTALL_VERSION, origin, hasExplicitOrigin),
    messageSelector: options.messageSelector ?? DEFAULT_TAVERN_MESSAGE_SELECTOR,
    target: options.target ?? "tavern-assistant-messages",
    tavernBridge: options.tavernBridge ?? resolveTavernBridge()
  }).then((instance) => {
    state.defaultInstanceId = instance.id;
    state.defaultInstallPromise = void 0;
    return instance;
  }).catch((error) => {
    state.defaultInstallPromise = void 0;
    if (options.debug) {
      console.warn("DaoYuanTermWidget auto-install failed.", error);
    }
    return void 0;
  });
  return state.defaultInstallPromise;
}
function uninstall(instanceId) {
  const ids = instanceId ? [instanceId] : Array.from(instances.keys());
  for (const id of ids) {
    const instance = instances.get(id);
    if (!instance) {
      continue;
    }
    instance.disposed = true;
    instance.observer.disconnect();
    for (const stop of instance.eventStops) {
      stop();
    }
    instance.eventStops = [];
    removeTransientElementsForInstance(id);
    unwrapTermElementsForInstance(instance.root, id);
    for (const registryKey2 of instance.registryKeys) {
      recordRegistry.delete(registryKey2);
    }
    instances.delete(id);
    if (state.defaultInstanceId === id) {
      state.defaultInstanceId = void 0;
    }
  }
  if (!instanceId || instances.size === 0) {
    removeTransientElements();
    recordRegistry.clear();
    state.defaultInstanceId = void 0;
    state.defaultInstallPromise = void 0;
  }
}
function defineElements() {
  if (!supportsWidgetRuntime()) {
    return;
  }
  defineElement("dao-term", DaoTermElement);
  defineElement("dao-term-popover", DaoTermPopoverElement);
  defineElement("dao-modal-frame", DaoModalFrameElement);
  defineElement("dao-term-widget", DaoTermWidgetElement);
}
function defineElement(name, constructor) {
  if (!customElements.get(name)) {
    customElements.define(name, constructor);
  }
}
function validateSelector(root, selector) {
  if (!selector?.trim()) {
    return;
  }
  if (root instanceof Element) {
    root.matches(selector);
  }
  root.querySelectorAll(selector);
}
function rollbackInstall(instance) {
  instance.disposed = true;
  instance.observer.disconnect();
  for (const stop of instance.eventStops) {
    stop();
  }
  instance.eventStops = [];
  removeTransientElementsForInstance(instance.id);
  unwrapTermElementsForInstance(instance.root, instance.id);
  for (const registryKey2 of instance.registryKeys) {
    recordRegistry.delete(registryKey2);
  }
  instances.delete(instance.id);
}
async function loadTermIndex(indexUrl) {
  const response = await fetch(indexUrl);
  if (!response.ok) {
    throw new Error(`Failed to load DaoYuan term index: ${response.status}`);
  }
  return await response.json();
}
function scanRoot(root, matcher, scanContext, maxMatchesPerRoot, instanceId) {
  return scanElements(collectScanRoots(root, scanContext), matcher, maxMatchesPerRoot, instanceId);
}
function scanElements(elements, matcher, maxMatchesPerRoot, instanceId) {
  let replacementCount = 0;
  for (const element of elements) {
    const result = scanElementForTerms(element, matcher, { maxMatchesPerRoot });
    replacementCount += result.replacementCount;
    stampTermElements(element, instanceId);
  }
  return replacementCount;
}
function collectScanRoots(root, scanContext) {
  const selector = scanContext.selector;
  if (selector?.trim()) {
    const elements = /* @__PURE__ */ new Set();
    if (root instanceof Element && root.matches(selector)) {
      elements.add(root);
    }
    root.querySelectorAll(selector).forEach((element) => elements.add(element));
    return Array.from(elements).filter((element) => isEligibleScanRoot(element, scanContext));
  }
  if (root instanceof Element) {
    return isEligibleScanRoot(root, scanContext) ? [root] : [];
  }
  if (root instanceof Document) {
    const element = root.body ?? root.documentElement;
    return isEligibleScanRoot(element, scanContext) ? [element] : [];
  }
  return Array.from(root.children).filter((element) => isEligibleScanRoot(element, scanContext));
}
function collectAffectedScanRootsForMutations(root, scanContext, mutationRecords) {
  const roots = /* @__PURE__ */ new Set();
  for (const mutationRecord of mutationRecords) {
    if (isWidgetOwnedMutationRecord(mutationRecord)) {
      continue;
    }
    addAffectedScanRoot(roots, root, scanContext, mutationRecord.target);
    mutationRecord.addedNodes.forEach((node) => {
      addAffectedScanRoot(roots, root, scanContext, node);
      addDescendantScanRoots(roots, root, scanContext, node);
    });
  }
  roots.forEach((element) => element.removeAttribute(PROCESSED_ATTRIBUTE2));
  return roots;
}
function addAffectedScanRoot(roots, root, scanContext, node) {
  const element = node instanceof Element ? node : node.parentElement;
  if (!element || !rootContainsElement(root, element)) {
    return;
  }
  const scanRoot2 = findScanRootForElement(root, scanContext, element);
  if (scanRoot2) {
    roots.add(scanRoot2);
  }
}
function addDescendantScanRoots(roots, root, scanContext, node) {
  const selector = scanContext.selector;
  if (!selector?.trim() || !(node instanceof Element)) {
    return;
  }
  node.querySelectorAll(selector).forEach((element) => {
    if (rootContainsElement(root, element) && isEligibleScanRoot(element, scanContext)) {
      roots.add(element);
    }
  });
}
function isWidgetOwnedMutationRecord(mutationRecord) {
  if (mutationRecord.type !== "childList") {
    return false;
  }
  const changedNodes = [
    ...Array.from(mutationRecord.addedNodes),
    ...Array.from(mutationRecord.removedNodes)
  ];
  return changedNodes.length > 0 && changedNodes.every(isWidgetOwnedNode);
}
function isWidgetOwnedNode(node) {
  if (!(node instanceof Element)) {
    return false;
  }
  const tagName = node.tagName.toLowerCase();
  return tagName === "dao-term-popover" || tagName === "dao-modal-frame" || node.hasAttribute(WIDGET_ID_ATTRIBUTE);
}
function findScanRootForElement(root, scanContext, element) {
  const selector = scanContext.selector;
  if (selector?.trim()) {
    const scanRoot2 = element.matches(selector) ? element : element.closest(selector);
    return scanRoot2 && rootContainsElement(root, scanRoot2) && isEligibleScanRoot(scanRoot2, scanContext) ? scanRoot2 : void 0;
  }
  if (root instanceof Element) {
    return isEligibleScanRoot(root, scanContext) ? root : void 0;
  }
  if (root instanceof Document) {
    const scanRoot2 = root.body ?? root.documentElement;
    return isEligibleScanRoot(scanRoot2, scanContext) ? scanRoot2 : void 0;
  }
  return isEligibleScanRoot(element, scanContext) ? element : void 0;
}
function rootContainsElement(root, element) {
  if (root instanceof Document) {
    return root.documentElement.contains(element);
  }
  if (root instanceof Element) {
    return root === element || root.contains(element);
  }
  return root.contains(element);
}
function isEligibleScanRoot(element, scanContext) {
  if (scanContext.target !== "tavern-assistant-messages") {
    return true;
  }
  const messageElement = findTavernMessageElement(element);
  if (!messageElement) {
    return false;
  }
  const metadataEligibility = getMetadataMessageEligibility(messageElement, scanContext.tavernBridge);
  if (metadataEligibility !== void 0) {
    return metadataEligibility;
  }
  return isDomEligibleTavernMessage(messageElement);
}
function findTavernMessageElement(element) {
  const messageElement = element.closest(".mes");
  return messageElement ?? void 0;
}
function getMetadataMessageEligibility(messageElement, tavernBridge) {
  const messageId = messageIdForElement(messageElement);
  if (messageId === void 0 || typeof tavernBridge?.getChatMessages !== "function") {
    return void 0;
  }
  try {
    const strictMessages = getTavernBridgeMessages(tavernBridge, messageId, {
      role: "assistant",
      hide_state: "unhidden"
    });
    const strictEligibility = getBridgeMessagesEligibility(strictMessages);
    if (strictEligibility !== void 0) {
      return strictEligibility;
    }
    const broadMessages = getTavernBridgeMessages(tavernBridge, messageId, { role: "all" });
    const broadEligibility = getBridgeMessagesEligibility(broadMessages);
    if (broadEligibility !== void 0) {
      return broadEligibility;
    }
    const unfilteredMessages = getTavernBridgeMessages(tavernBridge, messageId);
    const unfilteredEligibility = getBridgeMessagesEligibility(unfilteredMessages);
    if (unfilteredEligibility !== void 0) {
      return unfilteredEligibility;
    }
    return Array.isArray(strictMessages) || Array.isArray(broadMessages) || Array.isArray(unfilteredMessages) ? false : void 0;
  } catch {
    return void 0;
  }
}
function getTavernBridgeMessages(tavernBridge, messageId, options) {
  try {
    const messages = tavernBridge.getChatMessages?.(messageId, options);
    return Array.isArray(messages) ? messages : void 0;
  } catch {
    return void 0;
  }
}
function getBridgeMessagesEligibility(messages) {
  if (!messages || messages.length === 0) {
    return void 0;
  }
  return messages.some((message) => isRecord(message) && message.role === "assistant" && message.is_hidden !== true);
}
function isDomEligibleTavernMessage(messageElement) {
  return !hasTruthyAttribute(messageElement, "is_user") && !hasTruthyAttribute(messageElement, "data-is-user") && !hasTruthyAttribute(messageElement, "is_system") && !hasTruthyAttribute(messageElement, "data-is-system") && !messageElement.hasAttribute("hidden") && messageElement.getAttribute("aria-hidden") !== "true" && !messageElement.classList.contains("displayNone");
}
function hasTruthyAttribute(element, attribute) {
  const value = element.getAttribute(attribute);
  return value === "" || value?.toLowerCase() === "true" || value === "1";
}
function messageIdForElement(element) {
  const rawValue = element.getAttribute("mesid") ?? element.getAttribute("data-message-id") ?? element.getAttribute("data-mesid");
  if (!rawValue) {
    return void 0;
  }
  const messageId = Number.parseInt(rawValue, 10);
  return Number.isFinite(messageId) ? messageId : void 0;
}
function findTavernMessageBodyById(scanContext, messageId) {
  const fromBridge = normalizeDisplayedMessage(scanContext.tavernBridge?.retrieveDisplayedMessage?.(messageId));
  if (fromBridge && rootContainsElement(scanContext.root, fromBridge) && isEligibleScanRoot(fromBridge, scanContext)) {
    return fromBridge;
  }
  const fallback = findTavernMessageBodyByDomId(scanContext.root, messageId);
  return fallback && isEligibleScanRoot(fallback, scanContext) ? fallback : void 0;
}
function findTavernMessageBodyByDomId(root, messageId) {
  const candidates = root instanceof Element && root.matches(".mes") ? [root] : Array.from(root.querySelectorAll(".mes"));
  const message = candidates.find((element) => messageIdForElement(element) === messageId);
  return message?.querySelector(".mes_text") ?? void 0;
}
function normalizeDisplayedMessage(value) {
  if (value instanceof Element) {
    return value;
  }
  if (!value || typeof value !== "object") {
    return void 0;
  }
  const maybeGet = value.get;
  if (typeof maybeGet === "function") {
    const element = maybeGet.call(value, 0);
    return element instanceof Element ? element : void 0;
  }
  const first = value[0];
  return first instanceof Element ? first : void 0;
}
function subscribeTavernEvents(scanContext, handlers) {
  const bridge = scanContext.tavernBridge;
  if (typeof bridge?.eventOn !== "function" || !bridge.tavern_events) {
    return [];
  }
  const stops = [];
  subscribeTavernEvent(stops, bridge, "CHARACTER_MESSAGE_RENDERED", (messageId) => {
    const normalizedId = normalizeMessageIdArg(messageId);
    if (normalizedId !== void 0) {
      handlers.scanMessageById(normalizedId);
    }
  });
  subscribeTavernEvent(stops, bridge, "MESSAGE_UPDATED", (messageId) => {
    const normalizedId = normalizeMessageIdArg(messageId);
    if (normalizedId !== void 0) {
      handlers.scanMessageById(normalizedId);
    }
  });
  subscribeTavernEvent(stops, bridge, "MESSAGE_SWIPED", (messageId) => {
    const normalizedId = normalizeMessageIdArg(messageId);
    if (normalizedId !== void 0) {
      handlers.scanMessageById(normalizedId);
    }
  });
  subscribeTavernEvent(stops, bridge, "MORE_MESSAGES_LOADED", () => {
    handlers.refreshVisibleMessages();
  });
  subscribeTavernEvent(stops, bridge, "STREAM_TOKEN_RECEIVED", () => {
    handlers.scanLatestMessage();
  });
  return stops;
}
function subscribeTavernEvent(stops, bridge, eventKey, listener) {
  const eventName = bridge.tavern_events?.[eventKey];
  if (typeof eventName !== "string") {
    return;
  }
  const result = bridge.eventOn?.(eventName, listener);
  if (result && typeof result.stop === "function") {
    stops.push(() => {
      result.stop?.();
    });
  }
}
function normalizeMessageIdArg(value) {
  if (typeof value !== "number" && typeof value !== "string") {
    return void 0;
  }
  const messageId = typeof value === "number" ? value : Number.parseInt(value, 10);
  return Number.isFinite(messageId) ? messageId : void 0;
}
function hasTavernChatSurface(root) {
  if (root instanceof Element && root.matches("#chat")) {
    return true;
  }
  return Boolean(root.querySelector("#chat"));
}
function unwrapTermElementsForInstance(root, instanceId) {
  const affectedRoots = /* @__PURE__ */ new Set();
  for (const termElement of collectDaoTermElements(root)) {
    if (termElement.getAttribute(WIDGET_ID_ATTRIBUTE) !== instanceId) {
      continue;
    }
    const processedRoot = findClosestProcessedRoot(termElement, root);
    if (processedRoot) {
      affectedRoots.add(processedRoot);
    }
    termElement.replaceWith(termElement.ownerDocument.createTextNode(termElement.textContent ?? ""));
  }
  affectedRoots.forEach((element) => element.removeAttribute(PROCESSED_ATTRIBUTE2));
}
function collectDaoTermElements(root) {
  const termElements = [];
  if (root instanceof Element && root.tagName.toLowerCase() === "dao-term") {
    termElements.push(root);
  }
  root.querySelectorAll("dao-term").forEach((element) => {
    termElements.push(element);
  });
  return termElements;
}
function findClosestProcessedRoot(element, boundary) {
  let current = element.parentElement;
  while (current && rootContainsElement(boundary, current)) {
    if (current.hasAttribute(PROCESSED_ATTRIBUTE2)) {
      return current;
    }
    if (current === boundary) {
      break;
    }
    current = current.parentElement;
  }
  return boundary instanceof Element && boundary.hasAttribute(PROCESSED_ATTRIBUTE2) ? boundary : void 0;
}
function stampTermElements(root, instanceId) {
  const termElements = root.matches("dao-term") ? [root] : Array.from(root.querySelectorAll("dao-term"));
  for (const termElement of termElements) {
    if (termElement.hasAttribute(REGISTRY_KEY_ATTRIBUTE)) {
      continue;
    }
    const recordId = termElement.getAttribute(TERM_ID_ATTRIBUTE);
    if (!recordId) {
      continue;
    }
    const key = registryKey(instanceId, recordId);
    const registeredRecord = recordRegistry.get(key);
    if (!registeredRecord) {
      continue;
    }
    termElement.setAttribute(REGISTRY_KEY_ATTRIBUTE, key);
    termElement.setAttribute(WIDGET_ID_ATTRIBUTE, instanceId);
    termElement.setAttribute(TERM_KIND_ATTRIBUTE, registeredRecord.record.kind);
  }
}
function registerRecords(instanceId, records, allowedOrigins, origin, canonicalOrigin, appOrigin) {
  const registryKeys = /* @__PURE__ */ new Set();
  for (const record of records) {
    const key = registryKey(instanceId, record.id);
    recordRegistry.set(key, {
      record,
      safeHref: sanitizeRecordLink(record.href, appOrigin, canonicalOrigin, allowedOrigins),
      safeEmbedHref: sanitizeRecordLink(record.embedHref, appOrigin, canonicalOrigin, allowedOrigins)
    });
    registryKeys.add(key);
  }
  return registryKeys;
}
function registryKey(instanceId, recordId) {
  return `${instanceId}:${recordId}`;
}
function fallbackRegistryKeyForTerm(termElement) {
  const recordId = termElement.getAttribute(TERM_ID_ATTRIBUTE);
  const instanceId = termElement.getAttribute(WIDGET_ID_ATTRIBUTE);
  if (!recordId) {
    return void 0;
  }
  if (instanceId) {
    const key = registryKey(instanceId, recordId);
    return recordRegistry.has(key) ? key : void 0;
  }
  const matchingKeys = Array.from(recordRegistry.keys()).filter((key) => key.endsWith(`:${recordId}`));
  return matchingKeys.length === 1 ? matchingKeys[0] : void 0;
}
function normalizeRoot(root) {
  return root ?? document.body ?? document.documentElement;
}
function resolveTavernBridge() {
  return window[TAVERN_BRIDGE_KEY] ?? bridgeFromWindow(window);
}
function bridgeFromWindow(sourceWindow) {
  const record = sourceWindow;
  const bridge = {};
  if (typeof record.eventOn === "function") {
    bridge.eventOn = record.eventOn;
  }
  if (isRecord(record.tavern_events)) {
    bridge.tavern_events = record.tavern_events;
  }
  if (typeof record.retrieveDisplayedMessage === "function") {
    bridge.retrieveDisplayedMessage = record.retrieveDisplayedMessage;
  }
  if (typeof record.getChatMessages === "function") {
    bridge.getChatMessages = record.getChatMessages;
  }
  return Object.keys(bridge).length > 0 ? bridge : void 0;
}
function kindLabelForRecord(record) {
  if (record.kind === "character") {
    return "Character";
  }
  const category = record.category?.trim();
  return category ? `Lore - ${category}` : "Lore";
}
function openTermPopover(termElement) {
  const registryKey2 = termElement.getAttribute(REGISTRY_KEY_ATTRIBUTE) ?? fallbackRegistryKeyForTerm(termElement);
  const registeredRecord = registryKey2 ? recordRegistry.get(registryKey2) : void 0;
  if (!registryKey2 || !registeredRecord) {
    return;
  }
  termElement.ownerDocument.querySelectorAll("dao-term-popover").forEach((popover2) => popover2.remove());
  const popover = termElement.ownerDocument.createElement("dao-term-popover");
  popover.setAttribute(REGISTRY_KEY_ATTRIBUTE, registryKey2);
  const widgetId = termElement.getAttribute(WIDGET_ID_ATTRIBUTE);
  if (widgetId) {
    popover.setAttribute(WIDGET_ID_ATTRIBUTE, widgetId);
  }
  popover.setRecord(registeredRecord, termElement);
  termElement.ownerDocument.body.append(popover);
}
function positionPopover(popover, anchor) {
  const doc = anchor.ownerDocument;
  const docElement = doc.documentElement;
  const ownerView = doc.defaultView ?? window;
  const anchorRect = anchor.getBoundingClientRect();
  const popoverRect = popover.getBoundingClientRect();
  const rootRem = parseFloat(ownerView.getComputedStyle(docElement).fontSize) || 16;
  const viewportWidth = ownerView.innerWidth || docElement.clientWidth;
  const viewportHeight = ownerView.innerHeight || docElement.clientHeight;
  const viewportGutter = rootRem;
  const popoverWidth = measuredOrFallback(
    popoverRect.width,
    Math.min(viewportWidth - viewportGutter * 2, rootRem * 17.5)
  );
  const popoverHeight = measuredOrFallback(
    popoverRect.height,
    Math.min(viewportHeight - viewportGutter * 2, viewportHeight * 0.52, rootRem * 16)
  );
  const offset = rootRem * 0.5;
  const left = clamp(anchorRect.left, viewportGutter, viewportWidth - popoverWidth - viewportGutter);
  const belowTop = anchorRect.bottom + offset;
  const aboveTop = anchorRect.top - popoverHeight - offset;
  const maxTop = viewportHeight - popoverHeight - viewportGutter;
  const spaceBelow = viewportHeight - viewportGutter - belowTop;
  const spaceAbove = anchorRect.top - viewportGutter - offset;
  const placeAbove = popoverHeight > spaceBelow && spaceAbove > spaceBelow;
  const top = placeAbove ? clamp(aboveTop, viewportGutter, maxTop) : clamp(belowTop, viewportGutter, maxTop);
  const anchorCenter = anchorRect.left + anchorRect.width / 2;
  const arrowInline = clamp(anchorCenter - left, rootRem * 0.75, popoverWidth - rootRem * 0.75);
  popover.setAttribute("data-placement", placeAbove ? "top" : "bottom");
  popover.style.insetInlineStart = `${left}px`;
  popover.style.insetBlockStart = `${top}px`;
  popover.style.setProperty("--dao-popover-arrow-inline", `${arrowInline}px`);
}
function measuredOrFallback(measured, fallback) {
  return measured > 0 ? measured : Math.max(0, fallback);
}
function removeTransientElements() {
  document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach((element) => element.remove());
}
function removeTransientElementsForInstance(instanceId) {
  document.querySelectorAll("dao-term-popover, dao-modal-frame").forEach((element) => {
    if (element.getAttribute(WIDGET_ID_ATTRIBUTE) === instanceId) {
      element.remove();
    }
  });
}
function defaultTermIndexUrl(indexVersion, origin, hasExplicitOrigin) {
  if (hasExplicitOrigin) {
    return `${origin}/scripts/prod/latest/term-index/${indexVersion}.json`;
  }
  const url = new URL(import.meta.url);
  url.pathname = url.pathname.replace(
    /\/daoyuan-term-widget(?:\.runtime)?(?:\.min)?\.js$/,
    `/term-index/${indexVersion}.json`
  );
  return url.href;
}
function copyOwnershipAttributes(source, target) {
  for (const attribute of [WIDGET_ID_ATTRIBUTE, REGISTRY_KEY_ATTRIBUTE]) {
    const value = source.getAttribute(attribute);
    if (value) {
      target.setAttribute(attribute, value);
    }
  }
}
function allowedRecordOrigins(origin, canonicalOrigin, appOrigin, assetOrigin) {
  const origins = /* @__PURE__ */ new Set();
  addAllowedOrigin(origins, origin);
  addAllowedOrigin(origins, canonicalOrigin);
  addAllowedOrigin(origins, appOrigin);
  if (assetOrigin) {
    addAllowedOrigin(origins, assetOrigin);
  }
  return origins;
}
function addAllowedOrigin(origins, value) {
  const safeUrl = sanitizeHttpUrl(value);
  if (safeUrl) {
    origins.add(new URL(safeUrl).origin);
  }
}
function sanitizeRecordLink(value, origin, canonicalOrigin, allowedOrigins) {
  return sanitizeHttpUrl(rebaseCanonicalRecordUrl(value, origin, canonicalOrigin), { allowedOrigins });
}
function rebaseCanonicalRecordUrl(value, origin, canonicalOrigin) {
  const trimmed = value?.trim();
  if (!trimmed) {
    return void 0;
  }
  const safeOrigin = sanitizeHttpUrl(origin);
  const safeCanonicalOrigin = sanitizeHttpUrl(canonicalOrigin);
  if (!safeOrigin || !safeCanonicalOrigin) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    const targetOrigin = new URL(safeOrigin).origin;
    const sourceOrigin = new URL(safeCanonicalOrigin).origin;
    if (url.origin !== sourceOrigin || url.origin === targetOrigin) {
      return trimmed;
    }
    return `${targetOrigin}${url.pathname}${url.search}${url.hash}`;
  } catch {
    return trimmed;
  }
}
function safeFallbackHref(value, src) {
  const srcOrigin = src ? originForUrl(src) : "";
  if (!srcOrigin) {
    return sanitizeHttpUrl(value);
  }
  return sanitizeHttpUrl(value, { allowedOrigins: /* @__PURE__ */ new Set([srcOrigin]) });
}
function scheduleEmbedDocumentPrefetch(doc, href) {
  const safeHref = sanitizeHttpUrl(href);
  const view = doc.defaultView;
  if (!safeHref || !view || prefetchedEmbedHrefs.has(safeHref) || shouldSkipEmbedPrefetch(view.navigator)) {
    return;
  }
  const prefetch = () => appendEmbedPrefetchLink(doc, safeHref);
  if (typeof view.requestIdleCallback === "function") {
    view.requestIdleCallback(prefetch, { timeout: EMBED_PREFETCH_IDLE_TIMEOUT_MS });
    return;
  }
  view.setTimeout(prefetch, EMBED_PREFETCH_FALLBACK_DELAY_MS);
}
function appendEmbedPrefetchLink(doc, href) {
  if (!doc.head) {
    return;
  }
  if (hasEmbedPrefetchLink(doc, href)) {
    prefetchedEmbedHrefs.add(href);
    return;
  }
  prefetchedEmbedHrefs.add(href);
  const link = doc.createElement("link");
  link.rel = "prefetch";
  link.as = "document";
  link.href = href;
  link.setAttribute(EMBED_PREFETCH_ATTRIBUTE, "");
  link.setAttribute("fetchpriority", "low");
  doc.head.append(link);
}
function hasEmbedPrefetchLink(doc, href) {
  return Array.from(doc.head?.querySelectorAll(`link[${EMBED_PREFETCH_ATTRIBUTE}]`) ?? []).some((link) => link.href === href);
}
function shouldSkipEmbedPrefetch(navigator) {
  const connection = navigator.connection;
  return Boolean(
    connection?.saveData || connection?.effectiveType === "slow-2g" || connection?.effectiveType === "2g"
  );
}
function sanitizeHttpUrl(value, options) {
  const trimmed = value?.trim();
  if (!trimmed) {
    return void 0;
  }
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return void 0;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return void 0;
  }
  if (options?.allowedOrigins && !options.allowedOrigins.has(url.origin)) {
    return void 0;
  }
  return url.href;
}
function normalizeOrigin(origin) {
  return origin.replace(/\/+$/, "");
}
function originForUrl(url) {
  try {
    return new URL(url, window.location.href).origin;
  } catch {
    return "";
  }
}
function isEmbedCloseMessage(value) {
  if (!value || typeof value !== "object") {
    return false;
  }
  const message = value;
  return message.source === EMBED_MESSAGE_SOURCE && message.version === 1 && message.type === "close";
}
function clamp(value, min, max) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}
function supportsWidgetRuntime() {
  return typeof window !== "undefined" && typeof document !== "undefined" && typeof customElements !== "undefined" && typeof HTMLElement !== "undefined" && typeof ShadowRoot !== "undefined" && typeof MutationObserver !== "undefined" && typeof HTMLElement.prototype.attachShadow === "function";
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return char;
    }
  });
}
function getWidgetState() {
  const existingState = window[STATE_KEY];
  if (existingState) {
    return existingState;
  }
  const nextState = {
    instances: /* @__PURE__ */ new Map(),
    recordRegistry: /* @__PURE__ */ new Map(),
    nextInstanceId: 0
  };
  window[STATE_KEY] = nextState;
  return nextState;
}
defineElements();
window.DaoYuanTermWidget = { install, autoInstall, uninstall };
export {
  autoInstall,
  install,
  uninstall
};
