import { mix, smooth, TURN, WONDERS } from '@daoyuan/world-map/ui/tooling';
import { give } from '../kit/gpu';
import { bloom, coat, face, hand, mark, paper, pen, skirt, sleeve } from './traders';

const { stall, chase, cell, sole } = WONDERS.bargain;
const [gold, sun, ink, silk] = ['#d09a44', '#fff2bf', '#223039', '#b53422'];

/** A jade bottle and two scrolls. First the front corner of the red cloth comes up, then the other three. */
function wares(x: number, y: number, fold: number, pitch: number) {
  pen.save();
  pen.translate(x, y);
  pen.rotate(pitch);
  const width = 36 - 13 * fold;
  const lip = 5 + 35 * fold;
  mark(`M${-width} -5L${width} -6L${width - 2} 3L1 7L${-width + 1} 2Z`, '#752827');
  mark(`M${-width} -3L${-width + 7} 0L-15 ${20 - 16 * fold}L-20 4Z`, '#cf4423');
  mark(`M${-width + 3} -1L-15 ${18 - 16 * fold}`, gold, 1.8);
  pen.save();
  pen.translate(8, -10);
  pen.rotate(.18 + fold * .84);
  for (const a of [0, 7]) {
    mark(`M-7 ${-a}L15 ${-a}`, '#7e481f', 8.5);
    mark(`M-8 ${-a - 1}L14 ${-a - 1}`, '#ffd573', 5.8);
    mark(`M4 ${-a - 4}v7`, silk, 3.8);
  }
  pen.restore();
  bloom(-10, -19, 30, 28, '#86f7c767');
  mark('M-14 -31H-6L-5 -23Q9 -14 -2 -4Q-10 2 -19 -5Q-28 -16 -14 -23Z', '#164344');
  mark('M-13 -28H-7L-6 -21C6 -12 -7 1 -17 -7Q-25 -14 -13 -22Z', '#42a89a');
  mark('M-14 -20Q-21 -14 -17 -10Q-17 -16 -7 -19L-9 -26H-13Z', '#a6f7c6');
  mark('M-15 -31H-6M-17 -23L-6 -24M-17 -4H-5', gold, 3.3);
  mark('M-16 -15L-14 -17M-15 -31L-10 -32', sun, 2.5);
  mark(`M${-width} ${-lip}Q1 ${4 - lip * .3} ${width} ${-lip + 4}
    Q${width + 5} 7 4 6L-11 5Q${-width} 4 ${-width} ${-lip}Z`, '#922729');
  mark(`M${-width} ${-lip}Q-12 ${-lip * .59} 12 0Q${-width * .84} 9 ${-width} ${-lip}Z`, '#e0522c');
  mark(`M${-width} ${-lip}Q-7 ${1 - lip * .2} ${width - 2} ${-lip + 5}`, '#feb14d', 2);
  if (fold > .25) {
    pen.save();
    pen.scale(.88 + .12 * fold, smooth((fold - .25) / .7));
    mark('M-21 -28Q-14 -37 -6 -36L4 -42L20 -25L14 -8Z', '#a92c24');
    mark('M-20 -25L-7 -35L-10 -27L3 -12Z', '#fa8540');
    mark('M-11 -30Q3 -10 19 -24M-17 -31Q-26 -24 -18 -15', gold, 3.2);
    mark('M-5 -34L-13 -46L3 -39L12 -47L8 -32Z', silk);
    mark('M-6 -35L7 -36M-12 -44L-6 -41', sun, 2);
    pen.restore();
  }
  pen.restore();
}

