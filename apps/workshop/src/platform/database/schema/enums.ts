import { pgEnum } from 'drizzle-orm/pg-core';

export const workshopProfileStatus = pgEnum('workshop_profile_status', [
  'active',
  'banned',
]);

export const workshopRole = pgEnum('workshop_role', ['moderator', 'admin']);

export const workshopRoleGrantSource = pgEnum('workshop_role_grant_source', [
  'bootstrap',
  'admin',
]);

export const workshopPackageType = pgEnum('workshop_package_type', ['dlc', 'mod']);

export const workshopWorkItemStatus = pgEnum('workshop_work_item_status', [
  'draft',
  'submitted',
  'awaiting_review',
  'rejected',
  'approved',
  'publishing',
  'publish_failed',
  'published',
]);
