<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue';
import type { AtomicField } from '@daoyuan/catalog/opening/directory';
import type { Fortune, Technique } from '@daoyuan/catalog/opening/contracts';
import type { OpeningDraft } from '@daoyuan/catalog/opening/rules';
import { DEFAULT_OPENING_CORE_VERSION, formatCardCoreVersionLabel } from '@daoyuan/catalog/versioning/cards';
import { useCharacterCreator, type CharacterCreatorOptions } from '../composables/use-character-creator';
import AtomicPicker from './AtomicPicker.vue';
import CcIcon from './CcIcon.vue';
import PresetButton from './PresetButton.vue';
import CompanionsStep from './CompanionsStep.vue';
import ConflictDialog from './ConflictDialog.vue';
import HelpHint from './HelpHint.vue';
import OpeningOverview from './OpeningOverview.vue';
import PresetGallery from './PresetGallery.vue';
import ProtagonistForm from './ProtagonistForm.vue';
import SaveDialog from './SaveDialog.vue';
import TrainingStep from './TrainingStep.vue';
import { steps, atomicLabels } from './fields';
import PresetField from './PresetField.vue';

const props = defineProps<{ options: CharacterCreatorOptions }>();
const { host, directoryClient } = props.options;
const {
  draft, step, selectedCompanion, directory, saved, saveError, blockingError, status,
  busy, pending, targetChanged, externalChange, history, conflict, skipped, issues, canEdit,
  edit, flush, applyPreset, applyAtom, resolveConflicts, changeMode, undo, run, reload, reset, reportError,
} = useCharacterCreator(props.options);
type PresetPage = { kind: 'gallery' } | { kind: 'atomic'; field: AtomicField; apply?: (value: unknown) => void };
const presetPage = shallowRef<PresetPage | null>(null);
const presetHeading = ref<HTMLElement>();
const presetTitleId = useId();
const presetTitle = computed(() => presetPage.value?.kind === 'atomic' ? `${atomicLabels[presetPage.value.field] ?? '字段'}预设` : '工坊预设');
let returnFocus: HTMLElement | null = null;
let returnScroll = 0;
const saveDialog = ref(false);
const accessExpanded = ref(false);
const accessContainer = ref<HTMLElement>();
const accessClose = ref<HTMLButtonElement>();
const accessVisible = computed(() => accessExpanded.value && directory.value.status === 'access-required');
let accessTrigger: HTMLElement | null = null;
const editorHeading = ref<HTMLElement>();
const content = ref<HTMLElement>();
const stepNavigation = ref<HTMLElement>();
const version = host.target?.coreVersion ?? DEFAULT_OPENING_CORE_VERSION;
const saveLabel = computed(() => targetChanged.value ? '聊天已切换' : externalChange.value ? '另一窗口有更新' : saveError.value || blockingError.value ? '草稿保存遇到问题' : !host.target ? '仅在本页编辑' : saved.value ? '草稿已存本机' : '正在保存草稿…');
let unmountAccess: (() => void) | undefined;
onMounted(() => { if (accessContainer.value) unmountAccess = directoryClient.mountAccess(accessContainer.value); });
onBeforeUnmount(() => unmountAccess?.());
watch(() => directory.value.status, (value) => { if (value === 'ready' && accessExpanded.value) void closeAccess(); });
function sourceUrl(packageId: string, releaseVersion: string) { return new URL(`/workshop/packages/${encodeURIComponent(packageId)}/releases/${encodeURIComponent(releaseVersion)}`, props.options.workshopOrigin).href; }
function refreshDirectory() { void directoryClient.refresh().catch(() => undefined); }
async function showAccess() {
  flush();
  accessTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  accessExpanded.value = true;
  await nextTick();
  if (content.value) content.value.scrollTop = 0;
  accessClose.value?.focus({ preventScroll: true });
}
async function closeAccess() {
  accessExpanded.value = false;
  await nextTick();
  (accessTrigger?.isConnected ? accessTrigger : presetHeading.value)?.focus({ preventScroll: true });
}
async function goToStep(index: number, problemField?: string) {
  step.value = index; presetPage.value = null; accessExpanded.value = false;
  await nextTick();
  const fieldId = problemField?.startsWith('protagonist.') ? `cc-${problemField.slice('protagonist.'.length)}` : undefined;
  const input = fieldId ? document.getElementById(fieldId) : null;
  (input ?? editorHeading.value)?.focus({ preventScroll: true });
  if (input) input.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  else if (content.value && stepNavigation.value) {
    content.value.scrollTop = 0;
    content.value.scrollTop = stepNavigation.value.getBoundingClientRect().top - content.value.getBoundingClientRect().top;
  }
}
async function openPresets(page: PresetPage) {
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  returnScroll = content.value?.scrollTop ?? 0;
  presetPage.value = page;
  void directoryClient.load().catch(() => undefined);
  await nextTick();
  presetHeading.value?.focus({ preventScroll: true });
  if (content.value) content.value.scrollTop = 0;
}
function openField(field: AtomicField, apply?: (value: unknown) => void) {
  void openPresets({ kind: 'atomic', field, apply });
}
async function closePresets() {
  presetPage.value = null;
  accessExpanded.value = false;
  await nextTick();
  (returnFocus?.isConnected ? returnFocus : editorHeading.value)?.focus({ preventScroll: true });
  if (content.value) content.value.scrollTop = returnScroll;
}
async function openSaveDialog() {
  if (presetPage.value) await closePresets();
  flush();
  saveDialog.value = true;
}
function reloadDraft() {
  presetPage.value = null;
  accessExpanded.value = false;
  reload();
  void goToStep(step.value);
}
function selectPreset(preset: Parameters<typeof applyPreset>[0]) {
  if (applyPreset(preset)) void closePresets();
}
function selectAtom(field: AtomicField, value: unknown) {
  if (!canEdit.value) return;
  try {
    if (presetPage.value?.kind === 'atomic' && presetPage.value.apply) {
      presetPage.value.apply(value);
      status.value = '已填入正在编辑的字段，保存后生效。';
      void closePresets();
    } else if (applyAtom(field, value, step.value === 2 ? 'companion' : 'protagonist')) {
      void closePresets();
    }
  } catch (error) { reportError(error); }
}
function confirmConflicts(resolutions: Readonly<Record<string, 'keep' | 'replace'>>) {
  if (resolveConflicts(resolutions) && presetPage.value) void closePresets();
}
function escapePresets(event: KeyboardEvent) {
  if (presetPage.value && !conflict.value && !saveDialog.value && !event.defaultPrevented) {
    event.preventDefault();
    void closePresets();
  }
}
function randomChange(next: OpeningDraft, rolled: boolean) {
  if (!canEdit.value) return;
  if (rolled) history.value = [];
  draft.value = next; flush();
  status.value = rolled ? '已完成本次抽取。抽取不会返还次数。' : '已更新原版气运选择。';
}
function replaceItem(kind: 'techniques' | 'fortunes', index: number, item: Technique | Fortune) {
  edit((next) => { next.protagonist[kind][index] = item; }, true);
  status.value = '已保存这项设定，可撤销。';
}
function removeItem(kind: 'techniques' | 'fortunes', index: number) { edit((next) => { next.protagonist[kind].splice(index, 1); }, true); status.value = '已删除这项设定，可撤销。'; }
function removeCompanion(index: number) { edit((next) => { next.companions.splice(index, 1); }, true); selectedCompanion.value = draft.value.companions.length ? Math.min(index, draft.value.companions.length - 1) : undefined; status.value = '已删除道侣，可撤销。'; }
function switchOpening(kind: 'fixed' | 'generated') {
  if (kind === draft.value.opening.kind) return;
  edit((next) => { const text = next.opening.kind === 'fixed' ? next.opening.text : next.opening.scene; next.opening = kind === 'fixed' ? { kind, text } : { kind, scene: text }; }, true);
  status.value = '已切换开场方式，正文保留，可撤销。';
}
</script>

