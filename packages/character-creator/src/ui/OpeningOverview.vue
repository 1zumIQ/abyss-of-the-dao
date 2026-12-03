<script setup lang="ts">
import { ccText } from '../i18n';
import { computed, useId } from 'vue';
import { getOpeningEffectiveFortunes, getOpeningEffectiveSpiritRoot, type OpeningIssue } from '@daoyuan/rules/opening';
import { type OpeningDraft } from '@daoyuan/domain/opening/draft';
import CcIcon from './CcIcon.vue';
import { fieldStep, modeLabels, steps } from './fields';
import PresetValueDetails from './PresetValueDetails.vue';
const props = defineProps<{ draft: OpeningDraft; issues: readonly OpeningIssue[]; disabled?: boolean; canStart: boolean; pending?: boolean }>();
const emit = defineEmits<{ edit: [step: number, field?: string] }>();
const issueId = useId();
const fortunes = computed(() => getOpeningEffectiveFortunes(props.draft));
const profile = computed(() => ({
  gender: props.draft.protagonist.gender || ccText('Not set'),
  realm: props.draft.protagonist.realm || ccText('Not set'),
  spiritRoot: getOpeningEffectiveSpiritRoot(props.draft) || ccText('Not set'),
  identity: props.draft.protagonist.identity || ccText('Not set'),
  appearance: props.draft.protagonist.appearance || ccText('Not set'),
}));
</script>

<template>
  <section class="cc-overview">
    <div
      v-if="issues.length"
      class="cc-validation"
      role="status"
    >
      <h2>{{ ccText('Some details are still missing') }}</h2>
      <ul>
        <li
          v-for="(issue, index) in issues"
          :key="`${issue.field}:${issue.code}`"
        >
          <span :id="`${issueId}-${index}`">{{ ccText(issue.code) }}</span>
          <button
            type="button"
            class="cc-text-button"
            :disabled="disabled"
            :aria-label="ccText('Complete {section}', { section: steps[fieldStep(issue.field)]!.title })"
            :aria-describedby="`${issueId}-${index}`"
            @click="emit('edit', fieldStep(issue.field), issue.field)"
          >
            {{ ccText('Complete ') }} <CcIcon name="forward" />
          </button>
        </li>
      </ul>
    </div>
    <p
      v-if="pending"
      class="cc-note"
    >
      {{ ccText('Complete the unfinished opening above before editing or starting again.') }}
    </p>
    <p
      v-else-if="!issues.length && canStart"
      class="cc-ready"
    >
      <CcIcon name="check" /> {{ ccText('Setup is complete. You can start the game.') }}
    </p>
    <section class="cc-overview__section">
      <div class="cc-section-heading">
        <h2>{{ draft.protagonist.name || ccText('Name not entered') }}</h2>
        <button
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          :aria-label="ccText('Edit character')"
          @click="emit('edit', 0)"
        >
          <CcIcon name="edit" />{{ ccText('Edit ') }}
        </button>
      </div>
      <p class="cc-eyebrow">
        {{ ccText('{mode} mode', { mode: modeLabels[draft.mode] }) }} · {{ draft.protagonist.race || ccText('Race not set') }}
      </p>
      <PresetValueDetails :value="profile" />
    </section>
    <section class="cc-overview__section">
      <div class="cc-section-heading">
        <h2>{{ ccText('Training and fortune') }}</h2>
        <button
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          :aria-label="ccText('Edit training')"
          @click="emit('edit', 1)"
        >
          <CcIcon name="edit" />{{ ccText('Edit ') }}
        </button>
      </div>
      <h3>{{ ccText('Techniques ·') }} {{ draft.protagonist.techniques.length }}</h3>
      <p
        v-if="!draft.protagonist.techniques.length"
        class="cc-muted"
      >
        {{ ccText('No techniques yet') }}
      </p>
      <p
        v-for="item in draft.protagonist.techniques"
        :key="item.name"
        class="cc-prose"
      >
        <strong>{{ item.name }}</strong> · {{ item.description }}<br>
        <span class="cc-muted">{{ item.type || ccText('Unknown type') }} · {{ item.realm || ccText('Untrained') }} {{ ccText('· Proficiency') }} {{ item.proficiency ?? 0 }}%</span>
      </p>
      <h3>{{ ccText('Fortunes ·') }} {{ fortunes.length }}</h3>
      <p
        v-if="!fortunes.length"
        class="cc-muted"
      >
        {{ ccText('No fortunes yet') }}
      </p>
      <p
        v-for="item in fortunes"
        :key="item.name"
        class="cc-prose"
      >
        <strong>{{ item.name }}</strong> · {{ item.description }}
      </p>
    </section>
    <section class="cc-overview__section">
      <div class="cc-section-heading">
        <h2>{{ ccText('Companions ·') }} {{ draft.companions.length }}</h2>
        <button
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          :aria-label="ccText('Edit companions')"
          @click="emit('edit', 2)"
        >
          <CcIcon name="edit" />{{ ccText('Edit ') }}
        </button>
      </div>
      <p
        v-if="!draft.companions.length"
        class="cc-muted"
      >
        {{ draft.mode === 'simple' ? ccText('No companions.') : ccText('Companions are unavailable in this mode.') }}
      </p>
      <section
        v-for="item in draft.companions"
        :key="item.name"
      >
        <h3>{{ item.name }}</h3>
        <PresetValueDetails
          :value="item"
          :omit="['name']"
        />
      </section>
    </section>
    <section class="cc-overview__section">
      <div class="cc-section-heading">
        <h2>{{ draft.opening.kind === 'fixed' ? ccText('Fixed opening') : ccText('Generated opening') }}</h2>
        <button
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          :aria-label="ccText('Edit opening')"
          @click="emit('edit', 3)"
        >
          <CcIcon name="edit" />{{ ccText('Edit ') }}
        </button>
      </div>
      <p class="cc-prose">
        {{ draft.opening.kind === 'fixed' ? draft.opening.text || ccText('Opening text has not been entered.') : draft.opening.scene || ccText('The first turn will use your character and training settings.') }}
      </p>
    </section>
  </section>
</template>
