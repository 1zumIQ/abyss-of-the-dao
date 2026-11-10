import 'server-only';

import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import {
  termSummaryFileCodec,
  type TermSummaryFile,
} from '../term-summaries/contracts';
import { termSummaryLoaders } from '../../generated/catalog/manifest';

// The generated files are compiled into the deployment and never change
// within it, so their decoded form can live for the process lifetime.
const decodedFiles = new Map<ConcreteVersionKey, Promise<TermSummaryFile>>();

/** The generated term summary file of one version. */
export async function loadGeneratedTermSummaryFile(version: ConcreteVersionKey): Promise<TermSummaryFile> {
  const cached = decodedFiles.get(version);
  if (cached) return cached;

  const pending = termSummaryLoaders[version]().then((value) => {
    const decoded = termSummaryFileCodec.safeDecode(value);
    if (!decoded.success) {
      throw new Error(`Invalid term summary file for ${version}`, {
        cause: decoded.error,
      });
    }

    const file = decoded.data.data;
    if (file.version !== version) {
      throw new Error(`Invalid term summary version for ${version}`);
    }
    return file;
  }).catch((error: unknown) => {
    decodedFiles.delete(version);
    throw error;
  });

  decodedFiles.set(version, pending);
  return pending;
}
