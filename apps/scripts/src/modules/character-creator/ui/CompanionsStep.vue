<script setup lang="ts">
import { ref } from 'vue';
import type { Companion, Fortune, Technique } from '@daoyuan/catalog/opening/contracts';
import type { AtomicField } from '@daoyuan/catalog/opening/directory';
import type { OpeningDraft } from '@daoyuan/catalog/opening/rules';
import NamedItemEditor from './NamedItemEditor.vue';
import { summarizeValue } from './fields';
defineProps<{ draft: OpeningDraft; selected?: number; disabled: boolean }>();
const emit = defineEmits<{ select: [index: number]; add: [item: Companion]; update: [item: Companion]; remove: [index: number]; field: [field: AtomicField, apply?: (value: unknown) => void] }>();
const adding = ref(false);
const editing = ref(false);
function save(item: Companion | Technique | Fortune) { if (adding.value) emit('add', item); else emit('update', item); adding.value = false; editing.value = false; }
</script>

<template>
  <div
    v-if="draft.mode !== 'simple'"
    class="cc-note"
  >
    <h2>此行，先独自启程</h2>
    <p>普通与困难模式不启用道侣。你仍可浏览预设，选用时会提示跳过；切回简单模式后可添加多位同行之人。</p>
  </div>
  <button
    type="button"
    class="cc-text-button"
    :disabled="disabled"
    @click="emit('field', 'companions')"
  >
    从工坊添加道侣 ↗
  </button>
  <template v-if="draft.mode === 'simple'">
    <div class="cc-section-heading">
      <h2>
        同行名录 <span class="cc-count">{{ draft.companions.length }}</span>
      </h2>
      <button
        type="button"
        class="cc-text-button"
        :disabled="disabled"
        @click="adding = true; editing = false"
      >
        ＋ 添加道侣
      </button>
    </div>
    <div
      v-if="draft.companions.length"
      class="cc-companion-tabs"
      role="group"
      aria-label="当前道侣"
    >
      <button
        v-for="(item, index) in draft.companions"
        :key="index"
        type="button"
        :aria-pressed="selected === index && !adding"
        @click="emit('select', index); adding = false; editing = false"
      >
        {{ item.name }}
      </button>
    </div>
    <div v-if="adding">
      <h3>添一位同行之人</h3>
      <NamedItemEditor
        kind="companion"
        :disabled="disabled"
        @save="save"
        @cancel="adding = false"
        @field="(field, apply) => emit('field', `companion.${field}` as AtomicField, apply)"
      />
    </div>
    <template v-else-if="selected !== undefined && draft.companions[selected]">
      <div class="cc-section-heading">
        <h3>{{ draft.companions[selected]!.name }}</h3>
        <div class="cc-item-actions">
          <button
            type="button"
            class="cc-text-button"
            :disabled="disabled"
            @click="emit('field', 'companion')"
          >
            选用道侣资料 ↗
          </button>
          <button
            type="button"
            class="cc-text-button"
            :disabled="disabled"
            @click="editing = !editing"
          >
            {{ editing ? '收起编辑' : '编辑人物' }}
          </button>
          <button
            type="button"
            class="cc-text-button"
            :disabled="disabled"
            @click="emit('remove', selected)"
          >
            删除道侣
          </button>
        </div>
      </div>
      <NamedItemEditor
        v-if="editing"
        :key="selected"
        kind="companion"
        :item="draft.companions[selected]"
        :disabled="disabled"
        @save="save"
        @cancel="editing = false"
        @field="(field, apply) => emit('field', `companion.${field}` as AtomicField, apply)"
      />
      <p
        v-else
        class="cc-prose"
      >
        {{ summarizeValue(draft.companions[selected]) }}
      </p>
      <p class="cc-muted">
        在编辑框旁选用预设，只填入对应字段；完整道侣会加入名录。
      </p>
    </template>
    <div
      v-else
      class="cc-empty cc-empty--compact"
    >
      <span aria-hidden="true">◇</span>
      <p>此间尚无人相伴。</p>
      <p class="cc-muted">
        添加人物，或从预设中选一位同行之人。
      </p>
    </div>
  </template>
</template>
