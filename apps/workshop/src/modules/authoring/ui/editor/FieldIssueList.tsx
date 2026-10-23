import { cn } from '@daoyuan/ui/cn';

import type { AuthoringIssue } from './AuthoringIssues';

/** Validation findings beneath one field or file, each in its severity's feedback tone. */
export function FieldIssueList({ className, id, issues }: Readonly<{
  className?: string;
  id: string;
  issues: readonly AuthoringIssue[];
}>) {
  return (
    <ul id={id} className={cn('c-ed-field-issues', className)}>
      {issues.map((issue) => (
        <li
          className="c-feedback-text"
          data-tone={issue.severity === 'info' ? undefined : issue.severity}
          key={issue.id}
        >
          {issue.message}
        </li>
      ))}
    </ul>
  );
}
