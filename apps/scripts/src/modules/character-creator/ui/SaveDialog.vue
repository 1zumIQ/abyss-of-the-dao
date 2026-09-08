<script setup lang="ts">
import { ref } from 'vue';
import { v7 as uuidv7 } from 'uuid';
import { encodeOpeningPreset, encodeOpeningPresetCollection, type OpeningPresetData } from '@daoyuan/catalog/opening/contracts';
import { getOpeningEffectiveFortunes, getOpeningEffectiveSpiritRoot, type OpeningDraft } from '@daoyuan/catalog/opening/rules';
import type { CharacterCreatorHost } from '../host/character-creator-host';
import { decodeOpeningPresetImport } from '../persistence/legacy-presets';
import CreatorDialog from './CreatorDialog.vue';
const props = defineProps<{ draft: OpeningDraft; host: CharacterCreatorHost; disabled: boolean; hasError: boolean }>();
const emit = defineEmits<{ close: []; select: [preset: OpeningPresetData]; reset: []; save: [] }>();
const label = ref(props.draft.protagonist.name ? `${props.draft.protagonist.name}的开局` : '我的开局');
const imported = ref<OpeningPresetData[]>([]);
const error = ref('');
const resetRequested = ref(false);
const legacy = props.host.legacyPresets();
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
function report(errorValue: unknown) {
  if (errorValue instanceof SyntaxError) error.value = '文件不是可读取的 JSON，请确认选择的是导出的预设文件。';
  else if (errorValue instanceof Error && errorValue.name === 'ZodError') error.value = '预设内容不符合要求，请检查名称、必填字段与长度；当前草稿未改动。';
  else error.value = errorValue instanceof Error ? errorValue.message : '文件操作未完成。';
}
function exportDraft() {
  try {
    emit('save');
    const { mode, companions, opening } = props.draft;
    const values = { protagonist: props.draft.protagonist, companions, opening };
    const protagonist = { ...values.protagonist, spiritRoot: getOpeningEffectiveSpiritRoot(props.draft), fortunes: getOpeningEffectiveFortunes(props.draft) };
    const metadata = { entryId: `entry_${uuidv7()}`, displayName: label.value };
    const preset: OpeningPresetData = protagonist.name.trim()
      ? { ...metadata, scope: 'complete', values: { ...values, mode, protagonist } }
      : { ...metadata, scope: 'partial', values: { ...values, protagonist: { ...protagonist, name: undefined } } };
    download(`${label.value || '开局预设'}.json`, JSON.stringify(encodeOpeningPreset(preset), null, 2)); error.value = '';
  } catch (errorValue) { report(errorValue); }
}
async function readFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    if (file.size > 4 * 1024 * 1024) throw new Error('文件过大，请选择小于 4 MiB 的文件。');
    imported.value = decodeOpeningPresetImport(await file.text()); error.value = '';
  } catch (errorValue) { report(errorValue); }
  finally { input.value = ''; }
}
function exportCollection() { try { download('开局预设合集.json', JSON.stringify(encodeOpeningPresetCollection(imported.value), null, 2)); } catch (errorValue) { report(errorValue); } }
function backup(which: 'draft' | 'legacy') {
  try { const raw = which === 'draft' ? props.host.rawDraft() : props.host.rawLegacyPresets(); if (!raw) throw new Error('没有可导出的原文。'); download(which === 'draft' ? '聊天草稿原文.json' : '旧存档原文.json', raw); }
  catch (errorValue) { report(errorValue); }
}
function select(preset: OpeningPresetData) { emit('close'); emit('select', preset); }
</script>

