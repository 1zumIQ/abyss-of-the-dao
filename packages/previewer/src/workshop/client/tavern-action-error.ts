'use client';

import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { DEFAULT_LOCALE, defineMessages, translate, type Locale } from '@daoyuan/i18n/core';
import {
  isWorkshopTavernLocalStateRefusal,
  isWorkshopTavernRefusalAfterSubmission,
  type WorkshopTavernConflictOrigin,
  type WorkshopTavernFailureDiagnostic,
} from '@daoyuan/domain/tavern';

import {
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
  WorkshopTavernSessionTerminatedError,
  isWorkshopTavernFinalReadbackDrift,
  isWorkshopTavernMutationOperation,
  workshopTavernApplyCompletion,
  type WorkshopTavernBridgeOperation,
} from './errors';

const tavernActionMessages = defineMessages({
  en: {
    'failed': '{action} failed: {message}',
    'sessionEnded': 'the Tavern session ended. Reopen Workshop.',
    'sessionEndedDuringApply': 'the Tavern session ended before the result arrived; content may have been partially applied. Reopen Workshop and read the character before continuing.',
    'unfinished': 'the operation did not finish. Retry, or reopen Workshop if the session refreshed.',
    'finalVerificationUnconfirmed': 'Content was written, but final verification could not confirm that local state matches the installation target; read the character again to verify.',
    'finalVerificationUnfinished': 'Content was written, but final verification did not finish; read the character again to verify.',
    'finalVerificationDrifted': 'Content was written, but the saved state differs from the installation target, possibly changed afterward by a script or plugin. Tavern may hold a partial change; read the character again and preview before applying.',
    'finalVerificationUnconfirmedWrites': 'Tavern accepted the save, but final verification did not confirm it: {confirmed} of {submitted} writes confirmed, and whether the rest took effect is unknown. Reopen Workshop and read the character to verify before applying again.',
    'preflightUnfinished': 'Preflight did not finish; Tavern was not modified. Read the character again and retry.',
    'writeConfirmationTimedOut': 'Save confirmation timed out. Changes stopped, but Tavern may still finish the pending operation; another save is blocked until it ends. Keep Tavern open, then read the current character again to verify.',
    'runtimeVerificationFailed': 'The Tavern runtime could not complete security verification. Nothing was applied; retry, and include diagnostics if it still fails.',
    'partialChange': ' Local state may have changed partially.',
    'diagnostic': ' Diagnostic stage: {stage}{field}{reason}.',
    'diagnosticField': ', field: {field}',
    'diagnosticReason': ', reason: {reason}',
    'textSegmentLimit': 'text segment exceeds the limit of {limit} Unicode code points',
    'action.capture': 'Read character',
    'action.prepare': 'Preparation',
    'action.apply': 'Save',
    'action.cancel': 'Cancel',
    'action.inspect': 'Installation check',
    'action.prepare-maintenance': 'Repair preparation',
    'action.prepare-reset': 'Reset preparation',
    'action.prepare-global-reset': 'Global reset preparation',
    'action.apply-maintenance': 'Repair',
    'maintenanceUnsupported': 'the DaoYuan Tavern script cannot inspect or repair installations. Update it, then reload Tavern.',
    'maintenanceInspectionExpired': 'the installation list is outdated. Check again and choose the repair again.',
    'maintenanceRepairIncomplete': 'this repair would leave unresolved installations on the current card. Check again and choose a complete repair.',
    'controller.apply-outcome-unknown': 'Tavern confirmation timed out; content may have been partially applied. Reopen Workshop, read the character, and verify before continuing.',
    'controller.busy': 'Another operation is running.',
    'controller.cancelled': 'Operation cancelled.',
    'controller.host-incompatible': 'Tavern data cannot be read safely.',
    'hostReadInterrupted': 'Tavern did not finish reading. Make sure it has loaded and your connection is stable, then read again.',
    'characterChangedDuringRead': 'The character changed while reading. Read it again.',
    'unexpectedReadFailure': 'An unexpected error stopped reading this character. Retry; if it fails again, report the diagnostics.',
    'contentDiffersFromRecord': 'Tavern content differs from the installation record (possibly edited outside Workshop), so nothing was applied. Read the character again and preview.',
    'thirdPartyContentInvalid': "A faulty third-party entry in this character's Tavern data blocked reading. This did not come from DaoYuan Workshop or the Wiki. Check the script or plugin that added or edited it, then read the character again.",
    'workshopWorldbookInvalid': 'A Workshop worldbook in Tavern is damaged or cannot be loaded, so the character was not read and nothing was changed. Reload Tavern and try again. If this continues, open Settings › Migration › Repair in Workshop to see which one, then fix or delete it in Tavern.',
    'controller.input-invalid': 'Operation data incomplete or unsupported. Read the character again and retry.',
    'controller.ownership-ambiguous': 'Cannot identify Workshop-managed content.',
    'controller.partial-apply': 'Writing failed partway through. Local state may have changed partially. {recovery}',
    'controller.replay': 'This operation expired and cannot be repeated.',
    'controller.session-invalid': 'Tavern session expired.',
    'controller.stale': 'Local state changed. Read it again and preview.',
    'controller.verification-failed': 'Installation content or plan failed validation.',
    'controller.write-failed': 'Tavern write did not finish. Read the character again before continuing.',
    'stage.character-session': 'Character session',
    'stage.ownership-scan': 'Scan Workshop installation records',
    'stage.content-projection': 'Read current character content',
    'stage.snapshot-encoding': 'Encode character snapshot',
    'stage.plan-validation': 'Verify apply plan',
    'stage.target-materialization': 'Materialize apply target',
    'stage.action-input': 'Validate operation input',
    'stage.artifact-verification': 'Verify installation content',
    'stage.apply-preflight': 'Apply preflight',
    'stage.apply-write': 'Local write',
    'stage.apply-readback': 'Read saved results',
    'stage.apply-final-verification': 'Final state verification',
    'stage.installation-maintenance': 'Workshop installation maintenance',
    'field.character-id': 'Current character ID',
    'field.card-name': 'Character name',
    'field.worldbook-bindings': 'Character worldbook bindings',
    'field.worldbook-names': 'Worldbook index',
    'field.worldbook-control-entry': 'Workshop records in worldbook',
    'field.worldbook-entry': 'Worldbook entry',
    'field.worldbook-entry.strategy.keys-secondary.logic': 'Worldbook secondary keyword logic',
    'field.character-regex': 'Character Regex',
    'field.character-regex.identity': 'Character Regex ID',
    'field.character-regex.placement': 'Character Regex placement',
    'field.character-regex.find-regex': 'Character Regex pattern',
    'field.character-regex.replace-string': 'Character Regex replacement',
    'field.character-regex.substitute-mode': 'Character Regex substitution mode',
    'field.character-regex.depth': 'Character Regex depth',
    'field.plan': 'Apply plan',
    'field.artifacts': 'Installation content',
    'field.registry-snapshot': 'Release directory verification data',
    'field.snapshot': 'Captured character data',
    'field.worldbook': 'Worldbook',
    'field.regexes': 'Character Regex',
    'field.character-scripts': 'Character scripts',
    'field.inspection': 'Installation check',
    'field.repair-selection': 'Selected repairs',
    'field.repair-target': 'Repair target',
    'field.replacements': 'In-place replacements',
    'reason.size-limit-exceeded': 'Data exceeds the read capacity limit',
    'reason.schema-invalid': 'Data does not match the required format',
    'reason.host-capability-unavailable': 'Tavern read or save capabilities unavailable',
    'reason.host-request-failed': 'Tavern request failed',
    'reason.host-http-error': 'Tavern returned a failure status',
    'reason.host-response-invalid': 'Invalid Tavern response format',
    'reason.host-json-invalid': 'Tavern response is not valid JSON',
    'reason.host-operation-timeout': 'Tavern operation timed out',
    'reason.worldbook-binding-missing': 'Character is still bound to a missing Workshop worldbook',
    'reason.worldbook-missing': 'Target worldbook does not exist',
    'reason.worldbook-name-duplicate': 'Duplicate names in worldbook index',
    'reason.worldbook-response-invalid': 'Invalid worldbook data structure',
    'reason.worldbook-entry-invalid': 'Invalid worldbook entry structure',
    'reason.settings-response-invalid': 'Invalid Tavern settings structure',
    'reason.settings-json-invalid': 'Tavern settings are not valid JSON',
    'reason.character-binding-record-duplicate': 'Duplicate binding records for the current character',
    'reason.character-bindings-invalid': 'Invalid character binding record format',
    'reason.character-bindings-unsynchronized': 'Character bindings have not synchronized with saved results',
    'reason.character-scripts-unsynchronized': 'Tavern Helper has character script changes that are not saved yet',
    'reason.character-scripts-namesake': 'Tavern Helper before 4.11 cannot tell this character from another with the same name; update Tavern Helper or rename one of them',
    'reason.character-regexes-unsynchronized': 'Character Regexes on this page differ from the saved character; save it or reload Tavern, then read again',
    'reason.target-scripts-not-writable': 'This character\'s Tavern Helper scripts cannot be written exactly',
    'reason.script-id-allocation-exhausted': 'No free script ID could be allocated',
    'reason.source-script-ledger-mismatch': 'A Workshop script differs from the installation record; if this repeats after reading again, back up your changes and delete that script in Tavern Helper',
    'reason.source-script-uncovered': 'The installation plan does not cover every Workshop script',
    'reason.preserved-script-unavailable': 'A script to keep is missing from the current character',
    'reason.signed-script-body-unavailable': 'The signed content of a target script is unavailable',
    'reason.character-changed': 'Current character changed during reading',
    'reason.character-unavailable': 'Current character unavailable',
    'reason.character-response-invalid': 'Invalid saved character data structure',
    'reason.snapshot-unavailable': 'No character snapshot available',
    'reason.target-not-writable': 'Target content cannot be written safely according to the plan',
    'reason.artifact-invalid': 'Installation artifact validation failed',
    'reason.CRYPTO_UNAVAILABLE': 'Security verification unavailable',
    'reason.CRYPTO_ALGORITHM_UNSUPPORTED': 'Required verification algorithm unsupported in this environment',
    'reason.CRYPTO_OPERATION_FAILED': 'Security verification failed',
    'reason.unexpected-error': 'Unclassified operation error',
    'reason.target-worldbook-entry-not-writable': 'Target worldbook entry cannot be written exactly',
    'reason.target-bindings-not-writable': 'Target character worldbook bindings cannot be written exactly',
    'reason.regex-id-allocation-exhausted': 'No free Regex ID could be allocated',
    'reason.worldbook-uid-exhausted': 'The managed worldbook has no free entry UID',
    'reason.source-regex-ledger-mismatch': 'A Workshop Regex differs from the installation record',
    'reason.source-regex-ledger-id-absent': 'A Workshop Regex is missing at the ID in its installation record',
    'reason.source-worldbook-ledger-mismatch': 'A Workshop worldbook entry differs from the installation record',
    'reason.source-marker-package-unverified': 'A marked extension in Tavern has no verified release',
    'reason.source-marker-regex-mismatch': 'A marked Workshop Regex differs from its signed release',
    'reason.source-marker-worldbook-mismatch': 'A marked Workshop worldbook entry differs from its signed release',
    'reason.source-marker-kind-mismatch': 'A marked Workshop entry has the wrong kind',
    'reason.source-marker-regex-uncovered': 'A marked Workshop Regex is outside the apply plan',
    'reason.source-marker-worldbook-uncovered': 'A worldbook entry has a Workshop marker but is not part of this installation; delete it, move it back to the Workshop worldbook, or rename it if the marker is in its name, then read the character again',
    'reason.preserved-regex-unavailable': 'A Regex to keep is missing from the current character',
    'reason.preserved-worldbook-unavailable': 'A worldbook entry to keep is missing from the current character',
    'reason.preserved-regex-ledger-mismatch': 'A Regex to keep is not the one in the installation record',
    'reason.target-regex-id-unavailable': 'A target Regex has no usable ID',
    'reason.target-regex-id-duplicate': 'Two target Regexes use the same ID',
    'reason.target-regex-local-collision': 'A target Regex ID is already used by local content',
    'reason.signed-regex-body-unavailable': 'The signed content of a target Regex is unavailable',
    'reason.signed-worldbook-body-unavailable': 'The signed content of a target worldbook entry is unavailable',
    'reason.readback-mismatch': 'Saved content differs from the installation target',
    'reason.readback-uncomparable': 'Saved content could not be compared with the installation target',
    'reason.readback-unreadable': 'Saved content could not be read back',
    'reason.session-closed': 'The Tavern session closed during verification',
    'reason.session-reloaded': 'The Tavern page reloaded during verification',
    'reason.inspection-expired': 'The installation check is out of date',
    'reason.repair-unsupported': 'The selected repair is not offered for this installation',
    'reason.repair-postcondition': 'The repairs would leave the current card unresolved',
    'reason.replacement-target-unavailable': 'An entry to replace in place is not in the installed release or card',
    'reason.replacement-original-unavailable': 'The original of an entry to replace in place cannot be read, so it cannot be changed',
    'reason.replacement-original-unreachable': 'The published original of an entry to replace in place could not be downloaded. Check the network and try again',
    'reason.replacement-patch-invalid': 'An in-place replacement does not apply to its entry',
    'reason.replacement-conflict': 'Two in-place replacements change the same field differently',
    'reason.replacement-content-mismatch': 'The replacement record or content in Tavern differs from the preview. Read the character again.',
    'reason.plan-unsupported': 'This plan was made by an earlier Workshop page; check again',
    'reason.conflict-cache-diverged': 'This Tavern tab\'s cached copy differs from the saved target',
    'reason.conflict-target-exists': 'A target to create already exists in Tavern',
    'reason.conflict-target-changed': 'The saved target changed after it was read',
    'reason.conflict-unclassified': 'Tavern refused the write without naming the changed check',
    'refusalNotWritten': '{reason}, so nothing was written. {recovery}',
    'refusedAfterSubmission': 'The write was sent, but whether it took effect is unknown. {recovery}',
    'recovery.cacheDiverged': 'Save any unsaved edits or reload Tavern, then read the character again and verify the preview before applying.',
    'recovery.preview': 'Read the character again and preview before applying.',
    'recovery.verify': 'Reopen Workshop and read the character to verify before applying again.',
    'recovery.bindingRefused': 'Wait until Tavern finishes saving its settings (reload Tavern if this keeps happening), then read the character again and apply to finish linking the Workshop worldbook.',
    'recovery.savePending': 'Wait until Tavern finishes saving, then read the character again and verify the preview before applying.',
    'recovery.saveUnconfirmed': 'Tavern could not confirm an earlier save. Reload Tavern, then read the character again and verify the preview before applying.',
    'recovery.otherWriter': 'Another Workshop tab tried to change Tavern settings at the same time. Wait until it is done, then read the character again and verify the preview before applying.',
    'recovery.newCharacter': 'Tavern is creating a new character. Save it and open it, then read the character again and apply.',
    'recovery.exclusiveWrite': 'This browser blocks the storage Workshop needs to write Tavern settings safely. Allow site storage for Tavern, reload it, then apply again.',
    'bindingNotWritten': 'The character worldbook binding was not written. {recovery}',
    'refusal.character-scripts-namesake': 'Tavern was not modified. Tavern Helper before 4.11 cannot tell this character from another with the same name, so its script save could reach the other card. Update Tavern Helper or rename one of the characters, then read the character again.',
    'refusal.character-regexes-unsynchronized': 'Tavern was not modified. Character Regexes on this page differ from the saved character. Save the character or reload Tavern, then read the character again and preview before applying.',
    'field.primary-worldbooks': 'Character main worldbook entries',
    'field.snapshot-blocked': 'Character readability',
    'diagnosticPackage': ', extension: {packageId}',
    'diagnosticEntry': ', extension: {packageId}, entry: {entryId}',
    'completion.progress': '{confirmed} of {submitted} writes confirmed. {outcome} {recovery}',
    'completion.partialStopped': 'Tavern confirmed all submitted writes ({confirmed}). The remaining writes were never submitted. {outcome} {recovery}',
    'completion.notApplied': 'The failed write ({target}) was not applied. {outcome}',
    'completion.partialChange': 'Tavern holds a partial change.',
    'completion.uncertain': 'Whether {write} took effect is unknown.',
    'completion.write': 'the write ({target})',
    'completion.earlierWrite': 'the earlier write ({target})',
    'completion.earlierWrites': 'earlier writes',
    'completion.unconfirmedWrites': 'the unconfirmed writes',
    'writeTarget.character-regexes': 'character Regexes',
    'writeTarget.character-scripts': 'character scripts',
    'writeTarget.primary-worldbook': 'main worldbook entry switches',
    'writeTarget.managed-worldbook': 'Workshop worldbook',
    'writeTarget.character-binding': 'character worldbook binding',
    'writeTarget.worldbook-deletion': 'Workshop worldbook deletion',
  },
  zh: {
    'failed': '{action}失败：{message}',
    'sessionEnded': 'Tavern 会话已结束，请重新打开 Workshop。',
    'sessionEndedDuringApply': 'Tavern 会话在结果返回前结束，内容可能已部分应用。请重新打开工坊并读取当前角色后再继续。',
    'unfinished': '操作未完成，请重试；若会话已刷新，请重新打开 Workshop。',
    'finalVerificationUnconfirmed': '内容已写入，但最终核对未能确认本地状态与安装目标一致；请重新读取当前角色确认。',
    'finalVerificationUnfinished': '内容已写入，但最终核对未完成；请重新读取当前角色确认。',
    'finalVerificationDrifted': '内容已写入，但保存状态与安装目标不一致，可能被其他脚本或插件改动。酒馆中可能存在部分修改；请重新读取当前角色并预览后再应用。',
    'finalVerificationUnconfirmedWrites': '酒馆已接受保存，但最终核对未能确认：{submitted} 次写入中已确认 {confirmed} 次，其余写入是否生效未知。请重新打开工坊并读取当前角色，确认后再重新应用。',
    'preflightUnfinished': '应用前检查未完成，酒馆未被修改。请重新读取当前角色后重试。',
    'writeConfirmationTimedOut': '保存确认超时，后续调整已停止，但酒馆仍可能完成当前操作，结束前已阻止再次保存。请保持酒馆开启，之后重新读取当前角色确认结果。',
    'runtimeVerificationFailed': 'Tavern 运行环境未能完成安全校验，未应用；请重试，仍失败请附诊断信息反馈。',
    'partialChange': ' 本地状态可能已部分改变。',
    'diagnostic': ' 诊断阶段：{stage}{field}{reason}。',
    'diagnosticField': '，字段：{field}',
    'diagnosticReason': '，原因：{reason}',
    'textSegmentLimit': '单段文字长度超过 {limit} 个 Unicode 码点上限',
    'action.capture': '读取角色',
    'action.prepare': '准备',
    'action.apply': '保存',
    'action.cancel': '取消',
    'action.inspect': '安装检查',
    'action.prepare-maintenance': '准备修复',
    'action.prepare-reset': '准备初始化',
    'action.prepare-global-reset': '准备恢复出厂设置',
    'action.apply-maintenance': '修复',
    'maintenanceUnsupported': '当前道渊酒馆脚本不支持检查或修复工坊安装，请更新后重新加载酒馆。',
    'maintenanceInspectionExpired': '安装列表已过期，请重新检查后再选择修复。',
    'maintenanceRepairIncomplete': '此修复会使当前角色的工坊安装仍未解决，请重新检查并选择完整修复。',
    'controller.apply-outcome-unknown': '等待酒馆确认超时，内容可能已部分应用。请重新打开工坊并读取当前角色，确认后再操作。',
    'controller.busy': '另一个操作仍在进行。',
    'controller.cancelled': '操作已取消。',
    'controller.host-incompatible': 'Tavern 数据无法安全读取。',
    'hostReadInterrupted': '酒馆未完成读取，请确认已加载完成且网络正常后重新读取。',
    'characterChangedDuringRead': '读取期间角色已切换，请重新读取。',
    'unexpectedReadFailure': '读取角色时发生意外错误。请重试；仍失败请反馈诊断信息。',
    'contentDiffersFromRecord': '酒馆内容与工坊安装记录不一致（可能在工坊外被修改），未应用。请重新读取角色并预览。',
    'thirdPartyContentInvalid': '此角色的 Tavern 数据中有第三方写入的错误条目，无法读取。这并非来自道渊工坊或 Wiki。请检查添加或修改它的脚本或插件，然后重新读取角色。',
    'workshopWorldbookInvalid': '酒馆中有一本工坊世界书已损坏或无法加载，因此未读取当前角色，也未作任何更改。请刷新酒馆后重试；若仍失败，请在工坊的“设置 › 迁移 › 修复”中查看是哪一本，再到酒馆中修复或删除。',
    'controller.input-invalid': '操作数据不完整或不受支持，请重新读取当前角色后重试。',
    'controller.ownership-ambiguous': '无法确认哪些内容由道渊工坊管理。',
    'controller.partial-apply': '写入中途停止，本地状态可能已部分改变。{recovery}',
    'controller.replay': '本次操作已失效，不能重复执行。',
    'controller.session-invalid': 'Tavern 会话已失效。',
    'controller.stale': '本地状态已变化，需要重新读取并预览。',
    'controller.verification-failed': '安装内容或应用计划验证失败。',
    'controller.write-failed': 'Tavern 写入未完成；请重新读取当前角色后再继续。',
    'stage.character-session': '角色会话',
    'stage.ownership-scan': '检查工坊安装记录',
    'stage.content-projection': '读取当前角色内容',
    'stage.snapshot-encoding': '编码角色快照',
    'stage.plan-validation': '核对应用计划',
    'stage.target-materialization': '生成应用目标',
    'stage.action-input': '操作输入校验',
    'stage.artifact-verification': '安装内容验证',
    'stage.apply-preflight': '应用前复核',
    'stage.apply-write': '本地写入',
    'stage.apply-readback': '读取保存结果',
    'stage.apply-final-verification': '最终状态核对',
    'stage.installation-maintenance': '工坊安装维护',
    'field.character-id': '当前角色标识',
    'field.card-name': '角色名称',
    'field.worldbook-bindings': '角色世界书绑定',
    'field.worldbook-names': '世界书索引',
    'field.worldbook-control-entry': '世界书中的工坊记录',
    'field.worldbook-entry': '世界书词条',
    'field.worldbook-entry.strategy.keys-secondary.logic': '世界书副关键词逻辑',
    'field.character-regex': '角色 Regex',
    'field.character-regex.identity': '角色 Regex 标识',
    'field.character-regex.placement': '角色 Regex 匹配位置',
    'field.character-regex.find-regex': '角色 Regex 查找表达式',
    'field.character-regex.replace-string': '角色 Regex 替换文本',
    'field.character-regex.substitute-mode': '角色 Regex 替换模式',
    'field.character-regex.depth': '角色 Regex 深度',
    'field.plan': '应用计划',
    'field.artifacts': '安装内容',
    'field.registry-snapshot': '版本目录校验信息',
    'field.snapshot': '读取的角色数据',
    'field.worldbook': '世界书',
    'field.regexes': '角色 Regex',
    'field.character-scripts': '角色脚本',
    'field.inspection': '安装检查结果',
    'field.repair-selection': '所选修复',
    'field.repair-target': '修复对象',
    'field.replacements': '原位替换',
    'reason.size-limit-exceeded': '数据超过读取容量上限',
    'reason.schema-invalid': '数据格式不符合要求',
    'reason.host-capability-unavailable': '酒馆读取或保存能力不可用',
    'reason.host-request-failed': '请求酒馆失败',
    'reason.host-http-error': '酒馆返回失败状态',
    'reason.host-response-invalid': '酒馆响应格式异常',
    'reason.host-json-invalid': '酒馆响应无法解析为 JSON',
    'reason.host-operation-timeout': '等待酒馆操作超时',
    'reason.worldbook-binding-missing': '角色仍绑定已不存在的工坊世界书',
    'reason.worldbook-missing': '目标世界书不存在',
    'reason.worldbook-name-duplicate': '世界书索引中存在重复名称',
    'reason.worldbook-response-invalid': '世界书数据结构异常',
    'reason.worldbook-entry-invalid': '世界书词条结构异常',
    'reason.settings-response-invalid': '酒馆设置结构异常',
    'reason.settings-json-invalid': '酒馆设置无法解析为 JSON',
    'reason.character-binding-record-duplicate': '当前角色存在重复绑定记录',
    'reason.character-bindings-invalid': '角色绑定记录格式异常',
    'reason.character-bindings-unsynchronized': '角色绑定尚未与保存结果同步',
    'reason.character-scripts-unsynchronized': 'Tavern Helper 中有尚未保存的角色脚本修改',
    'reason.character-scripts-namesake': '4.11 之前的 Tavern Helper 无法区分同名角色；请更新 Tavern Helper 或重命名其中一个角色',
    'reason.character-regexes-unsynchronized': '页面中的角色 Regex 与已保存的角色不一致；请保存角色或刷新酒馆后重新读取',
    'reason.target-scripts-not-writable': '无法准确写入当前角色的 Tavern Helper 脚本',
    'reason.script-id-allocation-exhausted': '无法分配可用的脚本 ID',
    'reason.source-script-ledger-mismatch': '某个工坊脚本与安装记录不一致；若重新读取后仍出现，请备份改动，再到 Tavern Helper 中删除该脚本',
    'reason.source-script-uncovered': '安装方案没有涵盖全部工坊脚本',
    'reason.preserved-script-unavailable': '当前角色中缺少要保留的脚本',
    'reason.signed-script-body-unavailable': '目标脚本的签名内容不可用',
    'reason.character-changed': '读取期间当前角色发生变化',
    'reason.character-unavailable': '当前角色不可用',
    'reason.character-response-invalid': '已保存的角色数据结构异常',
    'reason.snapshot-unavailable': '尚无可用的角色快照',
    'reason.target-not-writable': '目标内容无法按计划安全写入',
    'reason.artifact-invalid': '安装材料校验失败',
    'reason.CRYPTO_UNAVAILABLE': '安全校验能力不可用',
    'reason.CRYPTO_ALGORITHM_UNSUPPORTED': '当前环境不支持所需校验算法',
    'reason.CRYPTO_OPERATION_FAILED': '安全校验运算失败',
    'reason.unexpected-error': '操作发生未分类异常',
    'reason.target-worldbook-entry-not-writable': '目标世界书词条无法按原样写入',
    'reason.target-bindings-not-writable': '目标角色世界书绑定无法按原样写入',
    'reason.regex-id-allocation-exhausted': '无法分配可用的 Regex ID',
    'reason.worldbook-uid-exhausted': '工坊世界书已没有可用的词条 UID',
    'reason.source-regex-ledger-mismatch': '某个工坊 Regex 与安装记录不一致',
    'reason.source-regex-ledger-id-absent': '安装记录中的 ID 下找不到对应的工坊 Regex',
    'reason.source-worldbook-ledger-mismatch': '某个工坊世界书词条与安装记录不一致',
    'reason.source-marker-package-unverified': '酒馆中带标记的扩展没有已验证的发布',
    'reason.source-marker-regex-mismatch': '某个带标记的工坊 Regex 与签名发布不一致',
    'reason.source-marker-worldbook-mismatch': '某个带标记的工坊世界书词条与签名发布不一致',
    'reason.source-marker-kind-mismatch': '某个带标记的工坊条目类型不符',
    'reason.source-marker-regex-uncovered': '某个带标记的工坊 Regex 不在应用计划中',
    'reason.source-marker-worldbook-uncovered': '某个世界书词条带有工坊标记但不属于本次安装；请删除、移回工坊世界书，或在名称带标记时重命名，然后重新读取当前角色',
    'reason.preserved-regex-unavailable': '当前角色中缺少要保留的 Regex',
    'reason.preserved-worldbook-unavailable': '当前角色中缺少要保留的世界书词条',
    'reason.preserved-regex-ledger-mismatch': '要保留的 Regex 不是安装记录中的那一个',
    'reason.target-regex-id-unavailable': '目标 Regex 没有可用的 ID',
    'reason.target-regex-id-duplicate': '两个目标 Regex 使用了相同 ID',
    'reason.target-regex-local-collision': '目标 Regex ID 已被本地内容占用',
    'reason.signed-regex-body-unavailable': '目标 Regex 的签名内容不可用',
    'reason.signed-worldbook-body-unavailable': '目标世界书词条的签名内容不可用',
    'reason.readback-mismatch': '已保存内容与安装目标不一致',
    'reason.readback-uncomparable': '已保存内容无法与安装目标比较',
    'reason.readback-unreadable': '无法读回已保存内容',
    'reason.session-closed': '核对期间 Tavern 会话已关闭',
    'reason.session-reloaded': '核对期间 Tavern 页面已重新加载',
    'reason.inspection-expired': '安装检查结果已过期',
    'reason.repair-unsupported': '此安装不提供所选修复',
    'reason.repair-postcondition': '这些修复会让当前角色仍处于未解决状态',
    'reason.replacement-target-unavailable': '要原位替换的条目不在已安装的版本或角色卡中',
    'reason.replacement-original-unavailable': '无法读取要原位替换的条目原文，因此不能修改它',
    'reason.replacement-original-unreachable': '无法下载要原位替换的条目原文，请检查网络后重试',
    'reason.replacement-patch-invalid': '某个原位替换无法应用到它的条目',
    'reason.replacement-conflict': '两个原位替换以不同方式修改了同一字段',
    'reason.replacement-content-mismatch': '酒馆中的原位替换记录或内容与预览不一致，请重新读取角色卡。',
    'reason.plan-unsupported': '此方案由较早的工坊页面生成；请重新检查',
    'reason.conflict-cache-diverged': '当前酒馆标签页中的缓存副本与已保存内容不一致',
    'reason.conflict-target-exists': '要创建的目标已存在于酒馆中',
    'reason.conflict-target-changed': '已保存的目标在读取后发生了变化',
    'reason.conflict-unclassified': '酒馆拒绝了写入，但未说明是哪项检查发生变化',
    'refusalNotWritten': '{reason}，未写入任何修改。{recovery}',
    'refusedAfterSubmission': '写入已发送，但是否生效未知。{recovery}',
    'recovery.cacheDiverged': '请先保存当前修改或刷新酒馆，再重新读取当前角色，核对预览后再应用。',
    'recovery.preview': '请重新读取当前角色，核对预览后再应用。',
    'recovery.verify': '请重新打开工坊并读取当前角色，确认后再应用。',
    'recovery.bindingRefused': '请等待酒馆保存完设置（若反复出现请刷新酒馆），然后重新读取当前角色并应用，以完成工坊世界书的绑定。',
    'recovery.savePending': '请等待酒馆保存完成，然后重新读取当前角色，核对预览后再应用。',
    'recovery.saveUnconfirmed': '酒馆无法确认之前的一次保存。请刷新酒馆，然后重新读取当前角色，核对预览后再应用。',
    'recovery.otherWriter': '另一个工坊标签页同时尝试修改酒馆设置。请等待其完成，然后重新读取当前角色，核对预览后再应用。',
    'recovery.newCharacter': '酒馆正在创建新角色。请先保存并打开该角色，然后重新读取当前角色并应用。',
    'recovery.exclusiveWrite': '此浏览器阻止了工坊安全写入酒馆设置所需的存储。请允许酒馆使用站点存储并刷新酒馆，然后再次应用。',
    'bindingNotWritten': '角色世界书绑定未写入。{recovery}',
    'refusal.character-scripts-namesake': '酒馆未被修改。4.11 之前的 Tavern Helper 无法区分同名角色，脚本保存可能写入另一个角色。请更新 Tavern Helper 或重命名其中一个角色，然后重新读取当前角色。',
    'refusal.character-regexes-unsynchronized': '酒馆未被修改。页面中的角色 Regex 与已保存的角色不一致。请保存角色或刷新酒馆，然后重新读取当前角色并预览后再应用。',
    'field.primary-worldbooks': '角色主世界书词条',
    'field.snapshot-blocked': '角色可读状态',
    'diagnosticPackage': '，扩展：{packageId}',
    'diagnosticEntry': '，扩展：{packageId}，条目：{entryId}',
    'completion.progress': '{submitted} 次写入中已确认 {confirmed} 次。{outcome}{recovery}',
    'completion.partialStopped': '已提交的 {confirmed} 次写入均已确认，其余未提交。{outcome}{recovery}',
    'completion.notApplied': '失败的写入（{target}）未生效。{outcome}',
    'completion.partialChange': '酒馆中已有部分修改。',
    'completion.uncertain': '{write}是否生效未知。',
    'completion.write': '写入（{target}）',
    'completion.earlierWrite': '先前的写入（{target}）',
    'completion.earlierWrites': '先前的写入',
    'completion.unconfirmedWrites': '未确认的写入',
    'writeTarget.character-regexes': '角色 Regex',
    'writeTarget.character-scripts': '角色脚本',
    'writeTarget.primary-worldbook': '主世界书词条开关',
    'writeTarget.managed-worldbook': '工坊世界书',
    'writeTarget.character-binding': '角色世界书绑定',
    'writeTarget.worldbook-deletion': '删除工坊世界书',
  },
});

