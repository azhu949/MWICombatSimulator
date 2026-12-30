<template>
  <Tabs
    :model-value="modelValue"
    :class="compact ? 'min-w-0' : 'surface-panel p-2'"
    :aria-label="ariaLabel"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <TabsList
      :aria-label="ariaLabel"
      :class="
        compact
          ? 'grid max-w-full grid-cols-2'
          : ['grid h-auto w-full gap-1 border-0 bg-transparent p-0', tabsGridClass]
      "
    >
      <TabsTrigger
        v-for="tab in tabs"
        :key="tab.value"
        :value="tab.value"
        :class="
          compact
            ? 'min-h-9 min-w-0 whitespace-normal px-3 data-[state=active]:text-primary'
            : 'h-auto min-w-0 flex-col items-start px-3 py-2.5 text-left data-[state=active]:bg-accent'
        "
      >
        <span class="font-heading text-sm font-semibold">{{ tab.label }}</span>
        <span v-if="!compact" class="mt-1 whitespace-normal text-xs font-normal leading-5 text-muted-foreground">{{
          tab.description
        }}</span>
      </TabsTrigger>
    </TabsList>
  </Tabs>
</template>

<script setup>
import { computed } from 'vue';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs/index.js';

const props = defineProps({
  compact: Boolean,
  modelValue: {
    type: String,
    required: true,
  },
  tabs: {
    type: Array,
    required: true,
  },
  ariaLabel: {
    type: String,
    default: '',
  },
});

// 分页按钮列数随实际分页数收缩：铁牛态只有「基础设置 / 战斗属性」两页，
// 固定三列会在右侧留出一整格空档（与首页主体单列布局不合）。
const tabsGridClass = computed(() => (props.tabs.length >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'));

defineEmits(['update:modelValue']);
</script>