<template>
  <div
    class="cc-root"
    @keydown.esc="escapePresets"
  >
    <header
      class="cc-header"
      :class="{ 'cc-header--preset': presetPage }"
    >
      <div
        v-if="presetPage"
        class="cc-header__page"
      >
        <button
          type="button"
          class="cc-icon-button"
          aria-label="返回编辑"
          title="返回编辑"
          @click="closePresets"
        >
          <CcIcon name="back" />
        </button>
        <h1
          :id="presetTitleId"
          ref="presetHeading"
          class="cc-header__title"
          :title="presetTitle"
          tabindex="-1"
        >
          {{ presetTitle }}
        </h1>
      </div>
      <a
        v-else
        class="cc-brand"
        href="#"
        aria-label="重塑仙缘，返回人物与模式"
        @click.prevent="goToStep(0)"
      >重塑仙缘</a>
      <div class="cc-header__actions">
        <HelpHint
          v-if="presetPage"
          :label="presetTitle"
          align="end"
        >
          {{ presetPage.kind === 'gallery' ? '完整开局会替换当前全部设置；局部组合只应用它包含的字段。应用后立即生效，可撤销。' : '「选用」会直接写入对应字段；功法、气运与道侣会「添加」到列表。应用后立即生效，可撤销。' }}
        </HelpHint>
        <span
          v-else
          class="cc-header__status"
        >v{{ formatCardCoreVersionLabel(version) }} · {{ saved ? '草稿已存本机' : host.target ? '草稿' : '自由编辑' }}</span>
        <PresetButton
          v-show="!presetPage"
          label="工坊预设"
          @click="openPresets({ kind: 'gallery' })"
        />
        <button
          type="button"
          :class="presetPage ? 'cc-icon-button' : 'cc-text-button'"
          aria-label="保存与导入"
          title="保存与导入"
          @click="openSaveDialog"
        >
          <CcIcon name="save" /><span v-if="!presetPage">保存</span>
        </button>
      </div>
    </header>
    <div
      ref="content"
      class="cc-content"
      :class="{ 'cc-content--access': accessVisible }"
    >
      <div
        v-if="!host.target"
        class="cc-global-note"
      >
        {{ host.initialError || '未检测到聊天目标。可以编辑与导出，但无法保存或开始游戏；请在角色卡的初始聊天中打开创建器。' }}
      </div>
      <div
        v-if="targetChanged"
        class="cc-global-note"
        role="alert"
      >
        聊天目标已变化，这份草稿已停止保存与提交。请在新聊天中重新打开创建器。
      </div>
      <div
        v-if="externalChange"
        class="cc-global-note"
        role="status"
      >
        <p>另一个窗口更新了这个聊天的草稿。当前编辑内容仍然保留；如需保留，请先导出，再重新载入。</p>
        <button
          type="button"
          class="cc-button"
          @click="reloadDraft"
        >
          重新载入草稿
        </button>
      </div>
      <div
        v-if="blockingError || saveError"
        class="cc-global-note"
        role="status"
      >
        <p>{{ blockingError || saveError }}</p>
        <button
          type="button"
          class="cc-text-button"
          aria-label="保存与导入"
          title="保存与导入"
          @click="openSaveDialog"
        >
          保存与导入
        </button>
      </div>
      <section
        v-if="pending"
        class="cc-pending"
        aria-labelledby="cc-pending-heading"
      >
        <p class="cc-eyebrow">
          未完成的开局
        </p>
        <h2 id="cc-pending-heading">
          上次开局还没有完成
        </h2>
        <p>当前配置已冻结。可以继续完成这次开局，或换用新的世界书重新尝试。</p>
        <div class="cc-editor-actions">
          <button
            type="button"
            class="cc-button cc-button--primary"
            :disabled="busy || targetChanged"
            @click="run('resume')"
          >
            {{ busy ? '正在核对…' : '继续开局' }}
          </button>
          <button
            type="button"
            class="cc-button cc-button--quiet"
            :disabled="busy || targetChanged"
            @click="run('retry')"
          >
            换世界书重试
          </button>
        </div>
      </section>
      <main
        v-show="presetPage"
        class="cc-preset-page"
        :class="{ 'cc-preset-page--access': accessVisible }"
        :aria-labelledby="presetTitleId"
      >
        <div
          v-show="accessVisible"
          class="cc-access"
        >
          <div class="cc-section-heading">
            <h2>工坊访问验证</h2>
            <button
              ref="accessClose"
              type="button"
              class="cc-icon-button"
              aria-label="返回预设"
              @click="closeAccess"
            >
              <CcIcon name="close" />
            </button>
          </div>
          <div
            ref="accessContainer"
            class="cc-access__frame"
          />
        </div>
        <div v-show="!accessVisible">
          <PresetGallery
            v-if="presetPage?.kind === 'gallery'"
            :state="directory"
            :disabled="!canEdit"
            :source-url="sourceUrl"
            @select="selectPreset"
            @refresh="refreshDirectory"
            @access="showAccess"
          />
          <AtomicPicker
            v-else-if="presetPage?.kind === 'atomic'"
            :state="directory"
            :step="step"
            :mode="draft.mode"
            :field="presetPage.field"
            :target-name="presetPage.apply ? '正在编辑的道侣' : selectedCompanion === undefined ? undefined : draft.companions[selectedCompanion]?.name"
            :disabled="!canEdit"
            :source-url="sourceUrl"
            @select="selectAtom"
            @refresh="refreshDirectory"
            @access="showAccess"
          />
        </div>
      </main>
      <div
        v-show="!presetPage"
        class="cc-workspace"
      >
        <nav
          ref="stepNavigation"
          class="cc-steps"
          aria-label="开局创建步骤"
        >
          <button
            v-for="(item, index) in steps"
            :key="item.title"
            type="button"
            :aria-current="step === index ? 'step' : undefined"
            :class="{ 'cc-steps__visited': index < step }"
            @click="goToStep(index)"
          >
            <span class="cc-steps__number">0{{ index + 1 }}</span>
            <span>{{ item.title }}</span>
          </button>
        </nav>
        <main
          class="cc-editor"
        >
          <div class="cc-editor__heading">
            <div class="cc-editor__title-row">
              <h1
                ref="editorHeading"
                tabindex="-1"
              >
                {{ steps[step]!.title }}
              </h1>
              <PresetButton
                v-if="step === 0"
                :disabled="!canEdit"
                label="人物资料预设"
                @click="openField('protagonist')"
              />
            </div>
          </div>
          <ProtagonistForm
            v-if="step === 0"
            :draft="draft"
            :version="version"
            :disabled="!canEdit"
            @mode="changeMode"
            @field="openField"
            @input="(key, value) => edit((next) => { next.protagonist[key] = value; })"
            @random="randomChange"
            @error="reportError"
          />
          <TrainingStep
            v-else-if="step === 1"
            :draft="draft"
            :version="version"
            :disabled="!canEdit"
            @add="(kind, item) => applyAtom(`protagonist.${kind}`, item)"
            @replace="replaceItem"
            @remove="removeItem"
            @field="openField"
            @random="randomChange"
            @error="reportError"
          />
          <CompanionsStep
            v-else-if="step === 2"
            :draft="draft"
            :selected="selectedCompanion"
            :disabled="!canEdit"
            @select="selectedCompanion = $event"
            @add="applyAtom('companions', $event, 'companion')"
            @update="applyAtom('companion', $event, 'companion')"
            @remove="removeCompanion"
            @field="openField"
          />
          <template v-else-if="step === 3">
            <div class="cc-opening-kind">
              <div
                class="cc-segmented"
                role="group"
                aria-label="开场方式"
              >
                <button
                  type="button"
                  :aria-pressed="draft.opening.kind === 'generated'"
                  :disabled="!canEdit"
                  @click="switchOpening('generated')"
                >
                  情景生成
                </button>
                <button
                  type="button"
                  :aria-pressed="draft.opening.kind === 'fixed'"
                  :disabled="!canEdit"
                  @click="switchOpening('fixed')"
                >
                  固定开场
                </button>
              </div>
              <HelpHint
                label="开场方式"
                align="end"
              >
                情景生成：写下故事发生的情景，首轮会结合所有人物设定生成；留空则只根据人物设定生成。固定开场：这段文字会原样作为首轮正文，按纯文本处理。
              </HelpHint>
            </div>
            <PresetField
              v-slot="{ id }"
              :label="draft.opening.kind === 'generated' ? '开场情景' : '首轮正文'"
              :disabled="!canEdit"
              @preset="openField('opening')"
            >
              <textarea
                :id="id"
                :value="draft.opening.kind === 'fixed' ? draft.opening.text : draft.opening.scene"
                maxlength="16384"
                rows="12"
                :disabled="!canEdit"
                @input="edit((next) => { const text = ($event.target as HTMLTextAreaElement).value; next.opening = next.opening.kind === 'fixed' ? { kind: 'fixed', text } : { kind: 'generated', scene: text }; })"
              />
              <small>{{ draft.opening.kind === 'fixed' ? draft.opening.text.length : draft.opening.scene.length }} / 16384</small>
            </PresetField>
            <details class="cc-opening-preview">
              <summary>预览正文</summary>
              <p class="cc-prose">
                {{ draft.opening.kind === 'fixed' ? draft.opening.text || '正文尚未填写。' : draft.opening.scene || '将根据人物设定生成首轮。' }}
              </p>
            </details>
          </template>
          <OpeningOverview
            v-else
            :draft="draft"
            :issues="issues"
            @edit="goToStep"
          />
        </main>
      </div>
      <div
        v-if="status || skipped.length"
        class="cc-feedback"
        aria-live="polite"
        aria-atomic="true"
      >
        <p>{{ status }}</p>
        <ul v-if="skipped.length">
          <li
            v-for="(item, index) in skipped"
            :key="index"
          >
            {{ item.reason }}
          </li>
        </ul>
        <button
          v-if="history.length && canEdit"
          type="button"
          class="cc-text-button"
          @click="undo"
        >
          <CcIcon name="undo" />撤销
        </button>
      </div>
    </div>
    <footer class="cc-footer">
      <div class="cc-save-status">
        <span aria-hidden="true">{{ saved ? '✓' : '◇' }}</span>
        <span>{{ saveLabel }}</span>
      </div>
      <div
        v-if="!presetPage"
        class="cc-footer__navigation"
      >
        <button
          v-if="step > 0"
          type="button"
          class="cc-text-button"
          @click="goToStep(step - 1)"
        >
          <CcIcon name="back" />上一步
        </button>
        <span class="cc-footer__progress">0{{ step + 1 }} / 05</span>
        <button
          v-if="step < 4"
          type="button"
          class="cc-button cc-button--primary"
          :aria-label="`下一步：${steps[step + 1]!.title}`"
          @click="goToStep(step + 1)"
        >
          下一步 <CcIcon name="forward" />
        </button>
        <button
          v-else
          type="button"
          class="cc-button cc-button--primary"
          :disabled="busy || !host.target || Boolean(blockingError) || externalChange || targetChanged || Boolean(pending)"
          @click="run('start')"
        >
          {{ busy ? '正在开启故事…' : '开始游戏' }} <CcIcon name="forward" />
        </button>
      </div>
    </footer>
    <ConflictDialog
      v-if="conflict"
      :conflicts="conflict.result.conflicts"
      @cancel="conflict = null"
      @confirm="confirmConflicts"
    />
    <SaveDialog
      v-if="saveDialog"
      :draft="draft"
      :host="host"
      :disabled="!canEdit"
      :has-error="Boolean(blockingError || saveError)"
      @close="saveDialog = false"
      @select="applyPreset"
      @reset="reset"
      @save="flush"
    />
  </div>
</template>
