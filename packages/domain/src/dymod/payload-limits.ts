import { DYMOD_ARCHIVE_WRITER_PROFILE, getDymodEntryByteLimit } from './build-profile';
import { DymodContentCompilerError } from './compiler-error';

export { DymodContentCompilerError } from './compiler-error';

/** The per-file limits of the profile new archives freeze, shared by materialization and compilation. */
export function dymodPayloadFileByteLimit(path: string): number {
  const { limits } = DYMOD_ARCHIVE_WRITER_PROFILE;
  return getDymodEntryByteLimit(path, limits) ?? limits.maxEntryDocumentBytes;
}

/** Admits completed files one at a time; the manifest occupies one archive entry. */
export function createDymodPayloadSizeCheck(): (path: string, byteLength: number) => void {
  const { limits } = DYMOD_ARCHIVE_WRITER_PROFILE;
  let fileCount = 1;
  let payloadBytes = 0;
  return (path, byteLength) => {
    fileCount += 1;
    payloadBytes += byteLength;
    if (fileCount > limits.maxArchiveEntries
      || byteLength > dymodPayloadFileByteLimit(path)
      || payloadBytes > limits.maxPayloadFileBytes) {
      throw new DymodContentCompilerError('CONTENT_LIMIT_EXCEEDED');
    }
  };
}
