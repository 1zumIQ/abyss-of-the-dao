import { DAOYUAN_CORE_ID, workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import {
  type LocalPreviewDiagnosticDetailV1,
  type LocalPreviewDiagnosticOverlayItemV1,
  type LocalPreviewLocatorTitleVariantV1,
} from '@daoyuan/previewer/view-model';

type LocalPreviewVerdictDiagnosticCode = LocalPreviewDiagnosticOverlayItemV1['code'];
import type { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import type { LocalPreviewGraphTranslator } from './graph-text';

type GraphMessageKey = keyof typeof localPreviewGraphMessages.en;

export const localPreviewDiagnosticCategoryMessageKeys = {
  content: "content_status",
  matching: "entry_identification",
  relation: "dependencies",
  environment: "runtime_environment",
  coverage: "check_coverage",
} as const;

const localPreviewDiagnosticMessageKeys = {
  CARD_MANIFEST_NAME_MISMATCH: {
    title: "character_card_type_cannot_be_verified",
    description: "you_can_still_view_content_but_built_in_entries_cannot_be_adjusted_",
  },
  CARD_MANIFEST_ENTRY_CONTENT_MODIFIED: {
    title: "built_in_content_modified",
    description: "these_modifications_are_retained_you_can_continue_adjusting",
  },
  CARD_MANIFEST_ENTRY_RECURSION_DELAY_CLEARED: {
    title: "built_in_recursion_delay_was_turned_off",
    description: "delay_until_recursion_is_off_while_the_built_in_entry_has_it_on_its_te",
  },
  CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING: {
    title: "directory_lacks_tavern_content_fingerprints",
    description: "the_current_registry_cannot_verify_this_built_in_content_update_the_re",
  },
  CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS: {
    title: "entry_cannot_be_uniquely_located",
    description: "check_the_ids_names_and_candidate_locations_below_main_worldbook_uids_",
  },
  CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED: {
    title: "matching_entry_not_found",
    description: "other_content_can_still_be_checked",
  },
  CARD_MANIFEST_ENTRY_ENABLED_INVALID: {
    title: "entry_toggle_unreadable",
    description: "verify_this_item_in_sillytavern",
  },
  PACKAGE_RELEASE_NOT_IN_SNAPSHOT: {
    title: "extension_version_not_found",
    description: "refresh_the_page_and_select_the_character_card_again",
  },
  PACKAGE_RELEASE_ARTIFACT_MISMATCH: {
    title: "extension_content_differs_from_version_records",
    description: "to_prevent_selecting_the_wrong_version_adjustments_are_paused",
  },
  PACKAGE_RELEASE_PACKAGE_CONTRADICTION: {
    title: "multiple_versions_of_the_same_extension",
    description: "check_the_character_card_for_duplicate_version_information",
  },
  PACKAGE_RELEASE_ENTRY_CONTRADICTION: {
    title: "entry_ownership_is_ambiguous",
    description: "the_version_that_owns_this_content_cannot_be_determined",
  },
  PACKAGE_RELEASE_ENTRY_DUPLICATE: {
    title: "duplicate_entries_found",
    description: "the_same_content_appears_multiple_times_in_the_character_card",
  },
  PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION: {
    title: "entry_differs_from_extension_records",
    description: "the_content_type_or_source_cannot_be_verified",
  },
  PACKAGE_RELEASE_DOCUMENT_MISSING: {
    title: "extension_content_has_not_finished_loading",
    description: "retry_later",
  },
  PACKAGE_RELEASE_ENTRY_MISSING: {
    title: "extension_content_is_missing",
    description: "the_character_card_does_not_contain_all_entries_required_by_this_versi",
  },
  PACKAGE_RELEASE_ENTRY_UNEXPECTED: {
    title: "extension_has_extra_content",
    description: "the_character_card_entries_differ_from_this_version",
  },
  PACKAGE_RELEASE_ENTRY_KIND_MISMATCH: {
    title: "entry_type_mismatch",
    description: "the_character_card_entry_type_differs_from_this_version",
  },
  PACKAGE_RELEASE_ENTRY_ENABLED_INVALID: {
    title: "entry_toggle_unreadable",
    description: "verify_in_sillytavern_before_adjusting",
  },
  PACKAGE_RELEASE_WITHDRAWN_UNVERIFIED: {
    title: "withdrawn_version_cannot_be_verified",
    description: "this_version_cannot_be_included_in_new_adjustments",
  },
  PACKAGE_RELEASE_INELIGIBLE: {
    title: "installed_version_can_no_longer_be_installed",
    description: "installed_version_can_no_longer_be_installed_detail",
  },
  TAVERN_HOST_INCOMPATIBLE: {
    title: "current_tavern_cannot_be_read_safely",
    description: "update_tavern_and_the_required_plugins_then_read_the_character_again",
  },
  TAVERN_INSTALLATION_DRIFT: {
    title: "workshop_installation_content_changed",
    description: "local_entries_differ_from_installation_records_this_content_will_not_b",
  },
  TAVERN_UNMANAGED_WORLDBOOK_ENTRIES: {
    title: 'unmanaged_entries_in_workshop_worldbook',
    description: 'unmanaged_entries_in_workshop_worldbook_detail',
  },
  TAVERN_COMPONENT_SELECTION_RESET: {
    title: 'earlier_component_selection_record_ignored',
    description: 'earlier_component_selection_record_ignored_detail',
  },
  TAVERN_INSTALLATION_RECOVERY_REQUIRED: {
    title: "workshop_installation_content_incomplete",
    description: "installation_records_differ_from_the_current_state_check_the_plan_conf",
  },
  TAVERN_ORPHAN_BINDING_MARKER: {
    title: "unbound_workshop_records_found",
    description: "a_worldbook_contains_this_character_s_installation_records_but_is_not_",
  },
  TAVERN_OWNERSHIP_AMBIGUOUS: {
    title: "workshop_local_installation_cannot_be_verified",
    description: "the_worldbooks_safe_for_this_installation_cannot_be_determined_tavern_",
  },
  TAVERN_PRIMARY_WORLDBOOK_UNREADABLE: {
    title: "main_worldbook_read_incomplete",
    description: "a_complete_preview_cannot_be_generated_check_the_current_character_in_",
  },
  TAVERN_THIRD_PARTY_ENTRIES_SKIPPED: {
    title: "third_party_entries_detected",
    description: "third_party_entries_detected_detail",
  },
  TAVERN_THIRD_PARTY_REGEXES_SKIPPED: {
    title: "third_party_regexes_detected",
    description: "third_party_regexes_detected_detail",
  },
  TAVERN_THIRD_PARTY_EXTERNAL_REGEXES_SKIPPED: {
    title: "third_party_external_regexes_detected",
    description: "third_party_external_regexes_detected_detail",
  },
  TAVERN_CAPTURE_NOTICE_UNRECOGNIZED: {
    title: "tavern_reported_an_unrecognized_condition",
    description: "tavern_reported_an_unrecognized_condition_detail",
  },
  TAVERN_THIRD_PARTY_SCRIPTS_UNREADABLE: {
    title: "third_party_scripts_unreadable",
    description: "third_party_scripts_unreadable_detail",
  },
  TAVERN_PRIMARY_WORLDBOOK_MISSING: {
    title: "primary_worldbook_missing",
    description: "primary_worldbook_missing_detail",
  },
  TAVERN_RESOURCE_LIMIT_EXCEEDED: {
    title: "current_character_exceeds_safe_check_limits",
    description: "tavern_parsing_and_writing_will_not_continue",
  },
  TAVERN_EXTENSION_MISSING: {
    title: "required_character_card_plugin_missing",
    description: "install_the_plugins_declared_by_the_character_card_in_sillytavern_firs",
  },
  TAVERN_EXTENSION_DISABLED: {
    title: "required_character_card_plugin_disabled",
    description: "enable_the_required_plugin_in_sillytavern_first",
  },
  TAVERN_EXTENSION_VERSION_UNSUPPORTED: {
    title: "plugin_version_incompatible",
    description: "update_or_replace_it_with_a_version_supported_by_the_character_card",
  },
  TAVERN_RUNTIME_VERSION_UNVERIFIED: {
    title: "sillytavern_version_cannot_be_verified",
    description: "version_information_has_not_finished_loading_so_compatibility_cannot_b",
  },
  TAVERN_RUNTIME_VERSION_UNSUPPORTED: {
    title: "sillytavern_version_unsupported",
    description: "update_to_a_sillytavern_version_supported_by_workshop_and_retry",
  },
  TAVERN_REGEX_EXTENSION_DISABLED: {
    title: "character_regex_will_not_run",
    description: "enable_the_regex_extension_in_sillytavern_first",
  },
  TAVERN_CHARACTER_REGEX_NOT_ALLOWED: {
    title: "regex_is_not_allowed_for_this_character",
    description: "allow_regex_to_run_for_the_current_character_in_sillytavern",
  },
  TAVERN_EXTERNAL_REGEX_ID_CONFLICT: {
    title: "regex_identifier_conflict",
    description: "global_or_preset_regex_uses_the_same_identifier_as_character_card_rege",
  },
  TAVERN_CHARACTER_SCRIPTS_DISABLED: {
    title: "character_scripts_are_turned_off",
    description: "enabled_scripts_run_only_after_you_turn_on_character_scripts_in_tavern_helper",
  },
  TAVERN_SCRIPT_ACTIVATION_UNCONFIRMED: {
    title: 'saved_scripts_may_not_be_running',
    description: 'saved_scripts_may_not_be_running_detail',
  },
  TAVERN_COMPONENT_SELECTION_INVALID: {
    title: "earlier_component_selection_record_unreadable",
    description: "earlier_component_selection_record_ignored_detail",
  },
  DEPENDENCY_UNSATISFIABLE: {
    title: "no_compatible_version_combination_found",
    description: "change_versions_restore_required_installation_items_or_adjust_the_sele",
  },
  DEPENDENCY_CONFLICT: {
    title: "selected_content_conflicts",
    description: "remove_one_item_or_select_another_version",
  },
  DEPENDENCY_CYCLE: {
    title: "these_extensions_depend_on_each_other",
    description: "the_loading_order_cannot_be_determined_adjust_the_selection",
  },
  HARD_EXCLUSION_REQUIRED: {
    title: "removed_content_is_still_required",
    description: "keep_it_or_remove_the_extensions_that_depend_on_it",
  },
  HARD_PIN_UNAVAILABLE: {
    title: "locked_version_unavailable",
    description: "unpin_it_or_choose_another_version",
  },
  RELEASE_INELIGIBLE: {
    title: "a_version_cannot_be_installed",
    description: "a_version_cannot_be_installed_detail",
  },
  RESOLUTION_RESULT_INVALID: {
    title: "this_adjustment_cannot_be_checked_automatically",
    description: "the_adjustment_was_not_applied_and_no_usable_plan_could_be_generated_c",
  },
  DEPENDENCY_MISSING: {
    title: "required_content_missing",
    description: "add_the_required_extension_first",
  },
  DEPENDENCY_RANGE_UNSATISFIED: {
    title: "required_version_incompatible",
    description: "select_a_version_that_meets_the_requirements",
  },
  DECLARED_CONFLICT: {
    title: "enabled_content_conflicts",
    description: "review_the_highlighted_graph_relations",
  },
  CORE_INCOMPATIBLE: {
    title: "incompatible_with_the_current_character_card_version",
    description: "choose_another_extension_version_or_update_the_character_card",
  },
  UNAVAILABLE_PACKAGE_RELEASE: {
    title: "selection_includes_unavailable_versions",
    description: "remove_withdrawn_or_delisted_versions",
  },
  PREPARED_ENTRY_NOT_UNIQUE: {
    title: "entries_to_adjust_cannot_be_determined",
    description: "resolve_duplicate_or_similar_content_first",
  },
  MODIFIED_LOCAL_CONTENT: {
    title: "extension_content_has_local_modifications",
    description: "these_modifications_are_retained_and_can_be_reviewed_in_the_adjustment",
  },
  SOFT_CONTENT_CONFLICT: {
    title: "some_content_may_interact",
    description: "you_can_continue_using_it_verify_the_effects_in_sillytavern",
  },
  EXTERNAL_SCOPE_UNVERIFIED: {
    title: "verify_the_effects_in_sillytavern",
    description: "current_tavern_does_not_provide_complete_regex_plugin_or_runtime_envir",
  },
  TAVERN_APPLY_SOURCE_UNVERIFIED: {
    title: "cannot_save_to_sillytavern_yet",
    description: "some_workshop_content_in_sillytavern_could_not_be_verified_so_saving_i",
  },
  TAVERN_APPLY_PLAN_INVALID: {
    title: "cannot_build_the_sillytavern_save_plan",
    description: "a_check_on_the_current_sillytavern_content_rejected_the_save_plan",
  },
  REPLACEMENT_TARGET_INVALID: {
    title: "replacement_target_unavailable",
    description: "replacement_target_unavailable_detail",
  },
  REPLACEMENT_ORIGINAL_UNAVAILABLE: {
    title: "replacement_original_unavailable",
    description: "replacement_original_unavailable_detail",
  },
  REPLACEMENT_PATCH_INVALID: {
    title: "replacement_patch_invalid",
    description: "replacement_patch_invalid_detail",
  },
  REPLACEMENT_CONFLICT: {
    title: "replacements_conflict",
    description: "replacements_conflict_detail",
  },
  REPLACEMENT_RESULT_INVALID: {
    title: "replacement_result_invalid",
    description: "replacement_result_invalid_detail",
  },
  CHARACTER_POOL_SLOT_INVALID: {
    title: "character_pool_slot_invalid",
    description: "character_pool_slot_invalid_detail",
  },
  WORLDBOOK_DIRECTORY_MISSING: {
    title: "worldbook_directory_missing",
    description: "worldbook_directory_missing_detail",
  },
  WORLDBOOK_DIRECTORY_INVALID: {
    title: "worldbook_directory_invalid",
    description: "worldbook_directory_invalid_detail",
  },
} as const satisfies Record<LocalPreviewVerdictDiagnosticCode, Readonly<{ title: GraphMessageKey; description: GraphMessageKey }>>;

const locatorTitleMessageKeys = {
  'id-name-mismatch': "entry_id_and_name_differ",
  'multiple-candidates': "multiple_candidate_entries_found",
} as const satisfies Record<LocalPreviewLocatorTitleVariantV1, GraphMessageKey>;

/** The single code-to-copy table for overlay findings. */
export function localPreviewDiagnosticItemMessageKeys(
  item: Pick<LocalPreviewDiagnosticOverlayItemV1, 'code' | 'titleVariant'>,
): Readonly<{ title: GraphMessageKey; description: GraphMessageKey }> {
  const keys = localPreviewDiagnosticMessageKeys[item.code];
  return item.titleVariant ? { ...keys, title: locatorTitleMessageKeys[item.titleVariant] } : keys;
}

/** Renders one locale-free evidence line; quoted host values pass through unchanged. */
export function localPreviewDiagnosticDetailText(
  detail: LocalPreviewDiagnosticDetailV1,
  t: LocalPreviewGraphTranslator,
): string {
  const value = (text: string | null) => (
    text === null ? t('diagnostic.detail.unreadable') : text || t('diagnostic.detail.unnamed')
  );
  const match = (matches: boolean) => t(matches ? 'diagnostic.detail.matches' : 'diagnostic.detail.doesNotMatch');
  switch (detail.kind) {
    case 'ownership':
      return t('diagnostic.detail.ownership', {
        name: value(detail.worldbookName),
        nameTruncated: detail.nameTruncated ? t('diagnostic.detail.nameTruncated') : '',
        bound: t(detail.bound ? 'diagnostic.detail.bound' : 'diagnostic.detail.unbound'),
        bindingCount: detail.bindingCount,
        validBindingCount: detail.validBindingCount,
        ledgerCount: detail.ledgerCount,
        validLedgerCount: detail.validLedgerCount,
        reasons: detail.reasons
          .map((reason) => t(`diagnostic.detail.ownershipReason.${reason}`))
          .join(t('diagnostic.detail.reasonSeparator')),
      });
    case 'third-party-entry':
      return detail.uid === null
        ? t('diagnostic.detail.thirdPartyItem', { name: value(detail.name) })
        : t('diagnostic.detail.thirdPartyEntry', { name: value(detail.name), uid: detail.uid });
    case 'locator':
      return t('diagnostic.detail.locator', {
        scope: t(`diagnostic.detail.scope.${detail.sourceType}`),
        name: value(detail.name),
        position: detail.position,
        id: value(detail.id),
      });
    case 'locator-expected':
      return t('diagnostic.detail.locatorExpected', {
        scope: t(`diagnostic.detail.scope.${detail.sourceType}`),
        name: value(detail.name),
        id: value(detail.id),
        count: detail.candidateCount,
      });
    case 'locator-candidate':
      return t('diagnostic.detail.locatorCandidate', {
        expectedName: value(detail.expectedName),
        position: detail.position,
        name: value(detail.name),
        id: value(detail.id),
        idMatch: match(detail.idMatches),
        nameMatch: match(detail.nameMatches),
      });
    case 'extension':
      return t('diagnostic.detail.extension', {
        id: value(detail.id),
        version: value(detail.version),
        range: value(detail.versionRange),
      });
    case 'regex-conflict':
      return t('diagnostic.detail.regexConflict', {
        name: value(detail.characterName),
        scope: t(`diagnostic.detail.regexScope.${detail.scope}`),
        externalName: value(detail.externalName),
        id: value(detail.id),
      });
    case 'runtime':
      return t('diagnostic.detail.runtime', {
        version: value(detail.version),
        range: value(detail.versionRange),
      });
    case 'release-ineligible':
      return t('diagnostic.detail.releaseIneligible', {
        packageId: workshopPackageLocalNameOf(detail.packageId),
        version: detail.version,
        components: detailList(detail.componentIds, detail.omittedComponentCount, t),
      });
    case 'replacement':
      return replacementDetailText(detail, t);
    case 'tavern-apply-evidence':
      return tavernApplyEvidenceText(detail.fact, t);
    case 'tavern-apply-rejection':
      return t('diagnostic.detail.tavernApplyRejection', {
        reason: t(`diagnostic.detail.tavernApplyReason.${detail.reason}`),
        code: detail.code,
        subject: detail.packageId === null
          ? ''
          : detail.entryId === null
            ? t('diagnostic.detail.tavernApplyPackage', { packageId: workshopPackageLocalNameOf(detail.packageId) })
            : t('diagnostic.detail.tavernApplyEntry', {
              packageId: workshopPackageLocalNameOf(detail.packageId),
              entryId: detail.entryId,
            }),
      });
  }
}

function detailList(values: readonly string[], omittedCount: number, t: LocalPreviewGraphTranslator): string {
  const joined = values.join(t('diagnostic.detail.tavernApplyEvidence.listSeparator'));
  return omittedCount === 0 ? joined : t('diagnostic.detail.tavernApplyEvidence.more', { list: joined, count: omittedCount });
}

/** One package by its local name, or the card's core. */
function ownerText(packageId: string, t: LocalPreviewGraphTranslator): string {
  return packageId === DAOYUAN_CORE_ID ? t('node.core') : workshopPackageLocalNameOf(packageId);
}

function directoryRowTexts(
  { rows = [], omittedRowCount = 0 }: Extract<LocalPreviewDiagnosticDetailV1, { kind: 'replacement' }>,
  t: LocalPreviewGraphTranslator,
): readonly string[] {
  const missing = rows.filter(({ lines }) => lines.length === 0).map(({ name }) => name);
  return [
    ...(missing.length ? [t('diagnostic.detail.replacement.missingRows', { names: detailList(missing, 0, t) })] : []),
    ...rows.filter(({ lines }) => lines.length > 0).map(({ name, lines, omittedLineCount }) => (
      t('diagnostic.detail.replacement.repeatedRow', { name, lines: detailList(lines.map(String), omittedLineCount, t) })
    )),
    ...(omittedRowCount ? [t('diagnostic.detail.replacement.moreRows', { count: omittedRowCount })] : []),
  ];
}

/** An in-place replacement finding: the target and its owner version, why, the field and who contributes. */
function replacementDetailText(
  detail: Extract<LocalPreviewDiagnosticDetailV1, { kind: 'replacement' }>,
  t: LocalPreviewGraphTranslator,
): string {
  const owner = ownerText(detail.packageId, t);
  return [
    detail.ownerVersion === null
      ? t('diagnostic.detail.replacement.targetUnselected', { owner, entryId: detail.entryId })
      : t('diagnostic.detail.replacement.target', { owner, version: detail.ownerVersion, entryId: detail.entryId }),
    detail.source === undefined ? null : detail.source.uid === undefined
      ? t('diagnostic.detail.replacement.source', { title: detail.source.title })
      : t('diagnostic.detail.replacement.sourceUid', { title: detail.source.title, uid: detail.source.uid }),
    detail.baseVersion && detail.failure === 'text-alignment-limit'
      ? t('diagnostic.detail.replacement.alignmentLimit', { version: detail.baseVersion })
      : detail.baseVersion && detail.failure === 'text-base-mismatch'
        ? t('diagnostic.detail.replacement.base', { version: detail.baseVersion })
        : detail.baseVersion && detail.reason === 'conflict'
          ? t('diagnostic.detail.replacement.upstream', { version: detail.baseVersion })
          : t(`diagnostic.detail.replacement.reason.${detail.reason}`),
    detail.observedTitle === undefined ? null
      : t('diagnostic.detail.replacement.observedTitle', { title: detail.observedTitle || t('diagnostic.detail.unnamed') }),
    ...directoryRowTexts(detail, t),
    detail.line ? t('diagnostic.detail.replacement.line', { line: detail.line }) : null,
    detail.pointer === null ? null : t('diagnostic.detail.replacement.pointer', { pointer: detail.pointer || '/' }),
    detail.contributors.length + detail.omittedContributorCount === 0 ? null : t('diagnostic.detail.replacement.contributors', {
      list: detailList(detail.contributors.map((contributor) => t('diagnostic.detail.replacement.contributor', {
        owner: ownerText(contributor.packageId, t),
        version: contributor.version,
        entryId: contributor.entryId,
      })), detail.omittedContributorCount, t),
    }),
  ].filter((part): part is string => part !== null).join(t('diagnostic.detail.replacement.separator'));
}

function tavernApplyEvidenceText(
  fact: Extract<LocalPreviewDiagnosticDetailV1, { kind: 'tavern-apply-evidence' }>['fact'],
  t: LocalPreviewGraphTranslator,
): string {
  const list = (values: readonly string[], omittedCount: number) => {
    const joined = values.length === 0
      ? t('diagnostic.detail.tavernApplyEvidence.none')
      : values.join(t('diagnostic.detail.tavernApplyEvidence.listSeparator'));
    return omittedCount === 0
      ? joined
      : t('diagnostic.detail.tavernApplyEvidence.more', { list: joined, count: omittedCount });
  };
  const id = (value: string | null) => value ?? t('diagnostic.detail.tavernApplyEvidence.notRecorded');
  switch (fact.type) {
    case 'ledger-regex':
      return t('diagnostic.detail.tavernApplyEvidence.ledgerRegex', {
        recorded: id(fact.recordedId),
        signed: id(fact.signedId),
      });
    case 'observed-regex':
      return t('diagnostic.detail.tavernApplyEvidence.observedRegex', {
        ids: list(fact.ids.map((value) => value ?? t('diagnostic.detail.unreadable')), fact.omittedCount),
      });
    case 'entry-count':
      return t('diagnostic.detail.tavernApplyEvidence.entryCount', { expected: fact.expected, observed: fact.observed });
    case 'entries':
      return t(`diagnostic.detail.tavernApplyEvidence.entries.${fact.difference}`, {
        ids: list(fact.ids, fact.omittedCount),
      });
    case 'kind':
      return t('diagnostic.detail.tavernApplyEvidence.kind', {
        entries: list(fact.entries.map((entry) => t('diagnostic.detail.tavernApplyEvidence.kindEntry', {
          entryId: entry.entryId,
          expected: t(`diagnostic.detail.tavernApplyEvidence.entryKind.${entry.expectedKind}`),
          observed: t(`diagnostic.detail.tavernApplyEvidence.entryKind.${entry.observedKind}`),
        })), fact.omittedCount),
      });
    case 'order':
      return t('diagnostic.detail.tavernApplyEvidence.order');
    case 'unavailable':
      return t('diagnostic.detail.tavernApplyEvidence.unavailable', {
        inputs: list(fact.inputs.map((input) => t(`diagnostic.detail.tavernApplyEvidence.input.${input}`)), 0),
      });
  }
}
