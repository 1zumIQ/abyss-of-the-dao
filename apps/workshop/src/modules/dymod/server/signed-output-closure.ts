import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  dymodManifestWireSchema,
  type DymodContentCompilerProfileV1,
  type DymodManifestWire,
} from '@/modules/dymod/domain';
import { compareBinaryText } from '@/modules/resolution/domain';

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

function fileIdentity(file: CompiledDymodContent['files'][number]) {
  return Object.freeze({
    path: file.path,
    sha256: createHash('sha256').update(file.bytes).digest('hex'),
    byteLength: file.bytes.byteLength,
  });
}

/**
 * Recompiles one frozen publication source and proves that the complete output
 * closure is exactly the content committed by its signed manifest.
 */
export function requireSignedCompiledDymodContent(
  input: CompileDymodContentInput,
  profile: DymodContentCompilerProfileV1,
  rawManifest: DymodManifestWire,
): CompiledDymodContent {
  try {
    const manifest = dymodManifestWireSchema.parse(rawManifest);
    const compiled = compileDymodContent(input, { profile });
    const { files: signedFiles, ...signedSource } = manifest.payload;
    const compiledFiles = compiled.files
      .map(fileIdentity)
      .sort((left, right) => compareBinaryText(left.path, right.path));
    const expectedFiles = [...signedFiles]
      .sort((left, right) => compareBinaryText(left.path, right.path));

    if (
      requireCanonicalJson(compiled.manifestPayloadSource)
        !== requireCanonicalJson({ ...signedSource, openingPresets: manifest.schemaVersion === 2 ? manifest.payload.openingPresets : {}, ordering: { ...signedSource.ordering, openingPresetOrder: manifest.schemaVersion === 2 ? manifest.payload.ordering.openingPresetOrder : [] } })
      || requireCanonicalJson(compiledFiles) !== requireCanonicalJson(expectedFiles)
    ) {
      throw new DymodSignedOutputClosureError();
    }
    return compiled;
  } catch (error) {
    if (error instanceof DymodSignedOutputClosureError) throw error;
    throw new DymodSignedOutputClosureError({ cause: error });
  }
}
