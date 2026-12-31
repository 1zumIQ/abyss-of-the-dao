/**
 * How a reader stands with the login on one open map. They are free until they touch the rift. The first login holds them there, and only a second one lets them go: nothing else they do, no
 * redraw and no waiting changes that. The encounter owns this for as long as the map is open, and tells the page every change.
 */
export const STAYS = ['free', 'entering', 'held', 'leaving'] as const;
export type Stay = typeof STAYS[number];
/** The rift was touched, its login has come to the end or could not play, or the rift is out of reach for good. */
export type StayEvent = 'touched' | 'arrived' | 'failed' | 'stranded';

const NEXT: Readonly<Record<Stay, Readonly<Partial<Record<StayEvent, Stay>>>>> = {
  free: { touched: 'entering' },
  entering: { arrived: 'held', failed: 'free', stranded: 'free' },
  held: { touched: 'leaving', stranded: 'free' },
  leaving: { arrived: 'free', failed: 'held', stranded: 'free' },
};
/** What comes of it. Whatever does not belong to a state leaves that as it is. */
export const stayAfter = (stay: Stay, event: StayEvent): Stay => NEXT[stay][event] ?? stay;

/** Whether a login plays, which takes no input. */
export const isPlaying = (stay: Stay) => stay === 'entering' || stay === 'leaving';
/** With what a map goes on that has to begin anew on another thread: a login cannot be resumed there, and one that broke off holds nobody. */
export const stayResumed = (stay: Stay): Stay => (isPlaying(stay) ? 'free' : stay);
