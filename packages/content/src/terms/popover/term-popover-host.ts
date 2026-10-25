import {
  DAO_TERM_POPOVER_CHANGE_EVENT,
  DAO_TERM_POPOVER_CLOSE_EVENT,
  DAO_TERM_POPOVER_OPEN_EVENT,
  DAO_TERM_POPOVER_TAG_NAME,
  registerDaoTermPopoverElement,
  type DaoTermPopoverElement,
  type TermPopoverConfig,
  type TermPopoverRecord,
  type TermPopoverRecordEventDetail,
} from './term-popover-element';

type TermPopoverRecordCallback = (record: TermPopoverRecord, popover: DaoTermPopoverElement) => void;
const TERM_POPOVER_OWNER_ATTRIBUTE = 'data-dao-term-popover-owner';
let nextTermPopoverOwnerId = 0;

export type MountTermPopoverConfig = TermPopoverConfig & {
  ownerId?: string;
  onOpenRecord?: TermPopoverRecordCallback;
  onChangeRecord?: TermPopoverRecordCallback;
  onClose?: (popover: DaoTermPopoverElement) => void;
};

export type TermPopoverOwner = {
  id: string;
  mount(config: Omit<MountTermPopoverConfig, 'ownerId'>): DaoTermPopoverElement;
  remove(): void;
};

export function mountTermPopover(config: MountTermPopoverConfig): DaoTermPopoverElement {
  const ownerDocument = config.anchor.ownerDocument;
  registerDaoTermPopoverElement();
  removeMountedTermPopovers(ownerDocument);

  const popover = ownerDocument.createElement(DAO_TERM_POPOVER_TAG_NAME) as DaoTermPopoverElement;
  if (config.ownerId) {
    popover.setAttribute(TERM_POPOVER_OWNER_ATTRIBUTE, config.ownerId);
  }
  bindRecordEvent(popover, DAO_TERM_POPOVER_OPEN_EVENT, config.onOpenRecord);
  bindRecordEvent(popover, DAO_TERM_POPOVER_CHANGE_EVENT, config.onChangeRecord);
  if (config.onClose) {
    popover.addEventListener(DAO_TERM_POPOVER_CLOSE_EVENT, () => {
      config.onClose?.(popover);
    });
  }

  // Cloudflare's worker types also declare a `Body` interface for HTMLRewriter;
  // retain the browser-owned HTMLBodyElement at this client-only boundary.
  (ownerDocument.body.appendChild as unknown as (node: Node) => Node)(popover);
  popover.configure(config);
  return popover;
}

export function createTermPopoverOwner(ownerDocument: Document, ownerId = nextOwnerId()): TermPopoverOwner {
  return {
    id: ownerId,
    mount(config) {
      return mountTermPopover({
        ...config,
        ownerId,
      });
    },
    remove() {
      removeMountedTermPopovers(ownerDocument, ownerId);
    },
  };
}

/**
 * Remove mounted popovers. Dispatches the close event before detach so host
 * cleanup (e.g. warm embed frames) always runs — bare `remove()` skips `onClose`.
 */
export function removeMountedTermPopovers(ownerDocument: Document, ownerId?: string): void {
  ownerDocument.querySelectorAll<HTMLElement>(DAO_TERM_POPOVER_TAG_NAME).forEach((popover) => {
    if (!ownerId || popover.getAttribute(TERM_POPOVER_OWNER_ATTRIBUTE) === ownerId) {
      if (popover.isConnected) {
        popover.dispatchEvent(new CustomEvent(DAO_TERM_POPOVER_CLOSE_EVENT, {
          bubbles: true,
          composed: true,
        }));
      }
      popover.remove();
    }
  });
}

export function navigateDocumentHref(href: string): void {
  window.location.assign(href);
}

function bindRecordEvent(
  popover: DaoTermPopoverElement,
  eventName: typeof DAO_TERM_POPOVER_OPEN_EVENT | typeof DAO_TERM_POPOVER_CHANGE_EVENT,
  callback: TermPopoverRecordCallback | undefined,
): void {
  if (!callback) return;

  popover.addEventListener(eventName, (event) => {
    const detail = (event as CustomEvent<TermPopoverRecordEventDetail>).detail;
    callback(detail.record, popover);
  });
}

function nextOwnerId(): string {
  nextTermPopoverOwnerId += 1;
  return `dao-term-popover-owner-${nextTermPopoverOwnerId}`;
}
