<script setup lang="ts">
import { ccText } from '../i18n';
import { computed, ref, useId } from 'vue';
import type { OpeningFortuneCandidate } from '@daoyuan/catalog/opening/rules';

const props = defineProps<{ candidate: OpeningFortuneCandidate; selected: boolean; disabled: boolean }>();
const emit = defineEmits<{ select: [] }>();
const id = `cc-fortune-${useId()}`;
const anchor = `--${id}`;
const tooltip = ref<HTMLElement>();
const kind = computed(() => props.candidate.isTrue ? ccText('True fortune') : props.candidate.kind === 'ero' ? ccText('Intimacy fortune') : ccText('Standard fortune'));
const supportsPopover = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';
function show() { if (!props.disabled) tooltip.value?.showPopover?.(); }
function hide() { tooltip.value?.hidePopover?.(); }
function select() { emit('select'); show(); }
</script>

<template>
  <span
    class="cc-fortune-choice"
    :class="{ 'cc-fortune-choice--ero': candidate.kind === 'ero', 'cc-fortune-choice--true': candidate.isTrue }"
    @pointerenter="show"
    @pointerleave="hide"
    @focusout="hide"
  >
    <button
      type="button"
      class="cc-fortune-option"
      :style="{ anchorName: anchor }"
      :aria-pressed="selected"
      :aria-describedby="id"
      :title="supportsPopover ? undefined : `${kind}：${candidate.fortune.description}`"
      :disabled="disabled"
      @focus="show"
      @click="select"
    >
      <span
        v-if="selected"
        aria-hidden="true"
      >✓</span>
      {{ candidate.fortune.name }}
    </button>
    <span
      v-if="supportsPopover"
      :id="id"
      ref="tooltip"
      role="tooltip"
      popover="auto"
      class="cc-fortune-tooltip"
      :style="{ positionAnchor: anchor }"
    >
      <span class="cc-fortune-tooltip__heading">
        <strong>{{ candidate.fortune.name }}</strong>
        <span class="cc-fortune-tooltip__kind">{{ kind }}</span>
      </span>
      {{ candidate.fortune.description }}
    </span>
  </span>
</template>
