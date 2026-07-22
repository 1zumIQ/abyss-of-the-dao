import type { SVGProps } from 'react';

export type WorkshopNavIconName =
  | 'authoring'
  | 'catalog'
  | 'chevron'
  | 'close'
  | 'preview'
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
