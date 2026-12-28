import type { Course } from './course';

export const EXPLOSION_COURSE = { lasts: () => 20 } as const satisfies Course;
