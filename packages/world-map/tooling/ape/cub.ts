import { clamp, mix, WONDERS } from '@daoyuan/world-map/ui/tooling';
import { across, brush, dab, dark, fill, ivory, line, lock, round } from './coat';
import { face } from './face';

const { cub: { rest, toes, leap, ask, receive, keep, back, blink, watch, rock }, palms, heart } = WONDERS.ape;

/** Toes stay put as the heel comes up. One knee tucks back in flight. */
function leg(near: boolean, hip: number, seat: number, rise: number, fold: number, spring: number) {
  const x = near ? 9 + spring * 17 : -8 - spring * 6;
  const y = (near ? -17 : 4) * spring;
  const heel = y - rise * 10;
  const knee = x - 12 - fold * 17 + rise * 6;
  const k = (seat + heel) * .5 - fold * 11;
  const path = `M${hip} ${seat}L${knee} ${k}L${x + 4} ${heel - 6}`;
  line(dark, 16, path);
  line(across(knee, k, x + 9, heel, near ? '#bd7743' : '#664136', '#6d4234', '#252937'), 12.4, path);
  lock(knee + 1, k - 2, x + 7 - knee, heel - k, 11, -2, '#f9b96d9a', '#8d482d', '#75473172');
  brush.save();
  brush.translate(x - 9, y - 2);
  brush.rotate(-rise * .68 - .32 * spring);
  dab('#312831', 6, -1, 12, 5.7, -.09);
  for (let i = 0; i < 3; i++) {
    const u = -4 + 3.2 * i;
    dab('#733e32', u, -.6, 4.1, 3.2);
    line('#edb277', 1.8, `M${u - 3} 0q1 -4 4 -3`);
  }
  brush.restore();
  if (!near) return;
  const thigh = `M${hip + 3} ${seat - 3}Q${hip + 18} ${seat + 7} ${knee + 5} ${k - 3}`;
  line(across(hip, seat - 8, knee, k + 6, '#653729', '#994722', '#442d30'), 24, thigh);
  lock(hip + 1, seat - 6, knee - hip + 7, k - seat + 6, 22, -3, '#cc702b9c', '#ffa93991', '#502925a4');
  dab(round(knee, k - 4, 23, '#eab675', '#a1562b', '#563637', '#283344'), knee + 6, k - 4, 15.4, 13.5);
  lock(knee - 7, k - 8, 20, 16, 11, -3, '#f5c071ba', '#bc703575', '#5a3931ab');
  line('#ffd78d', 1.6, `M${knee - 7} ${k + 1}q-6 -11 5 -16`);
}

/** Turn the outstretched fingers up into a cup. */
function fingers(x: number, y: number, tilt: number, reach: number, cup: number, near: boolean) {
  brush.save();
  brush.translate(x, y);
  brush.rotate(tilt);
  const warm = near ? '#f0ac64' : '#b87142';
  dab(dark, 0, .5, 10, 6.4);
  dab(across(0, -7, 0, 6, '#ffe09f', warm, '#733530', '#352a30'), 0, 0, 9.7, 5.8);
  for (let i = 0; i < 4; i++) {
    const u = -10 - reach * (4 + 5 * Math.sin(i)) - (3 - i) * 2;
    const v = (i - 2) * (2 + reach * 2.6) - cup * 5;
    const one = `M-4 ${i * 2 - 3}Q-11 ${i * 2.6 - 3} ${u} ${v}`;
    line('#442b2b', 4.15, one);
    line(i < 2 ? warm : '#a25239', 2.6, one);
    dab(i ? '#ffd396' : ivory, u, v, 1.6, 1.47);
  }
  line('#532f29', 6.1, 'M3 -2L-1 -9');
  line(warm, 4.3, 'M3 -2L-1 -9');
  line(ivory, 1.5, 'M-2 -9L0 -7M-8 -4L-6 -4');
  brush.restore();
}

function arm(near: boolean, x: number, y: number, u: number, v: number, up: number, cup: number) {
  const dx = u - x;
  const dy = v - y;
  const span = Math.hypot(dx, dy);
  const bend = Math.sqrt(Math.max(0, 37 ** 2 - (span / 2) ** 2)) + cup * 24;
  const elbow = x + dx * .53 + (dy / span) * bend * (near ? .81 : -.56);
  const low = y + dy * .53 - (dx / span) * bend * 1.25;
  const path = `M${x} ${y}Q${elbow} ${low} ${u} ${v}`;
  line(dark, 19.5, path);
  line(across(x, y, u, v, near ? '#cb7730' : '#8b4626', '#6a3928', '#4d3231', '#292835'), 17.6, path);
  dab(round(x - 4, y - 3, 15, '#d0863d', '#a75b2e', '#6d3825', '#502a2600'), x, y, 13, 12);
  line(near ? '#eeb361' : '#ffc868', 3.3, `M${x - 1} ${y - 8}Q${elbow - 7} ${low - 7} ${u - 5} ${v - 6}`);
  const [a, b] = [(x + 2 * elbow + u) / 4, (y + 2 * low + v) / 4];
  lock(x, y, a - x + 3, b - y, 19, 2, '#f1b9579a', '#97481eba', '#ffce7cac', '#6a392cbb');
  lock(a, b, (u - a) * .8, (v - b) * .8, 14, -1, '#df9955a0', '#53302aa6', '#b0512286');
  fingers(u, v, (near ? -.3 : .56) * (1 - cup) + up * 1.23, up, cup, near);
}