type TavernActionMessageKey = keyof typeof tavernActionMessages.en;
type TavernActionText = (key: TavernActionMessageKey, parameters?: Readonly<Record<string, string | number>>) => string;
type WriteCompletion = NonNullable<ReturnType<typeof workshopTavernApplyCompletion>>;

/**
 * Guidance for a refusal whose owner named a guard the user can act on: a
 * save still running clears by waiting, an unconfirmed one only by a Tavern
 * reload. Any other origin keeps the guidance of its public reason.
 */
const conflictRecoveries: Partial<Readonly<Record<WorkshopTavernConflictOrigin, TavernActionMessageKey>>> = {
  'settings-save-pending': 'recovery.savePending',
  'settings-save-compressing': 'recovery.savePending',
  'worldbook-save-pending': 'recovery.savePending',
  'character-save-pending': 'recovery.savePending',
  'settings-save-indeterminate': 'recovery.saveUnconfirmed',
  'worldbook-save-indeterminate': 'recovery.saveUnconfirmed',
  'character-save-indeterminate': 'recovery.saveUnconfirmed',
  'write-claim-unconfirmed': 'recovery.saveUnconfirmed',
  'write-claim-superseded': 'recovery.otherWriter',
  'new-character-editor': 'recovery.newCharacter',
  'exclusive-write-unavailable': 'recovery.exclusiveWrite',
};

