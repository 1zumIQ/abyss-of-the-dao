'use client';

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type ScreenReaderInstructions,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMemo, type ReactNode } from 'react';

const SCREEN_READER_INSTRUCTIONS: ScreenReaderInstructions = {
  draggable: '按空格键拾取项目，使用方向键移动，再按空格键放置；按 Escape 取消。',
};

export interface AccessibleSortableListProps {
  children: ReactNode;
  contextId: string;
  getItemLabel: (id: string) => string;
  items: readonly string[];
  onReorder: (activeId: string, overId: string) => void | Promise<void>;
}

export function AccessibleSortableList({
  children,
  contextId,
  getItemLabel,
  items,
  onReorder,
}: AccessibleSortableListProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const announcements = useMemo<Announcements>(() => {
    const label = (id: string | number) => getItemLabel(String(id));
    return {
      onDragStart: ({ active }) => `已拾取 ${label(active.id)}。`,
      onDragOver: ({ active, over }) => over
        ? `${label(active.id)} 已移动到 ${label(over.id)} 的位置。`
        : `${label(active.id)} 已离开可排序区域。`,
      onDragEnd: ({ active, over }) => over
        ? `${label(active.id)} 已放置到 ${label(over.id)} 的位置。`
        : `${label(active.id)} 的排序未改变。`,
      onDragCancel: ({ active }) => `已取消移动 ${label(active.id)}。`,
    };
  }, [getItemLabel]);

  return (
    <DndContext
      id={contextId}
      accessibility={{ announcements, screenReaderInstructions: SCREEN_READER_INSTRUCTIONS }}
      collisionDetection={closestCenter}
      sensors={sensors}
      onDragEnd={({ active, over }) => {
        if (!over || active.id === over.id) return;
        void onReorder(String(active.id), String(over.id));
      }}
    >
      <SortableContext items={[...items]} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

type SortableResult = ReturnType<typeof useSortable>;

export interface AccessibleSortableItemRenderProps {
  attributes: SortableResult['attributes'];
  isDragging: boolean;
  listeners: SortableResult['listeners'];
  setActivatorNodeRef: SortableResult['setActivatorNodeRef'];
}

export interface AccessibleSortableItemProps {
  children: (props: AccessibleSortableItemRenderProps) => ReactNode;
  className?: string;
  disabled: boolean;
  id: string;
}

export function AccessibleSortableItem({
  children,
  className,
  disabled,
  id,
}: AccessibleSortableItemProps) {
  const {
    attributes,
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id, disabled });

  return (
    <li
      ref={setNodeRef}
      className={className}
      data-dragging={isDragging || undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      {children({ attributes, isDragging, listeners, setActivatorNodeRef })}
    </li>
  );
}
