import { defineMessages } from '@daoyuan/i18n/core';
import { messages as editorMessages } from '@/modules/authoring/ui/editor/messages';

/** Messages for the README section. */
export const messages = defineMessages({
  "en": {
    ...editorMessages.en,
    "readmeeditor.readmeMarkdownSource": "README Markdown source",
    "readmeeditor.readmeIsEmpty": "README is empty.",
    "readmeeditor.readmePreview": "README preview",
    "readmeeditor.writeTheWorkIntroductionAndInstructionsHereInMarkdown": "Introduce your work and explain how to use it on its public page. Markdown supported.",
    "readmeeditor.readmeSave": "README save",
    "readmeeditor.readmeView": "README view",
    "readmeeditor.insertImage": "Insert image",
    "readmeeditor.uploadAnImageInImagesAndStylesFirst": "Upload an image in Images and styles first",
    "loading.readmePreview": "README preview",
    "loading.readPreview": "Loading preview…"
  },
  "zh": {
    ...editorMessages.zh,
    "readmeeditor.readmeMarkdownSource": "README Markdown 源文",
    "readmeeditor.readmeIsEmpty": "README 尚为空。",
    "readmeeditor.readmePreview": "README 预览",
    "readmeeditor.writeTheWorkIntroductionAndInstructionsHereInMarkdown": "填写作品公开页的介绍和使用说明，支持 Markdown。",
    "readmeeditor.readmeSave": "README 保存",
    "readmeeditor.readmeView": "README 视图",
    "readmeeditor.insertImage": "插入图片",
    "readmeeditor.uploadAnImageInImagesAndStylesFirst": "先在「图片与样式」分区上传图片",
    "loading.readmePreview": "README 预览",
    "loading.readPreview": "正在加载预览…"
  },
});