function conflictRecovery(error: WorkshopTavernBridgeActionError): TavernActionMessageKey | null {
  const conflict = error.evidence?.conflict;
  return conflict?.status === 'recorded' ? conflictRecoveries[conflict.origin] ?? null : null;
}

/** Whether the refusal's owner named the guard, so the public reason's catch-all guidance is not needed. */
function conflictAttributed(error: WorkshopTavernBridgeActionError): boolean {
  return error.evidence?.conflict?.status === 'recorded';
}

function writeWasNotApplied(outcome: WriteCompletion['writes'][number]['outcome'] | undefined): boolean {
  return outcome === 'conflict-not-applied' || outcome === 'not-submitted';
}

function formatDiagnostic(
  diagnostic: WorkshopTavernFailureDiagnostic | undefined,
  text: TavernActionText,
): string {
  if (diagnostic === undefined) return '';
  const field = diagnostic.field === undefined
    ? ''
    : text('diagnosticField', { field: text(`field.${diagnostic.field}`) });
  const reason = diagnostic.reason === 'size-limit-exceeded'
    && (diagnostic.field === 'character-regex.find-regex' || diagnostic.field === 'character-regex.replace-string')
    ? text('diagnosticReason', { reason: text('textSegmentLimit', { limit: WORKSHOP_CONTENT_LIMITS.text }) })
    : diagnostic.reason === undefined ? '' : text('diagnosticReason', { reason: text(`reason.${diagnostic.reason}`) });
  const subject = diagnostic.packageId === undefined
    ? ''
    : diagnostic.entryId === undefined
      ? text('diagnosticPackage', { packageId: diagnostic.packageId })
      : text('diagnosticEntry', { packageId: diagnostic.packageId, entryId: diagnostic.entryId });
  return text('diagnostic', {
    stage: text(`stage.${diagnostic.stage}`),
    field,
    reason: reason + subject,
  });
}

