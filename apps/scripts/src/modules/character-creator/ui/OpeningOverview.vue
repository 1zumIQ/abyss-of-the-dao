<script setup lang="ts">
import { computed } from 'vue';
import { getOpeningEffectiveFortunes, getOpeningEffectiveSpiritRoot, type OpeningDraft, type OpeningIssue } from '@daoyuan/catalog/opening/rules';
import CcIcon from './CcIcon.vue';
import { fieldStep, modeLabels, summarizeValue } from './fields';
const props = defineProps<{ draft: OpeningDraft; issues: readonly OpeningIssue[] }>();
const emit = defineEmits<{ edit: [step: number, field?: string] }>();
const fortunes = computed(() => getOpeningEffectiveFortunes(props.draft));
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
          v-for="issue in issues"
          :key="`${issue.field}:${issue.reason}`"
        >
          <button
            type="button"
            class="cc-text-button"
            @click="emit('edit', fieldStep(issue.field), issue.field)"
          >
            {{ issue.reason }} <CcIcon name="forward" />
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
      <dl class="cc-definition">
        <template
          v-for="field in [{key:'gender',label:'性别'},{key:'identity',label:'身份'},{key:'realm',label:'境界'}] as const"
          :key="field.key"
        >
          <dt>{{ field.label }}</dt>
          <dd>{{ draft.protagonist[field.key] || '未设定' }}</dd>
        </template>
        <dt>灵根</dt>
        <dd>{{ getOpeningEffectiveSpiritRoot(draft) || '未设定' }}</dd>
        <dt>容貌</dt>
        <dd class="cc-prose">
          {{ draft.protagonist.appearance || '未设定' }}
        </dd>
      </dl>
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
      <p
        v-for="item in draft.companions"
        :key="item.name"
        class="cc-prose"
      >
        {{ summarizeValue(item) }}
      </p>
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
