import { defineMessages } from '@daoyuan/i18n/core';
import { messages as editorMessages } from '../messages';

/** Messages for the README section. */
export const messages = defineMessages({
  "en": {
    ...editorMessages.en,
    "readmeeditor.readmeMarkdownSource": "README source",
    "readmeeditor.readmeIsEmpty": "README is empty.",
    "readmeeditor.readmePreview": "README preview",
    "readmeeditor.writeTheWorkIntroductionAndInstructionsHereInMarkdown": "Introduction and usage notes for the public page. Markdown supported.",
    "readmeeditor.readmeSave": "README save",
    "readmeeditor.readmeView": "README view",
    "readmeeditor.insertImage": "Insert image",
    "readmeeditor.uploadAnImageInImagesAndStylesFirst": "Upload an image in Images and styles first",
    "loading.readmePreview": "README preview",
    "loading.readPreview": "Loading…"
  },
  "zh": {
    ...editorMessages.zh,
    "readmeeditor.readmeMarkdownSource": "README 源码",
    "readmeeditor.readmeIsEmpty": "README 为空。",
    "readmeeditor.readmePreview": "README 预览",
    "readmeeditor.writeTheWorkIntroductionAndInstructionsHereInMarkdown": "公开页的介绍和使用说明，支持 Markdown。",
    "readmeeditor.readmeSave": "README 保存",
    "readmeeditor.readmeView": "README 视图",
    "readmeeditor.insertImage": "插入图片",
    "readmeeditor.uploadAnImageInImagesAndStylesFirst": "请先在「图片与样式」上传图片",
    "loading.readmePreview": "README 预览",
    "loading.readPreview": "加载中…"
  },
});
