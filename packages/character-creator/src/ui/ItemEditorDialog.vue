<script setup lang="ts">
import { ccText } from '../i18n';
import { useId } from 'vue';
import type { Companion, Fortune, Technique } from '@daoyuan/domain/opening/contracts';
import CreatorDialog from './CreatorDialog.vue';
import NamedItemEditor from './NamedItemEditor.vue';
import { usePresetPageOpen } from './dialog-context';

type Item = Companion | Technique | Fortune;
/** Adds or edits one technique, fortune or companion in a modal, so the step itself stays a compact list. */
defineProps<{ kind: 'technique' | 'fortune' | 'companion'; title: string; item?: Item; disabled?: boolean; error?: string }>();
const emit = defineEmits<{ save: [item: Item]; close: []; field: [field: string, apply: (value: unknown) => void] }>();
const formId = useId();
const presetPageOpen = usePresetPageOpen();
</script>

<template>
  <CreatorDialog
    :title="title"
    :suspended="presetPageOpen"
    @close="emit('close')"
  >
    <NamedItemEditor
      :kind="kind"
      :item="item"
      :disabled="disabled"
      :form-id="formId"
      @save="emit('save', $event)"
      @field="(field, apply) => emit('field', field, apply)"
    />
    <p
      v-if="error"
      class="cc-error"
      role="alert"
    >
      {{ error }}
    </p>
    <template #footer>
      <button
        type="button"
        class="cc-button cc-button--quiet"
        @click="emit('close')"
      >
        {{ ccText('Cancel') }}
      </button>
      <button
        type="submit"
        class="cc-button cc-button--primary"
        :form="formId"
        :disabled="disabled"
      >
        {{ item ? ccText('Save changes') : ccText('Add') }}
      </button>
    </template>
  </CreatorDialog>
</template>
