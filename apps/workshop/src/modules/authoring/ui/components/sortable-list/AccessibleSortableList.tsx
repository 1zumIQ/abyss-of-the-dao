'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/messages';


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
  const translateCopy = useTranslations(messages);
  const SCREEN_READER_INSTRUCTIONS: ScreenReaderInstructions = {
  draggable: translateCopy("screenReaderInstructions.pressSpaceToPickUpAnItemUseThe"),
};
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const announcements = useMemo<Announcements>(() => {
    const label = (id: string | number) => getItemLabel(String(id));
    return {
      onDragStart: ({ active }) => translateCopy("accessiblesortablelist.pickedUp", { value1: String(label(active.id)) }),
      onDragOver: ({ active, over }) => over
        ? translateCopy("accessiblesortablelist.movedToThePositionOf", { value1: String(label(active.id)), value2: String(label(over.id)) })
        : translateCopy("accessiblesortablelist.leftTheSortableArea", { value1: String(label(active.id)) }),
      onDragEnd: ({ active, over }) => over
        ? translateCopy("accessiblesortablelist.droppedAtThePositionOf", { value1: String(label(active.id)), value2: String(label(over.id)) })
        : translateCopy("accessiblesortablelist.theOrderOfHasNotChanged", { value1: String(label(active.id)) }),
      onDragCancel: ({ active }) => translateCopy("accessiblesortablelist.cancelledMoving", { value1: String(label(active.id)) }),
    };
  }, [getItemLabel, translateCopy]);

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