/** Both bodies hold the last offer. Only the faces turn towards the interruption. */
function customer(offer: number, look: number, grab: number) {
  const open = smooth(grab / .32);
  const close = smooth((grab - .28) / .52);
  const duck = smooth((grab - .68) / .32);
  const raised = smooth(offer * 1.65);
  const stretch = 5 * raised + 11 * open - 25 * close;
  const high = 73 - 2 * raised - 5 * open + 8 * close - 23 * duck;
  const lean = .09 * raised + .27 * open - .47 * close - .25 * duck;
  const x = 80 - 50 * close - 66 * duck;
  const y = -93 + 22 * close + 29 * duck;
  pen.save();
  // The left heel is behind the cap of the stone baluster.
  pen.clip(new Path2D('M-140 -200H140V30H-14V-4Q-18 -26 -43 -15L-70 -2H-140Z'));
  bloom(25, 1, 67, 12, '#23303993');
  bloom(-15, 1, 16, 4, '#132131e9');
  bloom(21, -2, 17, 4, '#132131bc');
  skirt(false, stretch, high, 0, offer, 0);
  pen.restore();
  sleeve(false, stretch + 12, -high - 30, mix(24, x + 14, open), mix(-51, y - 12, open), false);
  pen.save();
  pen.translate(stretch, -high);
  pen.rotate(lean);
  coat(false, 0, offer);
  faceAt(false, 1 - look - 2 * duck, -.04 - look * .05 + open * .1, look, 0, offer);
  pen.restore();
  if (close < 1) bloom(80, -89, 45 * (1 - close), 10, '#472c1ddd');
  wares(x, y, close, -.28 * close);
  const palm = mix(15 + 38 * raised, x - 16 + 25 * duck, open);
  const up = mix(-65 - 32 * raised - 9 * offer, y - 8, open);
  sleeve(false, stretch - 9 + 16 * duck, -high - 33, palm, up);
  hand(palm, up, .25 + open * 1.35 - 3 * duck, open > .17 || raised < .4 ? 0 : offer > .73 ? 2 : 1);
}

function faceAt(shop: boolean, turn: number, nod: number, surprise: number, wind: number, flick: number) {
  pen.save();
  pen.translate((shop ? -3 : 4) + turn * 5, -58 - 3 * surprise);
  const back = !wind && !shop && turn < 0;
  if (back) pen.scale(-1, 1);
  face(shop, back ? -turn : turn, nod, surprise, wind, flick);
  pen.restore();
}

function merchant(no: number, look: number, start: number) {
  const check = smooth(start / .32);
  const shock = smooth((start - .25) / .22);
  const reach = smooth((start - .52) / .39);
  const rise = smooth((start - .72) / .28);
  const x = 5 * no - 11 * check + 18 * shock - 38 * reach;
  const high = 64 + 2 * no - 9 * check + 16 * shock - 13 * reach + 16 * rise;
  const lean = .06 * no - .19 * check + .36 * shock - .44 * reach;
  const palm = -43 - 7 * no + 3 * look - 43 * reach;
  const up = -109 - 8 * no - 4 * look + 19 * check - 26 * reach;
  bloom(x + 3, -75, 50, 17, '#331e18e1');
  bloom(x + 9, -108, 52, 54, '#211e2295');
  pen.save();
  // The cloth, stacks of gold and the front edge of the counter stay in front until he vaults them.
  pen.clip(new Path2D('M-140 -200H140V-90L101 -89L84 -69L34 -71L20 -79L-27 -67L-56 -70L-108 -69H-140Z'));
  pen.translate(x, -high);
  pen.rotate(lean);
  mark('M-21 -4L-30 33H31L20 -4Z', '#602d29');
  coat(true, 0, no);
  faceAt(true, (-.7 + .3 * no - .21 * check) * (1 - look), no * .24 - .04 * look - .26 * check + .41 * shock, look * .8 + shock, 0, no);
  pen.restore();
  sleeve(true, x + 10, -high - 30, x + 34, -79 + rise * 10);
  hand(x + 34, -79 + rise * 10, 1.3, 0);
  sleeve(true, x - 8, -high - 33, palm, up);
  hand(palm, up, -.47 - no * .29 - 1.12 * reach, reach > .45 ? 1 : 4);
  // Cool reflected light under the cloth, a little amber on the sleeve by the brass.
  pen.globalCompositeOperation = 'source-atop';
  mark('M-125 -178H126V-49H-125Z', '#1b354232');
  bloom(34, -77, 37, 30, '#ffb85666');
  pen.globalCompositeOperation = 'source-over';
}

/** Short broken lines picked up from the wood, the two bins and brass corners of the painted counter. */
function counter() {
  bloom(-9, 4, 123, 13, '#2531379b');
  bloom(-5, -89, 110, 80, '#1d282e9c');
  mark('M-100 -68L89 -57L120 -65L100 18L-40 13L-96 4Z', '#482f222e');
  mark('M-99 4L-97 -67L79 -54L121 -62M-33 -62L-33 9M29 -57L29 11', '#38291d97', 5);
  mark('M-96 -66L86 -56L111 -63M-93 -55L-97 -5M-29 -57L-30 4M-91 2L-15 9', '#e2bc79bb', 2.4);
  mark('M-91 -61L-69 -60M-59 -60L22 -54M-86 -6L-43 -2M-25 -4L16 -3M38 -3L79 -3', '#7f532b99', 1.8);
  mark('M-92 -57L-84 -56V-48L-92 -49ZM-30 -53L-21 -52V-45L-30 -46ZM30 -52H38V-45H30Z', '#dca5559c');
  mark('M-99 -139L-97 -72M-33 -53L-34 -36M27 -42L28 -22M121 -110L121 -26', '#efce8f7a', 2.3);
  mark('M-96 -69L-46 -65M11 -62L60 -59M82 -57L113 -62M-25 -51L-23 -50', '#fff3c9b5', 2);
  for (const x of [57, 72, 88]) {
    mark(`M${x} -65l9 -8 8 1 5 5 -7 6 -10 1Z`, '#9d5c2886');
    mark(`M${x + 2} -66l8 -6 6 1`, '#ffe5a0c5', 2.1);
  }
}

