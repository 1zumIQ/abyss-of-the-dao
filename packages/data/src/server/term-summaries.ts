import 'server-only';

import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import {
  termSummaryFileCodec,
  type TermSummaryFile,
} from '../term-summaries/contracts';
import { termSummaryLoaders } from '../../generated/catalog/manifest';

// The generated files are compiled into the deployment and never change
// within it, so their decoded form can live for the process lifetime. Only the
// decoded file is kept: a load in progress belongs to the request that started it.
const decodedFiles = new Map<ConcreteVersionKey, TermSummaryFile>();

/** The generated term summary file of one version. */
export async function loadGeneratedTermSummaryFile(version: ConcreteVersionKey): Promise<TermSummaryFile> {
  const cached = decodedFiles.get(version);
  if (cached) return cached;

  const decoded = termSummaryFileCodec.safeDecode(await termSummaryLoaders[version]());
  if (!decoded.success) {
    throw new Error(`Invalid term summary file for ${version}`, {
      cause: decoded.error,
    });
  }

  const file = decoded.data.data;
  if (file.version !== version) {
    throw new Error(`Invalid term summary version for ${version}`);
  }
  decodedFiles.set(version, file);
  return file;
}
