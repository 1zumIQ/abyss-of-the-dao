import type { CommandDefinition } from '../../kernel/registry';
import { command } from '../../kernel/registry';
import {
  creatorBuildContract,
  creatorDraftGetContract,
  creatorDraftUpdateContract,
  creatorPublicationVerifyContract,
  creatorReleaseContract,
  creatorSubmissionApproveContract,
  creatorSubmissionStatusContract,
} from './contract';

export const creatorCommands: readonly CommandDefinition[] = [
  command(['creator', 'build'], creatorBuildContract),
  command(['creator', 'release'], creatorReleaseContract),
  command(['creator', 'draft', 'get'], creatorDraftGetContract),
  command(['creator', 'draft', 'update'], creatorDraftUpdateContract),
  command(['creator', 'submission', 'status'], creatorSubmissionStatusContract),
  command(['creator', 'submission', 'approve'], creatorSubmissionApproveContract),
  command(['creator', 'publication', 'verify'], creatorPublicationVerifyContract),
];
