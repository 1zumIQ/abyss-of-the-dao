import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';

/** A detail that could not be read, with the report to copy when the failure has one. */
export function DetailFailure({ className, message, report }: Readonly<{
  className?: string | undefined;
  message: string;
  report: string | null;
}>) {
  return (
    <>
      <p className={className} role="alert">{message}</p>
      {report === null ? null : <CopyDiagnosticsButton report={report} />}
    </>
  );
}
