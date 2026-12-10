import 'server-only';

import {
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipWriter,
} from '@zip.js/zip.js';

import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V2,
  createDymodZipEpochLocalDate,
} from '@daoyuan/domain/dymod/build-profile';

import { DymodArchiveError } from '@daoyuan/domain/dymod/archive-profile';

export type DymodArchiveContainerFile = Readonly<{
  path: string;
  bytes: Uint8Array;
}>;

function createDymodBufferedEntryStream(): TransformStream<Uint8Array, Uint8Array> {
  // zip.js defaults to an infinite readable queue for buffered entries. Node
  // accepts that value, while workerd correctly rejects it at the Web Streams
  // boundary. Publication inputs already have a stricter byte limit, so a
  // finite queue can preserve the same non-blocking buffering semantics in
  // both runtimes without changing the deterministic archive bytes.
  return new TransformStream<Uint8Array, Uint8Array>(
    undefined,
    undefined,
    {
      highWaterMark: DYMOD_ARCHIVE_BUILD_PROFILE_V2.limits.maxArtifactBytes,
      size: (chunk) => chunk.byteLength,
    },
  );
}

/**
 * Writes already ordered entries into the deterministic stored ZIP container
 * of the archive build profile. Callers own entry order, limits, signing and
 * verification; a writer failure becomes ARCHIVE_STRUCTURE_INVALID unless it
 * is an archive error or the build was aborted.
 */
export async function writeDymodArchiveContainer(
  orderedFiles: readonly DymodArchiveContainerFile[],
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const output = new Uint8ArrayWriter();
  const profile = DYMOD_ARCHIVE_BUILD_PROFILE_V2;
  const zipWriter = new ZipWriter(output, {
    bufferedWrite: true,
    compressionMethod: profile.compressionMethod,
    createTempStream: createDymodBufferedEntryStream,
    dataDescriptor: profile.dataDescriptor,
    extendedTimestamp: false,
    internalFileAttributes: profile.internalFileAttributes,
    keepOrder: true,
    lastModDate: createDymodZipEpochLocalDate(),
    level: 0,
    msDosCompatible: false,
    signal,
    unixMode: profile.unixMode,
    useUnicodeFileNames: profile.utf8Flag,
    useWebWorkers: false,
    version: profile.versionNeededToExtract,
    versionMadeBy: profile.versionMadeBy,
    zip64: profile.zip64,
  });
  let writerClosed = false;
  try {
    for (const file of orderedFiles) {
      signal?.throwIfAborted();
      await zipWriter.add(file.path, new Uint8ArrayReader(file.bytes), {
        comment: profile.entryComment,
        directory: false,
        extraField: new Map(),
      });
    }
    const artifactBytes = Uint8Array.from(await zipWriter.close(
      new Uint8Array(0),
      { zip64: false },
    ));
    writerClosed = true;
    return artifactBytes;
  } catch (error) {
    if (!writerClosed) {
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- releasing a writer that already failed; the assembly failure below is what the caller gets
      await zipWriter.close(new Uint8Array(0), { zip64: false }).catch(() => undefined);
    }
    if (error instanceof DymodArchiveError || signal?.aborted) throw error;
    throw new DymodArchiveError(
      'ARCHIVE_STRUCTURE_INVALID',
      'Archive writer could not assemble the deterministic container',
      { cause: error },
    );
  }
}
