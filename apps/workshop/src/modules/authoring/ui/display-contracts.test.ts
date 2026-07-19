import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from '@jest/globals';

function source(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

describe('authoring display field UI contracts', () => {
  it('uses owning content limits for create and basic editor controls', () => {
    const createForm = source('./create/PackageCreateForm.tsx');
    const basicForm = source('./editor/basic/BasicInformationForm.tsx');

    expect(createForm).toContain('maxLength={WORKSHOP_PACKAGE_TITLE_MAX_LENGTH}');
    expect(basicForm).toContain('maxLength={WORKSHOP_PACKAGE_TITLE_MAX_LENGTH}');
    expect(basicForm).toContain('maxLength={WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH}');
    expect(createForm).not.toContain('maxLength={120}');
    expect(basicForm).not.toContain('maxLength={120}');
  });

  it('uses the shared display-label limit for entry and asset controls', () => {
    const entryFields = source('./editor/entries/EntryFields.tsx');
    const entryWorkspace = source('./editor/entries/EntryWorkspace.tsx');
    const assetWorkspace = source('./editor/assets/AssetStylesWorkspace.tsx');

    expect(entryFields).toContain('maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH}');
    expect(entryWorkspace).toContain('maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH}');
    expect(assetWorkspace).toContain('maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH}');
  });

  it('keeps sorting accessible, identity based, and separated by persisted order domain', () => {
    const sortableList = source('./components/sortable-list/AccessibleSortableList.tsx');
    const entryWorkspace = source('./editor/entries/EntryWorkspace.tsx');
    const assetWorkspace = source('./editor/assets/AssetStylesWorkspace.tsx');

    expect(sortableList).toContain('useSensor(PointerSensor');
    expect(sortableList).toContain('useSensor(KeyboardSensor');
    expect(sortableList).toContain('sortableKeyboardCoordinates');
    expect(sortableList).toContain('按空格键拾取项目');
    expect(entryWorkspace).toContain('contextId="worldbook-entry-order-sortable"');
    expect(entryWorkspace).toContain('contextId="regex-entry-order-sortable"');
    expect(entryWorkspace).toContain('aria-label="新肖像变体名称"');
    expect(entryWorkspace).toContain('aria-label={`拖动排序 ${entry.label}`}');
    expect(assetWorkspace).toContain('aria-label={`拖动排序 ${style.path}`}');
  });
});