/**
 * Guidance from the host's write completion when it is a partial or unknown
 * one: a known partial change is never presented as unknown, and an unknown
 * completion never as safe to retry. Null when the host sent no completion.
 */
function formatApplyCompletion(
  persistence: WriteCompletion | null,
  recovery: string,
  text: TavernActionText,
): string | null {
  const failed = persistence?.writes.at(-1);
  if (persistence === null || failed === undefined) return null;
  const { completion, writes, confirmedWriteCount: confirmed, omittedWriteCount } = persistence;
  if (completion !== 'partial-confirmed' && completion !== 'partial-unknown' && completion !== 'unknown') return null;
  const submitted = writes.length + omittedWriteCount;

  let outcome: string;
  if (completion === 'partial-confirmed') {
    outcome = text('completion.partialChange');
    if (failed.outcome === 'confirmed') return text('completion.partialStopped', { confirmed, recovery, outcome });
  } else {
    const unknownWrites = writes.filter((write) => write.outcome === 'unknown');
    const totalUnknown = submitted - confirmed - (writeWasNotApplied(failed.outcome) ? 1 : 0);
    let write: string;
    if (totalUnknown === 1 && unknownWrites.length === 1) {
      const uncertain = unknownWrites[0]!;
      write = text(uncertain === failed ? 'completion.write' : 'completion.earlierWrite', {
        target: text(`writeTarget.${uncertain.target}`),
      });
    } else {
      write = text(unknownWrites.includes(failed) ? 'completion.unconfirmedWrites' : 'completion.earlierWrites');
    }
    outcome = text('completion.uncertain', { write });
  }
  if (writeWasNotApplied(failed.outcome)) {
    outcome = text('completion.notApplied', { target: text(`writeTarget.${failed.target}`), outcome });
  }
  return text('completion.progress', { confirmed, submitted, outcome, recovery });
}

