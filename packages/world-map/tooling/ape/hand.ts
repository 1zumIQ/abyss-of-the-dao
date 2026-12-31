import { chance, mix, WONDERS } from '@daoyuan/world-map/ui/tooling';
import { across, brush, dab, dark, fill, ivory, line, lock, round } from './coat';
import { curled, index, thumb } from './fingers';

const { shut } = WONDERS.ape.hand;
const shade = ['#1f2a36ae', '#594442cd', '#2f2e35cf', '#8b705499'];
const ochre = ['#f1c479ba', '#a56930aa', '#5d402e91', '#e8ae5dbf'];
const silver = ['#fff4cecc', '#ac9278bf', '#e6c590df', '#fff3b1ae'];

/** The long hairs stream back over the wrist. The undercoat turns blue in the light of the cloud. */
function coat() {
  const arm = 'M70 -281C130 -317 178 -312 258 -293Q338 -272 409 -299L532 -337V-15L430 -31Q326 -43 273 -83Q234 -107 207 -134L154 -164L110 -201Z';
  fill(across(387, -292, 368, -50, '#fff5cc', '#deb876', '#95704a', '#6b5140', '#493e37', '#313239', '#263545'), arm);
  fill('#ba71384a', 'M180 -220Q236 -231 288 -250T424 -254L519 -294L472 -214Q399 -178 317 -182Q289 -152 233 -170Z');
  for (let i = 0; i < 60; i++) {
    const x = 209 + chance(i, 12) * 277;
    const h = chance(i, 4);
    const y = mix(-281, -123, h) + Math.sin(x * .017) * 11;
    lock(x, y, 64 + chance(i, 1) * 66, -47 + h * 113, 13 + chance(i, 3) * 37, chance(i, 9) * 42 - 17,
      ...h < .18 ? silver : h < .58 ? ochre : shade);
  }
  lock(209, -101, 167, 64, 59, 8, ...shade);
  lock(233, -82, 165, 61, 45, 24, ...shade);
  lock(265, -76, 130, 70, 27, 1, '#6b6259ae', '#b69873de', '#3a4349b5');
  lock(320, -292, 156, -54, 36, 25, ...silver);
  lock(186, -294, 171, -21, 31, 29, ...silver);
}

/** An old vermilion cord like the one at the little one's throat. */
function binding() {
  for (const offset of [27, 0]) {
    brush.save();
    brush.translate(offset + 7, 0);
    const loop = 'M330 -303C277 -244 246 -149 318 -61';
    line(dark, 26, loop);
    line(across(335, -304, 318, -68, '#fcac58', '#ce4c26', '#8c211d', '#511c28', '#2c252e'), 21, loop);
    line('#e7974c', 2.5, 'M325 -304Q270 -235 279 -166M305 -76L296 -91');
    line('#ffcc77', 2, 'M334 -299Q302 -259 299 -224M286 -213L284 -190');
    for (let i = 0; i < 19; i++) {
      const d = i / 18;
      const x = 285 + 42 * (2 * d - 1) ** 2;
      const y = -294 + 11.9 * i;
      line('#371d2687', 2.2, `M${x - 8} ${y + 3}q4 -4 17 -6`);
    }
    lock(292, -117, 77, 59, 31, 9, ...shade);
    brush.restore();
  }
  const knot = 'M272 -263Q294 -276 310 -252Q337 -221 306 -204C273 -189 265 -220 279 -233Q307 -261 323 -247';
  line('#582226', 15, knot);
  line('#ba3920', 10, knot);
  line('#f49e47', 2.6, 'M273 -267Q298 -277 313 -253M277 -222Q288 -244 305 -242M295 -205L304 -208');
  dab(round(288, -247, 20, ivory, '#e6a64b', '#935022', '#542c2d'), 295, -238, 14, 16, -.22);
  line('#ffd46c', 2.8, 'M284 -244L287 -237M304 -232L298 -226');
  line('#662921', 3.5, 'M288 -233L296 -246 300 -237 296 -232 293 -236');
  lock(176, -294, 134, -12, 21, -3, ...silver);
  lock(327, -298, 119, -29, 29, 14, ...silver);
  lock(189, -204, 98, -29, 27, 6, ...ochre);
  lock(213, -169, 93, -5, 23, 8, ...shade);
  lock(249, -83, 145, 20, 51, 41, ...shade);
}