function atStall(index: number) {
  if (index === stall.glint) {
    pen.translate(70, -109);
    bloom(0, 0, 33, 26, '#c5ffe7c4');
    mark('M-15 0L-3 -2L0 -16L2 -2L14 0L2 2L0 16L-2 2Z', sun);
  } else if (index === stall.counter) counter();
  else if (index < stall.refusal) customer(index / 10, 0, 0);
  else merchant((index - stall.refusal) / 5 - 1, 0, 0);
}

/** A blue-steel sword and the nearest thing on which the trader can give chase. */
function mount(shop: boolean, t: number, flick: number) {
  pen.save();
  pen.translate(-26 * (1 - t), 2 + 11 * (1 - t));
  pen.scale(.68 + .32 * t, 1);
  pen.globalAlpha = smooth(t * 5);
  if (shop) {
    // A rosewood abacus. The beads jump against the crossbar as it clears the roof.
    bloom(0, 6, 104, 17, '#ffbb468a');
    mark('M-77 9L-62 -9H84L70 9Z', '#4e261f');
    mark('M-70 6L-61 -6H76L66 6Z', ink);
    for (let i = 0; i < 12; i++) {
      pen.save();
      pen.translate(i * 11 - 64, 0);
      pen.rotate(.29);
      mark('M0 -7V8', '#ebc987', 1.3);
      for (const y of [-4.5, .6 + .95 * Math.cos(i + flick * 2), 4.6]) {
        mark(`M-3 ${y}h6`, i % 3 ? gold : '#b65629', 3.7);
        mark(`M-3 ${y - 1}h3`, sun, 1.1);
      }
      pen.restore();
    }
    mark('M-69 -2H76M-73 9H70L84 -8', '#8d4225', 3.5);
    mark('M-65 -8H84L72 8M-75 9L-66 9M57 9H69', '#ffe194', 2.5);
    mark('M-69 8Q-82 20 -102 12', silk, 3.7);
    mark('M-69 7Q-77 18 -98 11', '#f2a253', 1.9);
  } else {
    bloom(20, 0, 116, 21, '#70eafb9c');
    mark('M-54 -4L100 -3L132 1L98 7L-54 8Z', '#1c4454');
    mark('M-54 -2L108 -2L132 1L106 4H-54Z', '#589bb2');
    mark('M-54 1L131 1L102 6L-54 6Z', '#b7f4ed');
    mark('M-54 2L119 1M-49 -3L90 -3', '#f1fffd', 1.7);
    mark('M-97 -2L-49 -2V5L-99 5Z', ink);
    mark('M-105 -3L-94 -3L-91 5L-100 8ZM-62 -12L-46 -6L-48 8L-62 15L-56 5Z', gold);
    mark('M-98 -2L-96 4M-60 -11L-46 -6L-50 5L-59 12M-85 -1L-63 -1', sun, 1.9);
    mark(`M-102 1Q-115 ${flick * 6} -132 ${9 * flick + 6}`, silk, 3);
    bloom(84 + 22 * flick, 0, 29, 8, '#e5fffcfc');
  }
  pen.restore();
}

