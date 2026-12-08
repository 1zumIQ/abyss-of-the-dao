<script setup lang="ts">
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { ccText, type CreatorMessageKey } from '../i18n';
import { ref, useId } from 'vue';
import { creatorOutcomeMessages, type CreatorFailure } from '../diagnostics';
const props = defineProps<{ failure: CreatorFailure }>();
const textId = useId();
const referenceId = useId();
const copyState = ref<CreatorMessageKey | null>(null);
const text = ref<HTMLElement>();
async function copy() {
  const result = await writeClipboardText(props.failure.diagnostic, { operation: 'copy-creator-diagnostics' });
  if (result.ok) {
    copyState.value = 'Diagnostics copied.';
    return;
  }
  // Copying can be blocked in Tavern message iframes; the text stays selectable.
  copyState.value = 'Copying is unavailable. Select the text to copy it.';
  const selection = text.value?.ownerDocument.getSelection();
  if (text.value && selection) { selection.selectAllChildren(text.value); }
}
</script>

<template>
  <p class="cc-failure__outcome">
    {{ ccText(creatorOutcomeMessages[failure.outcome]) }}
  </p>
  <!-- Shown whether or not a report was sent, so the user can quote it. -->
  <p
    v-if="failure.failureId"
    class="cc-failure__reference"
  >
    <span :id="referenceId">{{ ccText('Failure ID') }}</span>
    <code
      class="cc-failure__reference-value"
      :aria-labelledby="referenceId"
    >{{ failure.failureId }}</code>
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