<template>
  <CreatorDialog
    title="保存与导入"
    @close="emit('close')"
  >
    <section class="cc-dialog-section">
      <h3>导出与保存</h3>
      <p class="cc-muted">
        草稿保存在此浏览器中，按当前聊天分别保存；点击“开始游戏”才会提交到酒馆。也可导出 JSON 文件用于导入、分享，文件不包含聊天身份与抽取次数。
      </p>
      <p
        v-if="draft.mode !== 'simple'"
        class="cc-note"
      >
        普通与困难模式在导入后需要重新抽取灵根。
      </p>
      <label class="cc-field">
        <span>预设名称</span>
        <input
          v-model="label"
          maxlength="128"
        >
      </label>
      <div class="cc-editor-actions">
        <button
          type="button"
          class="cc-button cc-button--primary"
          aria-label="导出当前配置"
          @click="exportDraft"
        >
          导出
        </button>
        <button
          type="button"
          class="cc-button cc-button--quiet"
          :disabled="disabled || hasError || !host.target"
          aria-label="保存本机草稿"
          @click="emit('save')"
        >
          保存
        </button>
      </div>
    </section>
    <section class="cc-dialog-section">
      <h3>从文件导入</h3>
      <p class="cc-muted">
        支持导出的预设文件、预设合集和原版玉简存档。选择文件后，可挑选其中一份载入。
      </p>
      <label class="cc-file-input">
        <span>选择 JSON 文件</span>
        <input
          type="file"
          accept="application/json,.json"
          :disabled="disabled"
          @change="readFile"
        >
      </label>
      <article
        v-for="(preset, index) in imported"
        :key="index"
        class="cc-import-item"
      >
        <div>
          <strong>{{ preset.displayName }}</strong>
          <p class="cc-muted">
            {{ preset.scope === 'complete' ? '完整开局' : '局部组合' }} · {{ preset.values.protagonist?.name || '人物可自定' }}
          </p>
        </div>
        <button
          type="button"
          class="cc-button"
          :disabled="disabled"
          @click="select(preset)"
        >
          {{ preset.scope === 'complete' ? '载入开局' : '应用组合' }}
        </button>
      </article>
      <button
        v-if="imported.length > 1"
        type="button"
        class="cc-text-button"
        @click="exportCollection"
      >
        导出合集
      </button>
    </section>
    <section class="cc-dialog-section">
      <h3>原版玉简存档</h3>
      <p
        v-if="legacy.warning"
        class="cc-note"
      >
        {{ legacy.warning }}
      </p>
      <p
        v-else-if="!legacy.presets.length"
        class="cc-muted"
      >
        此浏览器中没有已保存的原版存档。
      </p>
      <article
        v-for="(preset, index) in legacy.presets"
        :key="index"
        class="cc-import-item"
      >
        <strong>{{ preset.displayName }}</strong>
        <button
          type="button"
          class="cc-button"
          :disabled="disabled"
          @click="select(preset)"
        >
          导入
        </button>
      </article>
      <button
        v-if="legacy.warning"
        type="button"
        class="cc-text-button"
        aria-label="导出备份：旧存档"
        @click="backup('legacy')"
      >
        导出备份
      </button>
    </section>
    <section
      v-if="hasError"
      class="cc-dialog-section"
    >
      <h3>恢复草稿</h3>
      <p class="cc-muted">
        无法读取的草稿原文仍然保留。可以先导出备份，再确认重置。
      </p>
      <div class="cc-editor-actions">
        <button
          type="button"
          class="cc-button"
          aria-label="导出备份：草稿"
          @click="backup('draft')"
        >
          导出备份
        </button>
        <button
          type="button"
          class="cc-button cc-button--quiet"
          @click="resetRequested = true"
        >
          重置草稿
        </button>
      </div>
      <div
        v-if="resetRequested"
        class="cc-note"
      >
        <p>重置会删除此聊天已保存的草稿原文，且不可恢复。请确认已导出备份。</p>
        <button
          type="button"
          class="cc-button"
          @click="emit('reset'); resetRequested = false; emit('close')"
        >
          确认重置
        </button>
      </div>
    </section>
    <p
      v-if="error"
      class="cc-error"
      role="alert"
    >
      {{ error }}
    </p>
  </CreatorDialog>
</template>
