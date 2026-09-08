<script setup lang="ts">
import { computed, useId } from 'vue';
import { getOpeningEffectiveFortunes, getOpeningEffectiveSpiritRoot, type OpeningDraft, type OpeningIssue } from '@daoyuan/catalog/opening/rules';
import CcIcon from './CcIcon.vue';
import { fieldStep, modeLabels, steps } from './fields';
import PresetValueDetails from './PresetValueDetails.vue';
const props = defineProps<{ draft: OpeningDraft; issues: readonly OpeningIssue[] }>();
const emit = defineEmits<{ edit: [step: number, field?: string] }>();
const issueId = useId();
const fortunes = computed(() => getOpeningEffectiveFortunes(props.draft));
const profile = computed(() => ({
  gender: props.draft.protagonist.gender || '未设定',
  realm: props.draft.protagonist.realm || '未设定',
  spiritRoot: getOpeningEffectiveSpiritRoot(props.draft) || '未设定',
  identity: props.draft.protagonist.identity || '未设定',
  appearance: props.draft.protagonist.appearance || '未设定',
}));
</script>

<template>
  <section class="cc-overview">
    <div
      v-if="issues.length"
      class="cc-validation"
      role="status"
    >
      <h2>还有内容需要完善</h2>
      <ul>
        <li
          v-for="(issue, index) in issues"
          :key="`${issue.field}:${issue.reason}`"
        >
          <span :id="`${issueId}-${index}`">{{ issue.reason }}</span>
          <button
            type="button"
            class="cc-text-button"
            :aria-label="`去完善${steps[fieldStep(issue.field)]!.title}`"
            :aria-describedby="`${issueId}-${index}`"
            @click="emit('edit', fieldStep(issue.field), issue.field)"
          >
            去完善 <CcIcon name="forward" />
          </button>
        </li>
      </ul>
    </div>
    <p
      v-else
      class="cc-ready"
    >
      <CcIcon name="check" /> 设置已完成，可以开始游戏。
    </p>
    <section class="cc-overview__section">
      <div class="cc-section-heading">
        <h2>{{ draft.protagonist.name || '未填写姓名' }}</h2>
        <button
          type="button"
          class="cc-text-button"
          aria-label="编辑人物"
          @click="emit('edit', 0)"
        >
          <CcIcon name="edit" />编辑
        </button>
      </div>
      <p class="cc-eyebrow">
        {{ modeLabels[draft.mode] }}模式 · {{ draft.protagonist.race || '种族未设定' }}
      </p>
      <PresetValueDetails :value="profile" />
    </section>
    <section class="cc-overview__section">
      <div class="cc-section-heading">
        <h2>修行与气运</h2>
        <button
          type="button"
          class="cc-text-button"
          aria-label="编辑修行"
          @click="emit('edit', 1)"
        >
          <CcIcon name="edit" />编辑
        </button>
      </div>
      <h3>功法 · {{ draft.protagonist.techniques.length }}</h3>
      <p
        v-if="!draft.protagonist.techniques.length"
        class="cc-muted"
      >
        还没有功法
      </p>
      <p
        v-for="item in draft.protagonist.techniques"
        :key="item.name"
        class="cc-prose"
      >
        <strong>{{ item.name }}</strong> · {{ item.description }}<br>
        <span class="cc-muted">{{ item.type || '未知类型' }} · {{ item.realm || '未入门' }} · 熟练度 {{ item.proficiency ?? 0 }}%</span>
      </p>
      <h3>气运 · {{ fortunes.length }}</h3>
      <p
        v-if="!fortunes.length"
        class="cc-muted"
      >
        还没有气运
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
        <h2>道侣 · {{ draft.companions.length }}</h2>
        <button
          type="button"
          class="cc-text-button"
          aria-label="编辑道侣"
          @click="emit('edit', 2)"
        >
          <CcIcon name="edit" />编辑
        </button>
      </div>
      <p
        v-if="!draft.companions.length"
        class="cc-muted"
      >
        {{ draft.mode === 'simple' ? '没有道侣。' : '当前模式不启用道侣。' }}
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
        <h2>{{ draft.opening.kind === 'fixed' ? '固定开场' : '情景生成' }}</h2>
        <button
          type="button"
          class="cc-text-button"
          aria-label="编辑开场"
          @click="emit('edit', 3)"
        >
          <CcIcon name="edit" />编辑
        </button>
      </div>
      <p class="cc-prose">
        {{ draft.opening.kind === 'fixed' ? draft.opening.text || '还没有填写开场正文。' : draft.opening.scene || '将根据人物与修行设定生成首轮。' }}
      </p>
    </section>
  </section>
</template>
