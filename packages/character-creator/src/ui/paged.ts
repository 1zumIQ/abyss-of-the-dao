import { computed, ref, watch, type Ref, type WatchSource } from 'vue';

/** Shows a long list a page at a time. The page count resets only when `resetOn` changes (a search or filter), not
    when the list is recomputed for another reason, such as picking an item. */
export function usePaged<T>(source: Readonly<Ref<readonly T[]>>, resetOn: WatchSource[], size = 30) {
  const shown = ref(size);
  watch(resetOn, () => { shown.value = size; });
  const visible = computed(() => source.value.slice(0, shown.value));
  const remaining = computed(() => Math.max(0, source.value.length - shown.value));
  return { visible, remaining, size, more: () => { shown.value += size; } };
}
