import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import {
  wikiExportReferencesContract,
  wikiGenerateContract,
  wikiImagesContract,
  wikiPublishContract,
  wikiStatusContract,
  wikiTakedownContract,
} from './contract';

export const wikiCommands: readonly CommandDefinition[] = [
  command(['wiki', 'publish'], wikiPublishContract),
  command(['wiki', 'status'], wikiStatusContract),
  command(['wiki', 'takedown'], wikiTakedownContract),
  command(['wiki', 'images'], wikiImagesContract),
  command(['wiki', 'export-references'], wikiExportReferencesContract),
  command(['wiki', 'generate'], wikiGenerateContract),
];
