export declare const COMMIT_TYPES: readonly string[];
export declare const SUMMARY_MAX_LENGTH: number;
/** The problems of a commit message as Git hands it to the commit-msg hook; none when it is acceptable. */
export declare function commitMessageProblems(message: string): string[];
