import { command, type CommandDefinition } from '../../kernel/registry';
import {
  workshopPackageCreateContract,
  workshopDraftGetContract,
  workshopDraftEntryImportContract,
  workshopDraftValidateContract,
  workshopDraftSubmitContract,
  workshopDraftUpdateContract,
} from './contract';

export const workshopCommands: readonly CommandDefinition[] = [
  command(['workshop', 'package', 'create'], workshopPackageCreateContract),
  command(['workshop', 'draft', 'get'], workshopDraftGetContract),
  command(['workshop', 'draft', 'update'], workshopDraftUpdateContract),
  command(['workshop', 'draft', 'entry', 'import'], workshopDraftEntryImportContract),
  command(['workshop', 'draft', 'validate'], workshopDraftValidateContract),
  command(['workshop', 'draft', 'submit'], workshopDraftSubmitContract),
];
