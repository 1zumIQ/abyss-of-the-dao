<script setup lang="ts">
import { ccText, type CreatorMessageKey } from '../i18n';
import { ref, useId } from 'vue';
import { creatorOutcomeMessages, type CreatorFailure } from '../diagnostics';
const props = defineProps<{ failure: CreatorFailure }>();
const textId = useId();
const copyState = ref<CreatorMessageKey | null>(null);
const text = ref<HTMLElement>();
async function copy() {
  try {
    await navigator.clipboard.writeText(props.failure.diagnostic);
    copyState.value = 'Diagnostics copied.';
  } catch {
    // Copying can be blocked in Tavern message iframes; the text stays selectable.
    copyState.value = 'Copying is unavailable. Select the text to copy it.';
    const selection = text.value?.ownerDocument.getSelection();
    if (text.value && selection) { selection.selectAllChildren(text.value); }
  }
}
</script>

<template>
  <p class="cc-failure__outcome">
    {{ ccText(creatorOutcomeMessages[failure.outcome]) }}
  </p>
  <details class="cc-failure__details">
    <summary>{{ ccText('Diagnostic details') }}</summary>
    <pre
      :id="textId"
      ref="text"
      class="cc-failure__text"
      tabindex="0"
      :aria-label="ccText('Diagnostic details')"
    >{{ failure.diagnostic }}</pre>
    <button
      type="button"
      class="cc-text-button"
      :aria-describedby="textId"
      @click="copy"
    >
      {{ ccText('Copy diagnostics') }}
    </button>
    <span
      v-if="copyState"
      role="status"
    >{{ ccText(copyState) }}</span>
  </details>
</template>
