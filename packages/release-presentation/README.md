# @daoyuan/release-presentation

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

Release-content presentation shared by Registry's release pages and Review's submission views: safe Markdown and README rendering, the virtualized image gallery and its lightbox, the package type badge and theme tags, Tavern Helper script entry details, opening-preset values, the inventory and source pagers, the entry row button and entry flag tones, Workshop modal image renderers; package-tag and opening-field labels and byte formatting; their English and Chinese messages; and the release-content and Workshop modal stylesheets. Editor uses its opening-preset fields, values and package tags, and Script Review's report its safe Markdown. Registry's message catalog spreads these messages and Registry's stylesheet imports the release-content sheet after its directory styles. Domain owns the README preview cut and its limits; no Registry index, session, persistence or signing, no release-document reads and no review or authoring state

## Explicit entry examples

`/domain/package-tags`, `/domain/opening-preset-fields`, `/domain/format-bytes`, `/messages`, `/ui/SafeMarkdown`, `/ui/SafeReadme`, `/ui/client/ReleaseImageGallery`, `/ui/release-content.css`, `/ui/workshop-modal.css`