function riding(shop: boolean, jump: number, wave: number, glance = 0) {
  const rush = smooth(jump);
  const flick = Math.sin(wave);
  const wobble = Math.sin(jump * TURN) * (1 - rush);
  const wind = .18 + .82 * rush;
  const high = mix(54, shop ? 61 : 58, rush) + 8 * Math.sin(jump * Math.PI) + 2 * flick + 6 * glance;
  const hip = mix(7, -9, rush);
  const lean = mix(.24, shop ? .43 : .55, rush) + wobble * .46 + .06 * flick - .36 * glance;
  mount(shop, smooth(jump * 2.25), flick);
  pen.save();
  pen.translate(0, -20 * Math.sin(Math.PI * smooth(jump * 1.65)));
  skirt(shop, hip, high, wind, flick, .24 + 1.1 * Math.sin(Math.PI * jump));
  const fingers = shop ? 79 + 5 * flick : 51;
  const up = -high - (shop ? 41 + 9 * flick : -3);
  sleeve(shop, 4, -high - 25, fingers, up, false);
  hand(fingers, up, 1.46, shop ? 1 : 0);
  pen.save();
  pen.translate(hip, -high);
  pen.rotate(lean);
  coat(shop, wind, flick);
  if (shop) pen.scale(-1, 1);
  faceAt(shop, shop ? -.9 : 1 - 1.93 * glance, (shop ? 1 : -1) * (.7 * lean - .08 * flick), .34 + .52 * glance, wind, flick);
  pen.restore();
  if (shop) {
    const reach = mix(-30, -58 - 10 * Math.cos(wave), rush);
    const wrist = mix(-58, -high - 14 - 10 * flick, rush);
    sleeve(true, -8, -high - 28, reach, wrist);
    hand(reach, wrist, -1.6, 0);
  } else {
    wares(40 - 12 * glance, up + 10, 1, -.09 + .06 * flick);
    sleeve(false, -7, -high - 26, 33 - 12 * glance, up);
    hand(33 - 12 * glance, up, .9, 0);
  }
  pen.restore();
}

/** Only alpha is used here. Trace the gold finials separately from the slope of the tiles. */
function roof(c: OffscreenCanvasRenderingContext2D, scale: number) {
  const [x, y, , high] = chase.roof;
  c.save();
  c.scale(scale, scale);
  c.translate(-x, (chase.grid[1] - high) * cell[1] - y);
  c.fillStyle = ink;
  c.fill(new Path2D(`M290 459L334 400Q363 401 384 342L391 340L390 326Q422 338 636 345
    L652 320L653 300L644 291L657 288L669 265L678 284L690 294L681 308L687 316L724 345L748 351
    L763 323L768 315L768 331L900 328Q924 318 934 303L942 302L944 282L933 270L942 263L944 246
    L953 266L959 269L951 277L956 302L990 311L1017 308L1020 293Q1027 303 1202 304L1206 295L1199 278
    L1208 268L1217 250L1225 268L1231 281L1224 292L1233 311L1246 324L1368 331L1376 311L1382 330
    L1405 386L1442 449V482H290Z`));
  c.restore();
}

function action(index: number) {
  if (index < chase.snatch) customer(1, (index - chase.turn) / 7, 0);
  else if (index < chase.stare) {
    const grab = (index - chase.snatch) / 15;
    if (grab === 1) {
      pen.scale(-1, 1);
      riding(false, 0, 0);
    } else customer(1, 1 - smooth(grab / .2), grab);
  } else if (index < chase.spring) merchant(0, (index - chase.stare) / 7, 0);
  else if (index < chase.scramble) {
    const start = (index - chase.spring) / 15;
    merchant(0, 1 - smooth(start / .24), start);
  } else if (index < chase.escape) {
    if (index === chase.leap) pen.clip(new Path2D('M-128 -190H128V-46H-128Z'));
    riding(index >= chase.leap, index % 8 / 7, 0);
  } else if (index < chase.glance) {
    riding(index >= chase.pursue, 1, index % 8 * TURN / 8);
  } else if (index < chase.glance + 8) {
    riding(false, 1, index % 8 * TURN / 8, (index - chase.glance) / 7);
  }
}

export async function draw() {
  for (const sheet of [stall, chase]) {
    const [columns, rows] = sheet.grid;
    const scale = sheet === stall ? 1 : 1.5;
    const [width, height] = [cell[0] * scale, cell[1] * scale];
    const page = new OffscreenCanvas(columns * width, rows * height);
    const c = page.getContext('2d')!;
    c.imageSmoothingQuality = 'high';
    c.filter = `blur(${scale * .59}px) saturate(82%)`;
    for (let i = 0; i < columns * rows; i++) {
      pen.clearRect(0, 0, paper.width, paper.height);
      pen.save();
      pen.translate(sole[0] * 2, sole[1] * 2);
      if (sheet === stall) atStall(i);
      else action(i);
      pen.restore();
      c.drawImage(paper, i % columns * width, Math.floor(i / columns) * height, width, height);
    }
    if (sheet === chase) roof(c, scale);
    await give(new Uint8Array(await (await page.convertToBlob()).arrayBuffer()), sheet === stall ? 'bargain-stall' : 'bargain');
  }
}
