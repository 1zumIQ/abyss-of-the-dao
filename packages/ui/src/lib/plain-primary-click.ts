type LinkClick = Readonly<{
  altKey: boolean;
  button: number;
  ctrlKey: boolean;
  defaultPrevented: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}>;

/** A plain primary click, which a link may take over; modified and handled clicks keep their native meaning. */
export function isPlainPrimaryClick(event: LinkClick): boolean {
  return !event.defaultPrevented
    && event.button === 0
    && !event.metaKey
    && !event.ctrlKey
    && !event.shiftKey
    && !event.altKey;
}
