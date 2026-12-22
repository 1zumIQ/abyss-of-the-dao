<script setup lang="ts">
import { openingFortunes } from '../opening-fortunes';
import { ccText } from '../i18n';
import { computed, nextTick, onMounted, ref, useId } from 'vue';
import { getOpeningEffectiveSpiritRoot, type OpeningIssue } from '@daoyuan/rules/opening';
import { openingBody } from '@daoyuan/domain/opening/contracts';
import { type OpeningDraft } from '@daoyuan/domain/opening/draft';
import CcIcon from './CcIcon.vue';
import { fieldStep, modeLabels, steps } from './fields';
import type { StepState } from './step-states';

/** The live overview (命格): beside the form on wide frames, a bottom sheet on narrow ones. */
/** Edit links stay locked while the opening runs or awaits recovery. */
const props = defineProps<{ version?: string; draft: OpeningDraft; issues: readonly OpeningIssue[]; states: readonly StepState[]; step: number; sheet: boolean; startDisabled: boolean; starting: boolean; disabled?: boolean; pending?: boolean; progress?: string | null; canStop?: boolean }>();
const emit = defineEmits<{ edit: [step: number, field?: string]; start: []; stop: []; close: [] }>();
const id = useId();
const panel = ref<HTMLElement>();
const close = ref<HTMLButtonElement>();
const fortunes = computed(() => openingFortunes(props.draft, props.version));
const spiritRoot = computed(() => getOpeningEffectiveSpiritRoot(props.draft));
const doneCount = computed(() => props.states.filter((state) => state === 'done').length);
const opening = computed(() => openingBody(props.draft.opening));
const people = computed(() => [props.draft.protagonist.race, props.draft.protagonist.gender].filter((value) => value.trim()).join(' · '));
function stateLabel(state: StepState) { return state === 'issue' ? ccText('Needs attention') : state === 'done' ? ccText('Ready') : ccText('Not filled in'); }
function requestStart(event: MouseEvent) { if (event.detail > 1) return; emit('start'); }
function requestStop(event: MouseEvent) { if (event.detail > 1) return; emit('stop'); }
onMounted(async () => { if (props.sheet) { await nextTick(); close.value?.focus({ preventScroll: true }); } });
/** The sheet is modal: Escape closes it, and Tab wraps at its edges instead of leaving the frame. */
function keydown(event: KeyboardEvent) {
  if (!props.sheet) return;
  if (event.key === 'Escape') { event.stopPropagation(); emit('close'); return; }
  if (event.key !== 'Tab' || !panel.value) return;
  const controls = [...panel.value.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]')]
    .filter((control) => control.tabIndex >= 0 && !control.matches(':disabled'));
  const edge = event.shiftKey ? controls[0] : controls.at(-1);
  if (!edge || document.activeElement !== edge) return;
  event.preventDefault();
  (event.shiftKey ? controls.at(-1) : controls[0])!.focus();
}
</script>

