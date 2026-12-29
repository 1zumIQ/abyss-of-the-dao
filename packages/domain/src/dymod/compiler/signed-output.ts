import 'server-only';

import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import type { DymodManifestWire } from '@daoyuan/domain/dymod/manifest-wire';
import {
  type DymodContentCompilerProfile,
} from '@daoyuan/domain/dymod/content-compiler-profile';

import {
  compileDymodContent,
  type CompiledDymodContent,
  type CompileDymodContentInput,
} from './content-compiler';

export class DymodSignedOutputClosureError extends TypeError {
  constructor(options?: ErrorOptions) {
    super('Compiled Dymod content differs from the signed manifest', options);
    this.name = 'DymodSignedOutputClosureError';
  }
}

/**
 * Selects the sealed compiler version and binds the compiled metadata to the
 * decoded signed source. The archive builder checks the ordered file inventory
 * against these compiled bytes before writing, then verifies the ZIP readback.
 */
export function compileDymodReplaySource(
  input: CompileDymodContentInput,
  profile: DymodContentCompilerProfile,
  manifest: DymodManifestWire,
): CompiledDymodContent {
  try {
    const compiled = compileDymodContent(input, { profile, manifestVersion: manifest.schemaVersion });
    const { files: _files, ...signedSource } = manifest.payload;
    if (!canonicalJsonEquals(compiled.manifestPayloadSource, signedSource)) {
      throw new DymodSignedOutputClosureError();
    }
    return compiled;
  } catch (error) {
    if (error instanceof DymodSignedOutputClosureError) throw error;
    throw new DymodSignedOutputClosureError({ cause: error });
  }
}
