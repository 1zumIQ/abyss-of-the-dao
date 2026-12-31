import 'server-only';

import {
  WorkshopReviewProtocolSchemaVersion,
  listReviewDecisionsQuerySchemaV1,
  listReviewQueueQuerySchemaV1,
  reviewDecisionsCursorSchemaV1,
  reviewQueueCursorSchemaV1,
  type ListReviewDecisionsQueryV1,
  type ListReviewQueueQueryV1,
} from '@daoyuan/review/domain';
import type { WorkshopQuerySource } from '@/app/workshop/_lib/query';
import { parseWorkshopList } from '@/app/workshop/api/_lib/query';

export function parseWorkshopReviewDecisionsQuery(
  source: WorkshopQuerySource,
): ListReviewDecisionsQueryV1 | null {
  return parseWorkshopList(source, listReviewDecisionsQuerySchemaV1, ['packageType'],
    { version: WorkshopReviewProtocolSchemaVersion, cursor: reviewDecisionsCursorSchemaV1 });
}

export function parseWorkshopReviewQueueQuery(
  source: WorkshopQuerySource,
): ListReviewQueueQueryV1 | null {
  return parseWorkshopList(source, listReviewQueueQuerySchemaV1, ['packageType', 'lane'],
    { version: WorkshopReviewProtocolSchemaVersion, cursor: reviewQueueCursorSchemaV1 });
}
