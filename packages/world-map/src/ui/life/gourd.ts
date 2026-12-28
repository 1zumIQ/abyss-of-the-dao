import type { Course } from './course';

export const GOURD_COURSE = { lasts: () => 10 } as const satisfies Course;
