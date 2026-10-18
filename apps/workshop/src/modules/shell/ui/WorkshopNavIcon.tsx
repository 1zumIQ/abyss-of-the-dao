import type { SVGProps } from 'react';

export type WorkshopNavIconName =
  | 'authoring'
  | 'catalog'
  | 'chevron'
  | 'close'
  | 'governance'
  | 'preview'
  | 'settings'
  | 'wiki';

export interface WorkshopNavIconProps extends SVGProps<SVGSVGElement> {
  name: WorkshopNavIconName;
}

export function WorkshopNavIcon({ name, ...props }: WorkshopNavIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {name === 'catalog' ? (
        <>
          <path d="M3.75 7.25h6.1l1.8 2h8.6v8.5a2 2 0 0 1-2 2H5.75a2 2 0 0 1-2-2z" />
          <path d="M3.75 7.25v-1a2 2 0 0 1 2-2h3l1.75 2h7.75a2 2 0 0 1 2 2v1" />
        </>
      ) : null}
      {name === 'preview' ? (
        <>
          <path d="M2.75 12s3.35-5.25 9.25-5.25S21.25 12 21.25 12 17.9 17.25 12 17.25 2.75 12 2.75 12Z" />
          <circle cx="12" cy="12" r="2.35" />
        </>
      ) : null}
      {name === 'authoring' ? (
        <>
          <path d="M13.75 5.25H6a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h10.75a2 2 0 0 0 2-2v-7.75" />
          <path d="m10 14 1.1-3.55 6.75-6.75a1.55 1.55 0 0 1 2.2 2.2l-6.75 6.75Z" />
          <path d="m16.75 4.8 2.2 2.2" />
        </>
      ) : null}
      {name === 'governance' ? (
        <>
          <path d="M12 3.25 19 6v5.25c0 4.35-2.9 7.85-7 9.5-4.1-1.65-7-5.15-7-9.5V6Z" />
          <path d="m9 12 2 2 4-4" />
        </>
      ) : null}
      {name === 'settings' ? (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.09a2 2 0 0 1 1 1.74v.5a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.09a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z" />
        </>
      ) : null}
      {name === 'wiki' ? (
        <>
          <path d="M10.25 5H5.5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4.75" />
          <path d="M13.25 8.25 17 12l-3.75 3.75M17 12H8.25" />
        </>
      ) : null}
      {name === 'chevron' ? <path d="m9 5.5 6.5 6.5L9 18.5" /> : null}
      {name === 'close' ? <path d="m5.5 5.5 13 13m0-13-13 13" /> : null}
    </svg>
  );
}