/** The bright cord and its two uneven ends lift after the shoulders. */
function knot(x: number, y: number, breeze: number) {
  brush.save();
  brush.translate(x, y);
  brush.rotate(-.45 * breeze);
  fill(across(6, 0, 70, 6, '#70242a', '#ff5431', '#841728', '#ef5226'), 'M0 -6Q19 7 35 0T72 5Q57 1 44 7Q20 17 0 5M8 2Q19 24 37 22L46 31 Q12 25 5 8');
  line('#ffb962', 1.6, 'M18 3Q25 4 39 -1Q51 -4 55 -2M17 16L31 22');
  brush.restore();
}

/** Plant, strain, leave the rock, then wait with both hands together and draw them in under the chin. */
export function little(i: number) {
  const stretch = i <= leap ? clamp((i - rest) / (toes - rest)) : 0;
  const spring = i <= leap ? clamp((i - toes) / (leap - toes)) : 0;
  const lower = i < back ? clamp((back - i) / (back - keep)) : 0;
  const cup = clamp((i - ask) / (receive - ask)) * lower;
  const held = clamp((i - receive) / (keep - receive)) * lower;
  const surprise = clamp((i - watch) / (rock - 1 - watch));
  const fold = clamp(1 - i / rest) + held * .36;
  const shut = i >= blink && i < watch ? (i - blink) / 3 : Math.max(clamp((fold - .78) * 4.6), clamp((held - .78) * 4.6));
  const hip = 6 + fold * 6 - stretch * 6;
  const seat = -34 + fold * 12 - stretch * 20 - spring * 9;
  const x = hip - 13 - fold * 10 - stretch * 4 - cup * 2 + surprise * 14;
  const y = seat - 58 + fold * 10 - stretch * 6 + held * 1 - cup * 6 + surprise * 5;
  const shoulder = y + 36;
  const lift = stretch * .76 + spring * .24;
  const catchX = i > keep ? heart[0] : mix(palms[0], heart[0], held);
  const catchY = i > keep ? heart[1] : mix(palms[1], heart[1], held);
  const wrist = mix(-34 - 2 * fold - lift * 32 - surprise * 10, catchX + 8, cup);
  const wristY = mix(-53 + fold * 23 - lift * 116 + surprise * 7, catchY + 10, cup);

  leg(false, hip, seat, stretch, fold, spring);
  arm(false, x - 12, shoulder, wrist - 7, wristY - 4, lift, cup);
  knot(x + 18, shoulder, .25 + stretch * .88 - spring * 1.26 - fold * .67 - surprise);
  const body = `M${x - 15} ${shoulder - 14}Q${x - 25} ${shoulder} ${hip - 22} ${seat}Q${hip - 5} ${seat + 27} ${hip + 22} ${seat + 7}Q${hip + 28} ${shoulder + 3} ${x + 16} ${shoulder - 16}Z`;
  line(dark, 2.6, body);
  fill(across(hip - 27, seat, hip + 19, seat - 22, '#fed691', '#ce823f', '#ab5024', '#653023', '#263144'), body);
  lock(hip + 10, shoulder, 15, 38, 16, -6, '#b45b25cc', '#ffbe64ac', '#66402fae', '#d59037');
  lock(hip + 15, shoulder + 6, 13, 22, 13, -3, '#69442a', '#ffc676a1', '#dc7638');
  lock(hip - 20, shoulder - 1, 9, 25, 11, 8, '#ffda8fb0', '#9d512f88', '#ffeabc9b');
  lock(hip - 10, shoulder + 8, 8, 21, 16, -3, '#8d4824cc', '#995027', '#f8bf689b');
  leg(true, hip, seat, stretch, fold, spring);
  brush.save();
  brush.translate(x, shoulder - 4);
  fill('#76202b', 'M-21 -7Q-4 1 23 -9L25 -2Q6 11 -18 5Z');
  line('#ef4524', 4.7, 'M-18 -2Q-3 4 21 -4');
  line('#ffb24f', 1.6, 'M-17 2Q-10 5 2 2M10 1L21 -3');
  dab(round(-15, 5, 10, ivory, '#ffb839', '#8d3e18', dark), -13, 8, 5.5, 6.5);
  brush.restore();
  face(x, y, .65 + .21 * stretch - .32 * fold - .39 * cup - .37 * held + .49 * surprise, shut, held, Math.max(stretch, surprise, cup * (1 - held * 2)));
  const nearX = mix(-14 + 30 * stretch + 25 * spring + fold * 2 + 30 * surprise, catchX + 13, cup);
  const nearY = mix(-33 + fold * 17 - 5 * stretch - 6 * spring + 9 * surprise, catchY + 15, cup);
  arm(true, x + 17, shoulder + 4, nearX, nearY, 0, cup);
}
