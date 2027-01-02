import 'server-only';

import * as Effect from 'effect/Effect';

import { wikiEntryDocumentCodec } from '@daoyuan/content/wiki-dataset';
import { datasetCharacterCodec } from '@daoyuan/data/artifacts';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { wikiEntryCardCodec, type WikiSubjectReads } from '@daoyuan/sharing/og/wiki-subjects';

import { wikiCatalog } from '@/platform/catalog';
import { findShownWorkshopSubject } from './workshop-entry';

/** The subject a shared image shows, by the reads its own page makes. Each call runs in a catalog request scope. */
export const wikiSubjectReads: WikiSubjectReads = {
  readCharacter: (version, name) => runPromise(Effect.map(
    portStep(() => wikiCatalog.findDatasetCharacterByName(version, name)),
    (character) => character && datasetCharacterCodec.encode({ sourceVersion: version, character }),
  )),
  readEntry: (entryKind, entryId, projection) => runPromise(Effect.map(
    portStep(() => findShownWorkshopSubject(entryKind, entryId)),
    (entry) => {
      if (!entry) return null;
      const { document } = entry;
      return projection === 'card'
        ? wikiEntryCardCodec.encode({ ...document, images: document.images.slice(0, 1) })
        : wikiEntryDocumentCodec.encode(document);
    },
  )),
};
