'use client';
import type {
  EditorNavigationState,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEditorBasicV1,
  WorkshopAuthoringEntryReadModelV1,
} from '@daoyuan/editor/authoring/domain';

import { BasicInformationForm } from './basic/BasicInformationForm';
import { EntryEditor } from './entries/EntryEditor';
import { useEntryImageUpload } from './entries/use-entry-image-upload';

export function QuickCharacterWorkspace({ initial, entry, assets, editable, navigation }: Readonly<{
  initial: WorkshopAuthoringEditorBasicV1;
  entry: WorkshopAuthoringEntryReadModelV1;
  assets: WorkshopAuthoringAssetsReadModelV1;
  editable: boolean;
  navigation: EditorNavigationState;
}>) {
  const { assetController, uploadEntryImage } = useEntryImageUpload(assets);
  return (
    <div className="c-quick-character">
      <EntryEditor
        initial={entry}
        assets={assetController.snapshot.value}
        editable={editable}
        focusPointer={navigation.entryId ? navigation.focusPointer : null}
        textPosition={navigation.textPosition}
        onUploadImage={uploadEntryImage}
        variant="single_character"
      />
      <BasicInformationForm
        initial={initial}
        initialAssets={assets}
        editable={editable}
        focusPointer={navigation.entryId ? null : navigation.focusPointer}
        variant="single_character"
      />
    </div>
  );
}
