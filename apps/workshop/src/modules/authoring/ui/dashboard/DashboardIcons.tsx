import type { SVGProps } from 'react';

export type DashboardStatIconName = 'layers' | 'puzzle' | 'file' | 'clock' | 'check';

interface DashboardStatIconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  name: DashboardStatIconName;
}

export function DashboardStatIcon({ name, ...props }: DashboardStatIconProps) {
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
      {name === 'layers' ? (
        <>
          <path d="m12 3 8 4.5-8 4.5-8-4.5L12 3Z" />
          <path d="m4 12 8 4.5 8-4.5" />
          <path d="m4 16.5 8 4.5 8-4.5" />
        </>
      ) : null}
      {name === 'puzzle' ? (
        <path d="M8.5 3H12v3.25a2.25 2.25 0 1 0 4.5 0V3H20a1 1 0 0 1 1 1v4h-3.25a2.25 2.25 0 1 0 0 4.5H21V20a1 1 0 0 1-1 1h-4v-3.25a2.25 2.25 0 1 0-4.5 0V21H4a1 1 0 0 1-1-1v-7.5h3.25a2.25 2.25 0 1 0 0-4.5H3V4a1 1 0 0 1 1-1h4.5Z" />
      ) : null}
      {name === 'file' ? (
        <>
          <path d="M6 3h8l4 4v14H6V3Z" />
          <path d="M14 3v5h4M9 12h6M9 16h6" />
        </>
      ) : null}
      {name === 'clock' ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </>
      ) : null}
      {name === 'check' ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="m8 12 2.5 2.5L16 9" />
        </>
      ) : null}
    </svg>
  );
}

export function PlusIcon(props: Omit<SVGProps<SVGSVGElement>, 'children'>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}
