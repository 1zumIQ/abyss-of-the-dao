import { DYMOD_ARCHIVE_WRITER_PROFILE, getDymodEntryByteLimit } from './build-profile';
import { DymodContentCompilerError } from './compiler-error';

export { DymodContentCompilerError } from './compiler-error';

/** A writer limit that content exceeds, with its measured size. */
export type DymodLimitExcess = Readonly<{ used: number; limit: number }> & (
  | Readonly<{ budget: 'file'; path: string }>
  | Readonly<{ budget: 'files' | 'payload' | 'manifest' | 'archive' }>
);

/** The archive files of a release: its manifest, a document per entry, its stylesheets and its README. */
export function dymodArchiveFileCount(
  content: Readonly<{ entryCount: number; styleCount: number; hasReadme: boolean }>,
): number {
  return 1 + content.entryCount + content.styleCount + Number(content.hasReadme);
}

/** The per-file limits of the profile new archives freeze, shared by materialization and compilation. */
export function dymodPayloadFileByteLimit(path: string): number {
  const { limits } = DYMOD_ARCHIVE_WRITER_PROFILE;
  return getDymodEntryByteLimit(path, limits) ?? limits.maxEntryDocumentBytes;
}

function rejectExcess(): never {
  throw new DymodContentCompilerError('CONTENT_LIMIT_EXCEEDED');
}

/**
 * Admits completed files one at a time; the manifest occupies one archive
 * entry. A caller that measures instead receives the running total of each
 * budget the files are over.
 */
export function createDymodPayloadSizeCheck(
  onExcess: (excess: DymodLimitExcess) => void = rejectExcess,
): (path: string, byteLength: number) => void {
  const { limits } = DYMOD_ARCHIVE_WRITER_PROFILE;
  let fileCount = 1;
  let payloadBytes = 0;
  return (path, byteLength) => {
    fileCount += 1;
    payloadBytes += byteLength;
    const fileLimit = dymodPayloadFileByteLimit(path);
    if (byteLength > fileLimit) onExcess({ budget: 'file', path, used: byteLength, limit: fileLimit });
    if (fileCount > limits.maxArchiveEntries) {
      onExcess({ budget: 'files', used: fileCount, limit: limits.maxArchiveEntries });
    }
    if (payloadBytes > limits.maxPayloadFileBytes) {
      onExcess({ budget: 'payload', used: payloadBytes, limit: limits.maxPayloadFileBytes });
    }
  };
}
