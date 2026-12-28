import type { Course } from './course';

export const SUNS_COURSE = { lasts: () => 12 } as const satisfies Course;
