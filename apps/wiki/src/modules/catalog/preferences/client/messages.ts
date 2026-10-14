import { defineMessages } from '@daoyuan/i18n/core';

export const messages = defineMessages({
  en: {
    migrationStorageUnavailable: "This environment cannot save migration data.",
    migrationNotSaved: "The browser did not save migration data. Try again or use a manual migration code.",
  },
  zh: {
    migrationStorageUnavailable: "当前环境无法保存迁移数据。",
    migrationNotSaved: "浏览器没有保存迁移数据，请重试或使用手动迁移码。",
  },
});
