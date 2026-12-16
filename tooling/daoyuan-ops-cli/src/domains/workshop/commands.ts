import { command, type CommandDefinition } from '../../kernel/registry';
import {
  workshopPackageGetContract, workshopPackageListContract, workshopTargetSearchContract, workshopPackageNextVersionContract,
} from './package-contract';
import {
  workshopSubmissionListContract, workshopSubmissionStatusContract, workshopSubmissionApproveContract,
  workshopSubmissionRejectContract, workshopPublicationStatusContract, workshopPublicationWaitContract, workshopPublicationRetryContract,
} from './review-contract';
import {
  workshopPackageCreateContract,
  workshopDraftGetContract,
  workshopDraftEntryImportContract,
  workshopDraftEntryConvertContract,
  workshopDraftValidateContract,
  workshopDraftSubmitContract,
  workshopDraftUpdateContract,
  workshopDraftResetContract,
  workshopDlcCharacterPoolContract,
} from './contract';

export const workshopCommands: readonly CommandDefinition[] = [
  command(['workshop', 'target', 'search'], workshopTargetSearchContract),
  command(['workshop', 'package', 'list'], workshopPackageListContract),
  command(['workshop', 'package', 'get'], workshopPackageGetContract),
  command(['workshop', 'package', 'next-version'], workshopPackageNextVersionContract),
  command(['workshop', 'submission', 'list'], workshopSubmissionListContract),
  command(['workshop', 'submission', 'status'], workshopSubmissionStatusContract),
  command(['workshop', 'submission', 'approve'], workshopSubmissionApproveContract),
  command(['workshop', 'submission', 'reject'], workshopSubmissionRejectContract),
  command(['workshop', 'publication', 'status'], workshopPublicationStatusContract),
  command(['workshop', 'publication', 'wait'], workshopPublicationWaitContract),
  command(['workshop', 'publication', 'retry'], workshopPublicationRetryContract),
  command(['workshop', 'package', 'create'], workshopPackageCreateContract),
  command(['workshop', 'draft', 'get'], workshopDraftGetContract),
  command(['workshop', 'draft', 'update'], workshopDraftUpdateContract),
  command(['workshop', 'draft', 'reset'], workshopDraftResetContract),
  command(['workshop', 'draft', 'entry', 'import'], workshopDraftEntryImportContract),
  command(['workshop', 'draft', 'entry', 'convert'], workshopDraftEntryConvertContract),
  command(['workshop', 'draft', 'validate'], workshopDraftValidateContract),
  command(['workshop', 'draft', 'submit'], workshopDraftSubmitContract),
  command(['workshop', 'dlc', 'character-pool'], workshopDlcCharacterPoolContract),
];
