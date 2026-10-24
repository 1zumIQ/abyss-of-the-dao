import { defineMessages } from '@daoyuan/i18n/core';

export const messages = defineMessages({
  en: {
    migrationStorageUnavailable: "This environment cannot save migration data.",
    migrationNotSaved: "The browser did not save migration data. Try again or use a manual migration code.",
    migrationStoredFavoritesUnreadable: "Saved favorites in this browser could not be read, so migration data was not merged.",
  },
  zh: {
    migrationStorageUnavailable: "当前环境无法保存迁移数据。",
    migrationNotSaved: "浏览器没有保存迁移数据，请重试或使用手动迁移码。",
    migrationStoredFavoritesUnreadable: "无法读取此浏览器已保存的收藏，因此没有合并迁移数据。",
  },
});
