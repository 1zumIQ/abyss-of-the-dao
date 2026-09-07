<script setup lang="ts">
import { computed, ref } from 'vue';
import { drawOpeningFortunes, drawOpeningSpiritRoot, getOpeningSelectableFortunes, selectOpeningFortune, setOpeningRandomOptions } from '@daoyuan/catalog-data/opening';
import { OPENING_MODE_RULES, type OpeningDraft, type OpeningFortuneCandidate, type OpeningRandomState } from '@daoyuan/catalog/opening/rules';
import CcIcon from './CcIcon.vue';
const props = defineProps<{ draft: OpeningDraft; version: '5.2.0' | '5.3.0'; kind: 'root' | 'fortune'; disabled: boolean }>();
const emit = defineEmits<{ change: [draft: OpeningDraft, rolled: boolean]; error: [error: unknown] }>();
const search = ref('');
const showAll = ref(false);
const rules = computed(() => OPENING_MODE_RULES[props.draft.mode]);
const pool = computed(() => props.draft.random.customSelection ? getOpeningSelectableFortunes(props.draft, props.version) : props.draft.random.candidates);
const filtered = computed(() => pool.value.filter((candidate) => `${candidate.fortune.name} ${candidate.fortune.description}`.includes(search.value.trim())));
const candidates = computed(() => showAll.value ? filtered.value : filtered.value.slice(0, 15));
function draw() {
  try { emit('change', props.kind === 'root' ? drawOpeningSpiritRoot(props.draft, props.version) : drawOpeningFortunes(props.draft, props.version), true); }
  catch (error) { emit('error', error); }
}
function setOption(key: 'cheat' | 'ero' | 'heavy' | 'customSelection', event: Event) {
  try { emit('change', setOpeningRandomOptions(props.draft, { [key]: (event.target as HTMLInputElement).checked } as Partial<OpeningRandomState>), false); }
  catch (error) { emit('error', error); }
}
function selected(candidate: OpeningFortuneCandidate) { return props.draft.random.selected.some((item) => item.kind === candidate.kind && item.fortune.name === candidate.fortune.name); }
function select(candidate: OpeningFortuneCandidate) {
  try { emit('change', selectOpeningFortune(props.draft, candidate, props.version), false); }
  catch (error) { emit('error', error); }
}
</script>

<template>
  <section
    v-if="kind === 'root'"
    class="cc-random-root"
    aria-label="原版灵根抽取"
  >
    <div>
      <span class="cc-muted">本次灵根</span>
      <strong>{{ draft.random.spiritRootResult || '尚未抽取' }}</strong>
      <p class="cc-muted">
        已抽 {{ draft.random.spiritRootRolls }} / {{ rules.spiritRootRolls }} 次
      </p>
    </div>
    <button
      type="button"
      class="cc-button cc-button--primary"
      :disabled="disabled || draft.random.spiritRootRolls >= rules.spiritRootRolls"
      @click="draw"
    >
      {{ draft.random.spiritRootRolls >= rules.spiritRootRolls ? '次数已用完' : draft.random.spiritRootRolls ? '再抽一次灵根' : '抽取灵根' }}
    </button>
  </section>
  <section
    v-else
    class="cc-random"
    aria-labelledby="cc-random-heading"
  >
    <div class="cc-section-heading">
      <div>
        <h2 id="cc-random-heading">
          原版气运抽取
        </h2>
      </div>
      <span class="cc-muted">{{ rules.fortuneRolls === null ? `已抽 ${draft.random.fortuneRolls} 次 · 次数不限` : `已抽 ${draft.random.fortuneRolls} / ${rules.fortuneRolls} 次` }}</span>
    </div>
    <p class="cc-muted">
      {{ draft.random.customSelection ? '可自由选择多项。' : draft.random.ero ? '普通与合欢各选一项，再次点击可取消。' : '从本次候选中选择一项，再次点击可取消。' }}
    </p>
    <div class="cc-inline-options">
      <label v-if="rules.cheat">
        <input
          type="checkbox"
          :checked="draft.random.cheat"
          :disabled="disabled"
          @change="setOption('cheat', $event)"
        >逆天改命</label>
      <label>
        <input
          type="checkbox"
          :checked="draft.random.ero"
          :disabled="disabled"
          @change="setOption('ero', $event)"
        >合欢气运</label>
      <label v-if="draft.random.ero">
        <input
          type="checkbox"
          :checked="draft.random.heavy"
          :disabled="disabled"
          @change="setOption('heavy', $event)"
        >重口扩展</label>
      <label v-if="rules.customSelection">
        <input
          type="checkbox"
          :checked="draft.random.customSelection"
          :disabled="disabled"
          @change="setOption('customSelection', $event)"
        >自由选择</label>
    </div>
    <button
      v-if="!draft.random.customSelection"
      type="button"
      class="cc-button cc-button--primary"
      :disabled="disabled || (rules.fortuneRolls !== null && draft.random.fortuneRolls >= rules.fortuneRolls)"
      @click="draw"
    >
      {{ rules.fortuneRolls !== null && draft.random.fortuneRolls >= rules.fortuneRolls ? '抽取次数已用完' : draft.random.fortuneRolls ? '重抽气运' : '抽取气运' }}
    </button>
    <label
      v-if="draft.random.customSelection"
      class="cc-search"
    >
      <CcIcon name="search" />
      <input
        v-model="search"
        type="search"
        aria-label="搜索原版气运"
        placeholder="搜索原版气运"
      >
    </label>
    <div class="cc-fortune-grid">
      <button
        v-for="candidate in candidates"
        :key="`${candidate.kind}:${candidate.fortune.name}`"
        type="button"
        class="cc-fortune-option"
        :aria-pressed="selected(candidate)"
        :disabled="disabled"
        @click="select(candidate)"
      >
        <span class="cc-fortune-option__top">
          <strong>{{ candidate.fortune.name }}</strong>
          <span>{{ selected(candidate) ? '已选 ✓' : candidate.kind === 'ero' ? '合欢' : '普通' }}</span>
        </span>
        <span>{{ candidate.fortune.description }}</span>
      </button>
    </div>
    <p
      v-if="draft.random.customSelection && !filtered.length"
      class="cc-muted"
    >
      没有匹配的原版气运。
    </p>
    <button
      v-if="filtered.length > 15 && !showAll"
      type="button"
      class="cc-text-button"
      @click="showAll = true"
    >
      浏览全部 {{ filtered.length }} 项气运
    </button>
  </section>
</template>