/**
 * Workshop validates what it writes, and content it owns fails with a source-*
 * reason, so stored content its read model rejects was written or edited by
 * something else. A current runtime skips such content; this wording reaches
 * pages connected to a Scripts runtime released before that.
 */
function isThirdPartyContentFailure({ stage, field, reason }: NonNullable<
  WorkshopTavernBridgeActionError['diagnostic']
>): boolean {
  return stage === 'content-projection'
    && (field?.startsWith('worldbook-entry') === true
      || field?.startsWith('character-regex') === true
      || field === 'character-scripts')
    && (reason === 'schema-invalid' || reason === 'worldbook-entry-invalid');
}

/**
 * A Workshop book that is malformed, or that Tavern's own loader returned
 * nothing for, stops the ownership scan of every card. The failure does not say which book; the installation check does.
 */
function isWorkshopWorldbookInvalid({ stage, field, reason }: WorkshopTavernFailureDiagnostic): boolean {
  return stage === 'ownership-scan' && field === 'worldbook-control-entry'
    && (reason === 'worldbook-response-invalid' || reason === 'schema-invalid');
}

function hostReadFailureMessageKey(
  { controllerCode, diagnostic }: WorkshopTavernBridgeActionError,
): TavernActionMessageKey {
  const reason = diagnostic?.reason;
  if (diagnostic?.stage === 'installation-maintenance') {
    switch (reason) {
      case 'host-capability-unavailable': return 'maintenanceUnsupported';
      case 'inspection-expired': return 'maintenanceInspectionExpired';
      case 'repair-postcondition': return 'maintenanceRepairIncomplete';
    }
  }
  if (reason?.startsWith('source-') === true) return 'contentDiffersFromRecord';
  if (controllerCode === 'host-incompatible') {
    if (diagnostic !== undefined && isThirdPartyContentFailure(diagnostic)) return 'thirdPartyContentInvalid';
    if (diagnostic !== undefined && isWorkshopWorldbookInvalid(diagnostic)) return 'workshopWorldbookInvalid';
    switch (reason) {
      case 'host-operation-timeout':
      case 'host-request-failed':
      case 'host-http-error':
      case 'host-response-invalid':
      case 'host-json-invalid':
        return 'hostReadInterrupted';
      case 'character-changed': return 'characterChangedDuringRead';
      case 'unexpected-error': return 'unexpectedReadFailure';
    }
  }
  return `controller.${controllerCode}`;
}

