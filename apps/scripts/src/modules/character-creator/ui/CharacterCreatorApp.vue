<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { AtomicField } from '@daoyuan/catalog/opening/directory';
import type { Fortune, Technique } from '@daoyuan/catalog/opening/contracts';
import type { OpeningDraft } from '@daoyuan/catalog/opening/rules';
import { useCharacterCreator, type CharacterCreatorOptions } from '../composables/use-character-creator';
import AtomicPicker from './AtomicPicker.vue';
import CompanionsStep from './CompanionsStep.vue';
import ConflictDialog from './ConflictDialog.vue';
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
const presetTitle = computed(() => presetPage.value?.kind === 'atomic' ? `${atomicLabels[presetPage.value.field] ?? '字段'}预设` : '工坊预设');
let returnFocus: HTMLElement | null = null;
let returnScroll = 0;
const saveDialog = ref(false);
const accessExpanded = ref(false);
const accessContainer = ref<HTMLElement>();
const editorHeading = ref<HTMLElement>();
const version = host.target?.coreVersion ?? '5.3.0';
const saveLabel = computed(() => targetChanged.value ? '聊天已切换' : externalChange.value ? '另一窗口有更新' : saveError.value || blockingError.value ? '草稿保存遇到问题' : !host.target ? '仅在本页编辑' : saved.value ? '已保存到当前聊天' : '正在保存…');
let unmountAccess: (() => void) | undefined;
onMounted(() => { if (accessContainer.value) unmountAccess = directoryClient.mountAccess(accessContainer.value); });
onBeforeUnmount(() => unmountAccess?.());
watch(() => directory.value.status, (value) => { if (value === 'ready') accessExpanded.value = false; });
function sourceUrl(packageId: string, releaseVersion: string) { return new URL(`/workshop/packages/${encodeURIComponent(packageId)}/releases/${encodeURIComponent(releaseVersion)}`, props.options.workshopOrigin).href; }
function refreshDirectory() { void directoryClient.refresh().catch(() => undefined); }
function showAccess() { flush(); accessExpanded.value = true; nextTick(() => accessContainer.value?.scrollIntoView({ block: 'nearest' })); }
async function goToStep(index: number, problemField?: string) {
  step.value = index; presetPage.value = null; accessExpanded.value = false;
  await nextTick();
  const fieldId = problemField?.startsWith('protagonist.') ? `cc-${problemField.slice('protagonist.'.length)}` : undefined;
  const input = fieldId ? document.getElementById(fieldId) : null;
  (input ?? editorHeading.value)?.focus({ preventScroll: true });
  editorHeading.value?.scrollIntoView({ block: 'start', behavior: 'instant' });
}
async function openPresets(page: PresetPage) {
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  returnScroll = window.scrollY;
  presetPage.value = page;
  void directoryClient.load().catch(() => undefined);
  await nextTick();
  presetHeading.value?.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'instant' });
}
function openField(field: AtomicField, apply?: (value: unknown) => void) {
  void openPresets({ kind: 'atomic', field, apply });
}
async function closePresets() {
  presetPage.value = null;
  accessExpanded.value = false;
  await nextTick();
  (returnFocus?.isConnected ? returnFocus : editorHeading.value)?.focus({ preventScroll: true });
  window.scrollTo({ top: returnScroll, behavior: 'instant' });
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
      status.value = '已填入当前编辑字段，保存这项设定后生效。';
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
    <header class="cc-header">
      <a
        class="cc-brand"
        href="#"
        aria-label="重塑仙缘，返回人物与模式"
        @click.prevent="goToStep(0)"
      >重塑仙缘</a>
      <div class="cc-header__actions">
        <span class="cc-header__status">v{{ version === '5.2.0' ? '5.2' : '5.3' }} · {{ saved ? '已保存' : host.target ? '草稿' : '自由编辑' }}</span>
        <button
          v-show="!presetPage"
          type="button"
          class="cc-text-button"
          @click="openPresets({ kind: 'gallery' })"
        >
          工坊预设
        </button>
        <button
          type="button"
          class="cc-text-button"
          @click="openSaveDialog"
        >
          保存／导入
        </button>
      </div>
    </header>
    <div
      v-if="!host.target"
      class="cc-global-note"
    >
      {{ host.initialError || '当前没有可确认的聊天目标。可以自由编辑与导出配置；开始游戏请进入受支持角色卡的初始聊天。' }}
    </div>
    <div
      v-if="targetChanged"
      class="cc-global-note"
      role="alert"
    >
      聊天目标已改变，当前草稿已停止保存与提交。请在新聊天重新打开创建器。
    </div>
    <div
      v-if="externalChange"
      class="cc-global-note"
      role="status"
    >
      <p>另一窗口更新了此聊天的草稿。当前编辑仍保留，请先导出需要的内容，再重新载入。</p>
      <button
        type="button"
        class="cc-button"
        @click="reloadDraft"
      >
        重新载入已保存草稿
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
        @click="openSaveDialog"
      >
        打开保存与恢复
      </button>
    </div>
    <section
      v-if="pending"
      class="cc-pending"
      aria-labelledby="cc-pending-heading"
    >
      <p class="cc-eyebrow">
        待完成的开局
      </p>
      <h2 id="cc-pending-heading">
        首轮已准备好，继续完成这次启程
      </h2>
      <p>当前配置已冻结。继续会核对这次尝试的状态，再完成尚未确认的步骤。</p>
      <div class="cc-editor-actions">
        <button
          type="button"
          class="cc-button cc-button--primary"
          :disabled="busy || targetChanged"
          @click="run('resume')"
        >
          {{ busy ? '正在核对…' : '继续本次开局' }}
        </button>
        <button
          type="button"
          class="cc-button cc-button--quiet"
          :disabled="busy || targetChanged"
          @click="run('retry')"
        >
          以新世界书重试
        </button>
      </div>
    </section>
    <main
      v-show="presetPage"
      class="cc-preset-page"
      aria-labelledby="cc-preset-page-heading"
    >
      <div class="cc-preset-page__heading">
        <button
          type="button"
          class="cc-text-button"
          @click="closePresets"
        >
          ← 返回编辑
        </button>
        <h1
          id="cc-preset-page-heading"
          ref="presetHeading"
          tabindex="-1"
        >
          {{ presetTitle }}
        </h1>
        <p class="cc-muted">
          {{ presetPage?.kind === 'gallery' ? '浏览完整开局或局部组合，选用后继续编辑。' : '搜索并选用需要的内容，返回后继续填写。' }}
        </p>
      </div>
      <div
        v-show="accessExpanded && directory.status === 'access-required'"
        class="cc-access"
      >
        <div class="cc-section-heading">
          <h2>Workshop 访问验证</h2>
          <button
            type="button"
            class="cc-text-button"
            @click="accessExpanded = false"
          >
            收起
          </button>
        </div>
        <div
          ref="accessContainer"
          class="cc-access__frame"
        />
      </div>
      <PresetGallery
        v-if="presetPage?.kind === 'gallery'"
        :state="directory"
        :disabled="!canEdit"
        :source-url="sourceUrl"
        @select="selectPreset"
        @create="closePresets"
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
    </main>
    <div
      v-show="!presetPage"
      class="cc-workspace"
    >
      <nav
        class="cc-steps"
        aria-label="开局创建步骤"
      >
        <button
          v-for="(item, index) in steps"
          :key="item.title"
          type="button"
          :aria-current="step === index ? 'step' : undefined"
          @click="goToStep(index)"
        >
          <span class="cc-steps__number">0{{ index + 1 }}</span>
          <span>{{ item.title }}</span>
          <span
            v-if="step === index"
            class="cc-steps__diamond"
            aria-hidden="true"
          >◆</span>
        </button>
      </nav>
      <main
        class="cc-editor"
      >
        <div class="cc-editor__heading">
          <h1
            ref="editorHeading"
            tabindex="-1"
          >
            {{ steps[step]!.title }}
          </h1>
          <div class="cc-heading-rule">
            <span aria-hidden="true">◇</span>
          </div>
          <p>{{ steps[step]!.subtitle }}</p>
          <button
            v-if="step === 0"
            type="button"
            class="cc-text-button"
            :disabled="!canEdit"
            @click="openField('protagonist')"
          >
            从工坊选用人物资料 ↗
          </button>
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
          <p class="cc-mode-description">
            {{ draft.opening.kind === 'generated' ? '写下故事发生的情景，首轮将结合所有人物设定生成。留空时，依据人物配置生成。' : '这段文字将作为故事首轮。正文以纯文本处理，请直接写出你希望出现的内容。' }}
          </p>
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
            <summary>阅读正文预览</summary>
            <p class="cc-prose">
              {{ draft.opening.kind === 'fixed' ? draft.opening.text || '正文还未填写。' : draft.opening.scene || '根据人物配置生成首轮。' }}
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
        撤销上次更改 ↶
      </button>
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
          <span aria-hidden="true">←</span> 上一步
        </button>
        <span class="cc-footer__progress">0{{ step + 1 }} / 05</span>
        <button
          v-if="step < 4"
          type="button"
          class="cc-button cc-button--primary"
          @click="goToStep(step + 1)"
        >
          下一步：{{ steps[step + 1]!.title }} <span aria-hidden="true">→</span>
        </button>
        <button
          v-else
          type="button"
          class="cc-button cc-button--primary"
          :disabled="busy || !host.target || Boolean(blockingError) || externalChange || targetChanged || Boolean(pending)"
          @click="run('start')"
        >
          {{ busy ? '正在开启故事…' : '开始游戏' }} <span aria-hidden="true">→</span>
        </button>
      </div>
      <button
        v-else
        type="button"
        class="cc-button cc-button--quiet"
        @click="closePresets"
      >
        返回编辑
      </button>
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
