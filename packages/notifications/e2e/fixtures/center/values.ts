import { NOTIFICATION_LIMITS, notificationRankedOptionSchema } from '../../../src/contracts';

// Full-width characters wrap into the most lines a label of this length can take.
const sentence = '月夜云海之上的问道楼阁，宗门长老在秋试之前聚集灯笼与卷轴，弟子们沿着石桥列队等候开阵。';

/** A choice label at the option label limit, which the enlarged image preview shows as its title. */
export const longOptionLabel = notificationRankedOptionSchema.shape.label.parse(
  sentence.repeat(Math.ceil(NOTIFICATION_LIMITS.optionLabel / sentence.length)).slice(0, NOTIFICATION_LIMITS.optionLabel),
);