/** Rendered where the failure is shown so the copy follows the viewer's locale. */
export function presentWorkshopTavernActionError(
  action: WorkshopTavernBridgeOperation,
  error: unknown,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const text = (key: TavernActionMessageKey, parameters?: Readonly<Record<string, string | number>>) => (
    translate(tavernActionMessages, locale, key, parameters)
  );
  const failed = (message: string) => text('failed', { action: text(`action.${action}`), message });
  if (error instanceof WorkshopTavernSessionTerminatedError) {
    // A pending apply may have written before the session ended; never imply it did not.
    return failed(text(
      isWorkshopTavernMutationOperation(error.interruptedOperation) ? 'sessionEndedDuringApply' : 'sessionEnded',
    ));
  }
  if (error instanceof WorkshopTavernBridgeTransportError && error.reason === 'unsupported') {
    return failed(text('maintenanceUnsupported'));
  }
  if (!(error instanceof WorkshopTavernBridgeActionError)) return failed(text('unfinished'));
  // A retry repeats the refusal until the user changes Tavern, so it names the change instead.
  if (!error.partial && isWorkshopTavernLocalStateRefusal(error.diagnostic)) {
    return failed(text(`refusal.${error.diagnostic.reason}`))
      + formatDiagnostic({ ...error.diagnostic, reason: undefined }, text);
  }
  const persistence = workshopTavernApplyCompletion(error);
  if (error.partial && error.diagnostic?.stage === 'apply-write'
    && error.diagnostic.reason === 'host-operation-timeout' && persistence?.completion !== 'partial-confirmed'
    && error.evidence?.hostRead?.status !== 'timed-out'
    && !writeWasNotApplied(persistence?.writes.at(-1)?.outcome)) {
    return failed(text('writeConfirmationTimedOut')) + formatDiagnostic(error.diagnostic, text);
  }
  if (
    error.controllerCode === 'partial-apply'
    && error.diagnostic?.stage === 'apply-final-verification'
  ) {
    // A write Tavern acknowledged stays unconfirmed until the final comparison
    // matches, so a host that reports one never says the content was written.
    if (persistence?.completion === 'unknown' || persistence?.completion === 'partial-unknown') {
      return failed(text('finalVerificationUnconfirmedWrites', {
        confirmed: persistence.confirmedWriteCount,
        submitted: persistence.writes.length + persistence.omittedWriteCount,
      })) + formatDiagnostic(error.diagnostic, text);
    }
    // A mismatch proves the saved state is not the target, but not that a later
    // local change caused it; unreadable readback and session invalidation
    // never reached a comparison.
    const outcome = isWorkshopTavernFinalReadbackDrift(error)
      ? text('finalVerificationDrifted')
      : error.diagnostic.reason === undefined
        || error.diagnostic.reason === 'unexpected-error'
        || error.diagnostic.reason === 'readback-uncomparable'
        ? text('finalVerificationUnconfirmed')
        : text('finalVerificationUnfinished');
    return failed(outcome) + formatDiagnostic(error.diagnostic, text);
  }
  const cacheDiverged = error.diagnostic?.reason === 'conflict-cache-diverged';
  // The binding admission refuses while a native settings save is pending or
  // its outcome is unknown, as well as after a changed card or link. A v13
  // host names which guard refused; an older one states none of these apart,
  // and only a Tavern reload ends an unknown save.
  // A repair's binding write unlinks, so its refusal keeps the usual guidance.
  const bindingRefused = action === 'apply' && error.diagnostic?.field === 'worldbook-bindings'
    && error.diagnostic.reason === 'conflict-target-changed';
  const afterSubmission = !error.partial && isWorkshopTavernRefusalAfterSubmission(error.evidence?.conflict);
  const uncertain = persistence?.completion === 'unknown' || persistence?.completion === 'partial-unknown' || afterSubmission;
  const named = conflictRecovery(error);
  const recovery = text(named ?? (cacheDiverged
    ? 'recovery.cacheDiverged'
    : bindingRefused && !conflictAttributed(error)
      ? 'recovery.bindingRefused'
      : uncertain ? 'recovery.verify' : 'recovery.preview'));
  // A refusal while draining a submitted save's requests never reads as unwritten.
  if (afterSubmission) {
    return failed(text('refusedAfterSubmission', { recovery })) + formatDiagnostic(error.diagnostic, text);
  }
  if (cacheDiverged && !error.partial) {
    return failed(text('refusalNotWritten', { reason: text('reason.conflict-cache-diverged'), recovery }))
      + formatDiagnostic({ ...error.diagnostic, reason: undefined }, text);
  }
  if (bindingRefused && !error.partial) {
    return failed(text('bindingNotWritten', { recovery })) + formatDiagnostic(error.diagnostic, text);
  }
  // A guard with its own recovery keeps it when nothing was written, as when
  // a repair's first write meets a settings save; re-previewing alone cannot
  // clear a save whose outcome is unknown.
  if (named !== null && !error.partial && error.diagnostic?.reason !== undefined) {
    return failed(text('refusalNotWritten', { reason: text(`reason.${error.diagnostic.reason}`), recovery }))
      + formatDiagnostic({ ...error.diagnostic, reason: undefined }, text);
  }
  const diagnostic = formatDiagnostic(error.diagnostic, text);
  const completion = formatApplyCompletion(persistence, recovery, text);
  if (completion !== null) return failed(completion) + diagnostic;
  if (cacheDiverged || error.controllerCode === 'partial-apply') {
    return failed(text('controller.partial-apply', { recovery })) + diagnostic;
  }
  const partial = error.partial && error.controllerCode !== 'apply-outcome-unknown' ? text('partialChange') : '';
  const message = error.controllerCode === 'write-failed' && !error.partial
    ? text('preflightUnfinished')
    : error.controllerCode === 'host-incompatible' && error.diagnostic?.stage === 'artifact-verification'
      ? text('runtimeVerificationFailed')
      : text(hostReadFailureMessageKey(error));
  return failed(message) + diagnostic + partial;
}