/** The back of the hand rises above the three bent knuckles. Keep the deep arch between thumb and index. */
function palm(grip: number) {
  const arch = 'M-124 -158Q-132 -191 -99 -221C-96 -234 -34 -290 -10 -289Q16 -312 54 -302Q84 -326 140 -311Q214 -311 285 -269Q323 -237 315 -183Q313 -99 230 -83Q203 -93 177 -122Q169 -160 122 -181Q67 -208 33 -200Q-16 -202 -33 -162L-56 -132Q-96 -127 -124 -158Z';
  fill(across(103, -314, 137, -130, '#ebcf95', '#cc9d61', '#976236', '#5a3c31', '#3a3033', '#222b36'), arch);
  // Longitudinal tendons separate the three fingers from the ball of the thumb.
  fill(round(237, -173, 139, '#98603f', '#513a34', '#1c283400'), 'M104 -207Q202 -281 278 -219L310 -151L242 -75L155 -102Z');
  fill('#39252aa1', 'M-62 -178Q-21 -245 38 -246L173 -267Q79 -249 41 -224L15 -209L-48 -167Z');
  for (let i = 0; i < 48; i++) {
    const x = -5 + 218 * chance(i, 7);
    const h = chance(i, 15);
    const y = -301 + h * 88 + 12 * Math.cos(x * .026);
    lock(x, y, 54 + 70 * chance(i, 6), 27 * Math.sin(x / 43) - 9 + 31 * h, 26 + 24 * chance(i, 8), -17 + 41 * chance(i, 2),
      ...h < .19 ? silver : h < .67 ? ochre : shade);
  }
  lock(-61, -201, 70, -27, 32, 1, ...shade);
  lock(-31, -220, 120, -13, 35, -18, ...ochre);
  lock(16, -215, 70, 18, 37, 8, ...shade);
  lock(-111, -201, 89, -80, 29, -8, ...silver);
  lock(-96, -206, 136, -55, 37, -23, ...ochre);
  lock(-63, -230, 158, -66, 47, -38, ...silver);
  lock(-24, -264, 105, -53, 44, -25, ...silver);
  lock(52, -295, 147, -23, 44, -19 - grip * 8, ...silver);
  lock(84, -270, 133, -12, 24, -26, ...ochre);
  lock(27, -207, 134, -46, 30, 0, ...shade);
  lock(116, -208, 101, -18, 26, -14, ...ochre);
  lock(142, -202, 120, 8, 30, -33, ...shade);
  // The near pad turns up from the hollow below the knuckle.
  fill(round(171, -115, 76, '#ae7546', '#71412d', '#48302d', '#27324100'), 'M107 -88Q123 -218 231 -175Q250 -146 199 -85Q164 -64 107 -88Z');
  lock(110, -98, 91, -65, 33, -32, ...shade);
  lock(127, -80, 69, -41, 37, -18, ...ochre);
  lock(139, -76, 95, -9, 49, 25, ...shade);
  lock(157, -163, 127, -5, 69, 18, ...shade);
  lock(174, -142, 107, -7, 75, 29, ...shade);
  lock(191, -142, 85, 49, 39, 22, ...ochre);
  lock(182, -106, 99, -18, 32, 33, ...shade);
  lock(189, -95, 102, 43, 20, 19, '#48444a', '#856d50e3', '#d7b277a3');
  line('#fee7b8', 3.4, 'M-116 -198Q-109 -207 -94 -218M-74 -244L-46 -266M-3 -290L14 -300');
}

/** The index knuckle overlaps its own fur and the line of the curled fingers. */
function knuckle(grip: number) {
  brush.save();
  brush.translate(-88, -162);
  brush.rotate(mix(.21, -.276, grip) * .54);
  fill(round(-12, -26, 64, '#d59b5d', '#946039', '#53392d', '#43363500'), 'M-36 -6Q-34 -58 40 -72L64 -37L24 14L-32 30Z');
  lock(-34, -8, 45, -63, 22, -18, ...silver);
  lock(-22, -6, 60, -48, 22, -11, ...ochre);
  lock(-13, -21, 31, 48, 31, -1, ...ochre);
  lock(27, -9, 4, 54, 27, -6, ...shade);
  line('#2d2633cc', 2, 'M-11 1Q0 8 17 0M15 7L25 4');
  lock(-25, -24, -13, 53, 15, 5, ivory, '#ad7447', '#f9da8a');
  lock(24, -15, 41, -51, 24, -14, ...shade);
  line('#ffd28d', 2, 'M-21 -8L-16 -8M-13 4L-2 6');
  brush.restore();
}

export function giant(i: number) {
  const grip = i / shut;
  coat();
  curled(122, -223, .86, -.18 + .36 * grip);
  curled(66, -220, 1, -.25 + .24 * grip);
  curled(10, -216, .91, -.41 + .21 * grip);
  index(grip);
  thumb(grip);
  palm(grip);
  knuckle(grip);
  binding();
}