<template>
  <aside
    ref="panel"
    class="cc-overview"
    :class="sheet ? 'cc-overview--sheet' : 'cc-overview--aside'"
    :role="sheet ? 'dialog' : 'complementary'"
    :aria-modal="sheet ? 'true' : undefined"
    :aria-labelledby="`${id}-name`"
    @keydown="keydown"
  >
    <div
      v-if="sheet"
      class="cc-overview__grab"
      aria-hidden="true"
    />
    <div class="cc-overview__body">
      <div>
        <div class="cc-overview__top">
          <span class="cc-overview__kicker">{{ ccText('Fate') }}</span>
          <span class="cc-overview__progress">{{ ccText('{done} / {total} ready', { done: doneCount, total: steps.length }) }}</span>
          <button
            v-if="sheet"
            ref="close"
            type="button"
            class="cc-icon-button cc-icon-button--sm"
            :aria-label="ccText('Close opening overview')"
            :title="ccText('Close opening overview')"
            @click="emit('close')"
          >
            <CcIcon name="close" />
          </button>
        </div>
        <h2
          :id="`${id}-name`"
          class="cc-overview__name"
          :class="{ 'cc-overview__name--empty': !draft.protagonist.name.trim() }"
        >
          {{ draft.protagonist.name.trim() || ccText('Name not entered') }}
        </h2>
        <p class="cc-overview__badges">
          <span class="cc-badge">{{ ccText('{mode} mode', { mode: modeLabels[draft.mode] }) }}</span>
          <span
            v-if="people"
            class="cc-badge"
          ><span class="cc-badge__text">{{ people }}</span></span>
        </p>
      </div>
      <div
        class="cc-overview__map"
        role="group"
        :aria-label="ccText('Setup progress')"
      >
        <button
          v-for="(item, index) in steps"
          :key="item.title"
          type="button"
          class="cc-overview__segment"
          :aria-label="ccText('Go to {step}', { step: item.title })"
          :aria-describedby="`${id}-state-${index}`"
          :aria-current="step === index ? 'step' : undefined"
          :disabled="disabled"
          @click="emit('edit', index)"
        >
          <span
            class="cc-overview__bar"
            :class="`cc-overview__bar--${states[index] === 'issue' ? 'issue' : step === index ? 'current' : states[index]}`"
          />
          <span
            :id="`${id}-state-${index}`"
            class="cc-sr-only"
          >{{ stateLabel(states[index]!) }}</span>
        </button>
      </div>
      <dl class="cc-facts">
        <div class="cc-facts__cell">
          <dt>{{ ccText('Realm') }}</dt>
          <dd>{{ draft.protagonist.realm || ccText('Not set') }}</dd>
        </div>
        <div class="cc-facts__cell">
          <dt>{{ ccText('Spirit root') }}</dt>
          <dd :class="spiritRoot ? 'cc-facts__value--serif' : draft.mode !== 'simple' ? 'cc-facts__value--missing' : undefined">
            {{ spiritRoot || ccText('Not set') }}
          </dd>
        </div>
        <div class="cc-facts__cell cc-facts__cell--wide">
          <dt>{{ ccText('Identity') }}</dt>
          <dd>{{ draft.protagonist.identity || ccText('Not set') }}</dd>
        </div>
      </dl>
      <div class="cc-overview__rows">
        <button
          type="button"
          class="cc-overview__row"
          :aria-label="ccText('Edit fortunes')"
          :disabled="disabled"
          @click="emit('edit', 1)"
        >
          <span class="cc-overview__key">{{ ccText('Fortunes') }}</span>
          <span
            v-if="fortunes.length"
            class="cc-tags"
          ><span
            v-for="item in fortunes"
            :key="item.name"
            class="cc-tag cc-tag--gold"
          >{{ item.name }}</span></span>
          <span
            v-else
            class="cc-quiet"
          >{{ ccText('No fortunes yet') }}</span>
          <CcIcon name="next" />
        </button>
        <button
          type="button"
          class="cc-overview__row"
          :aria-label="ccText('Edit techniques')"
          :disabled="disabled"
          @click="emit('edit', 1)"
        >
          <span class="cc-overview__key">{{ ccText('Techniques') }}</span>
          <span
            v-if="draft.protagonist.techniques.length"
            class="cc-tags"
          ><span
            v-for="item in draft.protagonist.techniques"
            :key="item.name"
            class="cc-tag"
          >{{ item.name }}</span></span>
          <span
            v-else
            class="cc-quiet"
          >{{ ccText('No techniques yet') }}</span>
          <CcIcon name="next" />
        </button>
        <button
          type="button"
          class="cc-overview__row"
          :aria-label="ccText('Edit companions')"
          :disabled="disabled"
          @click="emit('edit', 2)"
        >
          <span class="cc-overview__key">{{ ccText('Companions') }}</span>
          <span
            v-if="draft.companions.length"
            class="cc-tags"
          ><span
            v-for="item in draft.companions"
            :key="item.name"
            class="cc-tag"
          >{{ item.name }}</span></span>
          <span
            v-else
            class="cc-quiet"
          >{{ draft.mode === 'simple' ? ccText('No companions.') : ccText('Unavailable in this mode') }}</span>
          <CcIcon name="next" />
        </button>
        <button
          type="button"
          class="cc-overview__row"
          :aria-label="ccText('Edit opening')"
          :disabled="disabled"
          @click="emit('edit', 3)"
        >
          <span class="cc-overview__key">{{ ccText('Opening (overview row)') }}</span>
          <span>
            <span class="cc-overview__kind">{{ draft.opening.kind === 'fixed' ? ccText('Fixed opening') : ccText('Generated opening') }}</span>
            <span class="cc-overview__scene">{{ opening || (draft.opening.kind === 'fixed' ? ccText('Opening text has not been entered.') : ccText('The first turn will use your character and training settings.')) }}</span>
          </span>
          <CcIcon name="next" />
        </button>
      </div>
    </div>
    <div class="cc-overview__foot">
      <p
        v-if="pending"
        class="cc-state cc-state--issue"
        role="status"
      >
        <CcIcon name="alert" />{{ ccText('Complete the unfinished opening above before editing or starting again.') }}
      </p>
      <div
        v-if="issues.length"
        class="cc-state cc-state--issue"
        role="status"
      >
        <CcIcon name="alert" />
        <ul class="cc-state__list">
          <li
            v-for="(issue, index) in issues"
            :key="`${issue.field}:${issue.code}`"
          >
            <span :id="`${id}-issue-${index}`">{{ ccText(issue.code) }}</span>
            <button
              type="button"
              class="cc-link-button"
              :aria-label="ccText('Complete {section}', { section: steps[fieldStep(issue.field)]!.title })"
              :aria-describedby="`${id}-issue-${index}`"
              :disabled="disabled"
              @click="emit('edit', fieldStep(issue.field), issue.field)"
            >
              {{ ccText('Complete ') }}
            </button>
          </li>
        </ul>
      </div>
      <p
        v-else-if="!startDisabled && !pending"
        class="cc-state cc-state--ready"
        role="status"
      >
        <CcIcon name="check" />{{ ccText('Setup is complete. You can start the game.') }}
      </p>
      <p
        v-if="progress"
        class="cc-state"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {{ progress }}
      </p>
      <button
        v-if="canStop"
        type="button"
        class="cc-button cc-button--outline cc-button--block"
        @click="requestStop"
      >
        {{ ccText('Stop') }}
      </button>
      <button
        type="button"
        class="cc-button cc-button--primary cc-button--lg cc-button--block"
        :disabled="startDisabled"
        @click="requestStart"
      >
        {{ starting ? ccText('Starting story…') : ccText('Start game') }}<CcIcon name="forward" />
      </button>
      <p class="cc-overview__note">
        {{ draft.opening.kind === 'fixed' ? ccText('Starting writes the opening setup and the first turn.') : ccText('Starting writes the opening setup, then generates the first turn.') }}
      </p>
    </div>
  </aside>
</template>
