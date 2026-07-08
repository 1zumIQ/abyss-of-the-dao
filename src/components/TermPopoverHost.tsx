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

export type MountTermPopoverConfig = TermPopoverConfig & {
  onOpenRecord?: TermPopoverRecordCallback;
  onChangeRecord?: TermPopoverRecordCallback;
  onClose?: (popover: DaoTermPopoverElement) => void;
};

export function mountTermPopover(config: MountTermPopoverConfig): DaoTermPopoverElement {
  const ownerDocument = config.anchor.ownerDocument;
  registerDaoTermPopoverElement();
  removeMountedTermPopovers(ownerDocument);

  const popover = ownerDocument.createElement(DAO_TERM_POPOVER_TAG_NAME) as DaoTermPopoverElement;
  bindRecordEvent(popover, DAO_TERM_POPOVER_OPEN_EVENT, config.onOpenRecord);
  bindRecordEvent(popover, DAO_TERM_POPOVER_CHANGE_EVENT, config.onChangeRecord);
  if (config.onClose) {
    popover.addEventListener(DAO_TERM_POPOVER_CLOSE_EVENT, () => {
      config.onClose?.(popover);
    });
  }

  ownerDocument.body.append(popover);
  popover.configure(config);
  return popover;
}

export function removeMountedTermPopovers(ownerDocument: Document): void {
  ownerDocument.querySelectorAll<HTMLElement>(DAO_TERM_POPOVER_TAG_NAME).forEach((popover) => popover.remove());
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
