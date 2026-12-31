import type { OpeningDirectoryErrorCode } from '@daoyuan/domain/opening/bridge';
import { CreatorError, type CreatorMessageKey } from '../i18n';

/** The directory could not be read for a reason no sign-in or network switch settles, so it is reported. */
export class OpeningDirectoryError extends CreatorError {
  readonly _tag = 'OpeningDirectoryError';
  readonly reason: `directory.${OpeningDirectoryErrorCode}`;
  /** The ID Workshop recorded this failure under; the Creator reports it under the same one. */
  readonly failureId: string | undefined;

  constructor(
    code: OpeningDirectoryErrorCode,
    key: CreatorMessageKey,
    diagnostic: string,
    options?: ErrorOptions & { failureId?: string },
  ) {
    super(key, undefined, diagnostic, options);
    this.name = 'OpeningDirectoryError';
    this.reason = `directory.${code}`;
    this.failureId = options?.failureId;
  }
}
