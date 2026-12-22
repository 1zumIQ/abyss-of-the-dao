<script setup lang="ts">
import { textLimit } from './text-limit';
import { codePointLength } from '@daoyuan/schema/text';
import { ccText } from '../i18n';
import { computed, ref } from 'vue';
import {
  OPENING_LINE_MAX_LENGTH,
  OPENING_NAME_MAX_LENGTH,
  OPENING_PARAGRAPH_MAX_LENGTH,
  type Mode,
} from '@daoyuan/domain/opening/contracts';
import type { OpeningCoreVersion } from '@daoyuan/content/versioning/cards';
import type { AtomicField } from '@daoyuan/domain/opening/directory';
import { openingModeRules } from '@daoyuan/rules/opening';
import { type OpeningDraft } from '@daoyuan/domain/opening/draft';
import CcIcon from './CcIcon.vue';
import ModeLedger from './ModeLedger.vue';
import SheetCell from './SheetCell.vue';
import SpiritRootRoll from './SpiritRootRoll.vue';
import LongTextDialog from './LongTextDialog.vue';
import { vAutosize } from './autosize';

type TextField = 'name' | 'gender' | 'race' | 'identity' | 'realm' | 'spiritRoot' | 'appearance';
const props = defineProps<{ draft: OpeningDraft; version: OpeningCoreVersion; disabled: boolean }>();
const emit = defineEmits<{ mode: [mode: Mode]; field: [field: AtomicField]; input: [field: TextField, value: string]; random: [draft: OpeningDraft, rolled: boolean]; error: [error: unknown] }>();
const rules = computed(() => openingModeRules(props.draft.mode, props.version));
function input(field: TextField, event: Event) {
  emit('input', field, (event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value);
}
/** The long fields can open in a larger editor. */
const expanded = ref<'identity' | 'appearance' | null>(null);
const expandedLabel = () => expanded.value === 'identity' ? ccText('Identity') : ccText('Appearance description');
</script>

<template>
  <ModeLedger
    :version="version"
    :mode="draft.mode"
    :disabled="disabled"
    @mode="emit('mode', $event)"
  />
  <div
    class="cc-sheet"
    role="group"
    :aria-label="ccText('Character profile')"
  >
    <SheetCell
      v-slot="{ id }"
      :label="ccText('Name')"
      input-id="cc-name"
      :span="3"
      required
      preset
      :disabled="disabled"
      @preset="emit('field', 'protagonist.name')"
    >
      <input
        :id="id"
        class="cc-cell__input cc-cell__input--name"
        :value="draft.protagonist.name"
        v-bind="textLimit(OPENING_NAME_MAX_LENGTH)"
        required
        :disabled="disabled"
        @input="input('name', $event)"
      >
    </SheetCell>
    <SheetCell
      v-slot="{ id }"
      :label="ccText('Gender')"
      input-id="cc-gender"
      :span="1"
      preset
      :disabled="disabled"
      @preset="emit('field', 'protagonist.gender')"
    >
      <input
        :id="id"
        class="cc-cell__input"
        :value="draft.protagonist.gender"
        v-bind="textLimit(OPENING_LINE_MAX_LENGTH)"
        list="cc-genders"
        :disabled="disabled"
        @input="input('gender', $event)"
      >
    </SheetCell>
    <SheetCell
      v-slot="{ id }"
      :label="ccText('Race')"
      input-id="cc-race"
      :span="2"
      preset
      :disabled="disabled"
      @preset="emit('field', 'protagonist.race')"
    >
      <input
        :id="id"
        class="cc-cell__input"
        :value="draft.protagonist.race"
        v-bind="textLimit(OPENING_LINE_MAX_LENGTH)"
        :disabled="disabled"
        @input="input('race', $event)"
      >
    </SheetCell>
    <SheetCell
      v-slot="{ id }"
      :label="ccText('Realm')"
      input-id="cc-realm"
      :span="2"
      phone-full
      preset
      :disabled="disabled"
      @preset="emit('field', 'protagonist.realm')"
    >
      <span
        v-if="rules.realms && rules.realms.length > 1"
        class="cc-cell__select"
      >
        <select
          :id="id"
          class="cc-cell__input"
          :value="draft.protagonist.realm"
          :disabled="disabled"
          @change="input('realm', $event)"
        >
          <option
            v-for="realm in rules.realms"
            :key="realm"
          >
            {{ realm }}
          </option>
        </select>
        <CcIcon name="chevron" />
      </span>
      <input
        v-else
        :id="id"
        class="cc-cell__input"
        :value="draft.protagonist.realm"
        v-bind="textLimit(OPENING_LINE_MAX_LENGTH)"
        :disabled="disabled || rules.realms !== null"
        @input="input('realm', $event)"
      >
    </SheetCell>
    <SheetCell
      v-if="rules.spiritRootRolls === 0"
      v-slot="{ id }"
      :label="ccText('Spirit root')"
      input-id="cc-spiritRoot"
      :span="4"
      preset
      :disabled="disabled"
      @preset="emit('field', 'protagonist.spiritRoot')"
    >
      <textarea
        :id="id"
        v-autosize
        class="cc-cell__input cc-cell__input--grow"
        :value="draft.protagonist.spiritRoot"
        v-bind="textLimit(OPENING_PARAGRAPH_MAX_LENGTH)"
        rows="1"
        :disabled="disabled"
        @input="input('spiritRoot', $event)"
      />
      <SpiritRootRoll
        v-if="rules.batchRoots"
        :draft="draft"
        :version="version"
        :disabled="disabled"
        labelledby="cc-spiritRoot"
        @change="(next, rolled) => emit('random', next, rolled)"
        @error="emit('error', $event)"
      />
    </SheetCell>
    <SheetCell
      v-else
      :label="ccText('Spirit root')"
      label-id="cc-spiritRoot-label"
      :span="4"
      :missing="!draft.random.spiritRootResult"
      preset
      :disabled="disabled"
      @preset="emit('field', 'protagonist.spiritRoot')"
    >
      <SpiritRootRoll
        :draft="draft"
        :version="version"
        :disabled="disabled"
        labelledby="cc-spiritRoot-label"
        @change="(next, rolled) => emit('random', next, rolled)"
        @error="emit('error', $event)"
      />
    </SheetCell>
    <SheetCell
      v-slot="{ id }"
      :label="ccText('Identity')"
      input-id="cc-identity"
      :span="6"
      preset
      expand
      :disabled="disabled"
      @preset="emit('field', 'protagonist.identity')"
      @expand="expanded = 'identity'"
    >
      <textarea
        :id="id"
        v-autosize
        class="cc-cell__input cc-cell__input--grow"
        :value="draft.protagonist.identity"
        v-bind="textLimit(OPENING_PARAGRAPH_MAX_LENGTH)"
        rows="1"
        :disabled="disabled"
        @input="input('identity', $event)"
      />
    </SheetCell>
    <SheetCell
      v-slot="{ id }"
      :label="ccText('Appearance description')"
      input-id="cc-appearance"
      :span="6"
      preset
      :count="`${codePointLength(draft.protagonist.appearance)} / ${OPENING_PARAGRAPH_MAX_LENGTH}`"
      expand
      :disabled="disabled"
      @preset="emit('field', 'protagonist.appearance')"
      @expand="expanded = 'appearance'"
    >
      <textarea
        :id="id"
        v-autosize
        class="cc-cell__input cc-cell__input--prose"
        :value="draft.protagonist.appearance"
        v-bind="textLimit(OPENING_PARAGRAPH_MAX_LENGTH)"
        rows="3"
        :disabled="disabled"
        @input="input('appearance', $event)"
      />
    </SheetCell>
  </div>
  <LongTextDialog
    v-if="expanded"
    :title="expandedLabel()"
    :value="draft.protagonist[expanded]"
    :max="OPENING_PARAGRAPH_MAX_LENGTH"
    :disabled="disabled"
    @input="emit('input', expanded!, $event)"
    @close="expanded = null"
  />
  <datalist id="cc-genders">
    <option
      value="女"
      :label="ccText('Female')"
    />
    <option
      value="男"
      :label="ccText('Male')"
    />
  </datalist>
</template>
