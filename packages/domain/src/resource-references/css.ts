import 'server-only';

import { Buffer } from 'node:buffer';
import postcss from 'postcss';
import {
  inspectWorkshopCssResources,
  walkWorkshopCssResources,
  type WorkshopCssResourceInspection,
} from '@daoyuan/domain/dymod/resource-inspector';

import type {
  RewriteResourceReferencesInput,
  RewrittenResourceReferences,
  TransformResourceReferencesInput,
} from './contracts';
import { assertResourceReferenceBytes, ResourceReferenceRewriteError } from './contracts';
import { createResourceDestinationRewrite } from './rewrite-destination';

function serializeCss(root: postcss.Root): string {
  try {
    return root.toString();
  } catch (error) {
    throw new ResourceReferenceRewriteError('CSS_SERIALIZE_FAILED', { cause: error });
  }
}

/** Unsupported or malformed CSS has one code, whichever step refuses it. */
function parsingCss<Result>(run: () => Result): Result {
  try {
    return run();
  } catch (error) {
    if (error instanceof ResourceReferenceRewriteError) throw error;
    throw new ResourceReferenceRewriteError('CSS_PARSE_FAILED', { cause: error });
  }
}

export function inspectCssResourceReferences(source: string): WorkshopCssResourceInspection {
  return parsingCss(() => inspectWorkshopCssResources(source));
}

export function transformCssResourceReferences(
  input: TransformResourceReferencesInput,
): RewrittenResourceReferences {
  let changed = false;
  let destinationBytes = 0;
  const root = parsingCss(() => {
    const parsed = postcss.parse(input.source, input.forPublication ? { from: undefined } : { from: undefined, map: false });
    walkWorkshopCssResources(parsed, {
      onImport() {
        if (input.forPublication) throw new ResourceReferenceRewriteError('CSS_IMPORT_FORBIDDEN');
      },
      onDestination({ value, replace }) {
        if (value === null) throw new ResourceReferenceRewriteError('CSS_PARSE_FAILED');
        if (replace === null) return;
        const replacement = input.transformDestination(value);
        if (replacement === null) return;
        destinationBytes += Buffer.byteLength(replacement);
        assertResourceReferenceBytes(destinationBytes, input.maxBytes);
        replace(replacement);
        changed = true;
      },
    });
    return parsed;
  });

  const source = changed ? serializeCss(root) : input.source;
  assertResourceReferenceBytes(Buffer.byteLength(source), input.maxBytes);
  return {
    source,
    changed,
  };
}

export function rewriteCssResourceReferences(
  input: RewriteResourceReferencesInput,
): RewrittenResourceReferences {
  return transformCssResourceReferences({
    source: input.source,
    transformDestination: createResourceDestinationRewrite(input),
  });
}
