import Link from 'next/link';

import { authoringDashboardPath } from '../routes';

export interface EditorBackLinkProps {
  className: string;
}

/** Shared editor escape hatch; the mobile variant hides only the visual label. */
export function EditorBackLink({ className }: EditorBackLinkProps) {
  return (
    <Link className={className} href={authoringDashboardPath} aria-label="返回创作中心">
      <svg
        className="c-ed-back__icon"
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="m9.75 3.5-4.5 4.5 4.5 4.5M5.5 8h5.75"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="c-ed-back__label">创作中心</span>
    </Link>
  );
}
