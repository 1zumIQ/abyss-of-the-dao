<script setup lang="ts">
import { computed } from 'vue';
import { getOpeningEffectiveFortunes, getOpeningEffectiveSpiritRoot, type OpeningDraft, type OpeningIssue } from '@daoyuan/catalog/opening/rules';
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
      <h2>启程前，再补上这几笔</h2>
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
            {{ issue.reason }} <span aria-hidden="true">↗</span>
          </button>
        </li>
      </ul>
    </div>
    <p
      v-else
      class="cc-ready"
    >
      <span aria-hidden="true">✓</span> 设定已齐备，可以开启故事。
    </p>
    <section class="cc-overview__section">
      <div class="cc-section-heading">
        <h2>{{ draft.protagonist.name || '尚未落名' }}</h2>
        <button
          type="button"
          class="cc-text-button"
          @click="emit('edit', 0)"
        >
          编辑人物 ↗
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
          @click="emit('edit', 1)"
        >
          编辑修行 ↗
        </button>
      </div>
      <h3>功法 · {{ draft.protagonist.techniques.length }}</h3>
      <p
        v-if="!draft.protagonist.techniques.length"
        class="cc-muted"
      >
        未设置功法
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
        未选择气运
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
        <h2>同行之人 · {{ draft.companions.length }}</h2>
        <button
          type="button"
          class="cc-text-button"
          @click="emit('edit', 2)"
        >
          编辑同行 ↗
        </button>
      </div>
      <p
        v-if="!draft.companions.length"
        class="cc-muted"
      >
        {{ draft.mode === 'simple' ? '此行暂独自出发。' : '当前模式不启用道侣设定。' }}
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
          @click="emit('edit', 3)"
        >
          编辑开场 ↗
        </button>
      </div>
      <p class="cc-prose">
        {{ draft.opening.kind === 'fixed' ? draft.opening.text || '尚未填写开场文本' : draft.opening.scene || '根据以上人物与修行设定生成首轮故事。' }}
      </p>
    </section>
  </section>
</template>
