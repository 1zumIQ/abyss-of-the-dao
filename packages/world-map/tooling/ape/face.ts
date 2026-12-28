import { mix } from '@daoyuan/world-map/ui/tooling';
import { across, brush, dab, dark, fill, glow, ivory, line, lock, round } from './coat';

function eye(x: number, y: number, wide: number, shut: number, down: number) {
  brush.save();
  brush.translate(x, y);
  brush.scale(wide, 1);
  glow('#7e3c35c7', 0, -2, 12, 12);
  line('#fff0bf', 1.7, 'M-8 1Q-4 10 6 4');
  if (shut < .96) {
    brush.save();
    brush.scale(1, 1 - shut);
    dab(dark, 0, 0, 6.2, 7.9, .14);
    dab(round(-3, -3, 11, '#101627', '#321f22', '#97501f', '#ffd66b'), 0, .2, 5.7, 7.2);
    dab('#121321', -1.1, -1.9 + down * 4.3, 4.45, 5.3);
    dab('#fffde9', -2.65, -4.25 + down * 3, 2.25, 1.87);
    dab('#f4cb7b', 2.7, 2.8, .92, 1.22);
    brush.restore();
  }
  line('#331f23', 1.65, `M-6 0Q-2 ${mix(-15, 4, shut)} 6 -1L8 -3`);
  brush.restore();
}

/** The shadow under the brow stays cool even when the chin is lit. */
export function face(x: number, y: number, tilt: number, shut: number, down: number, surprise: number) {
  brush.save();
  brush.translate(x, y);
  brush.rotate(tilt);
  dab('#a96533', -25, -8, 11, 12);
  line(ivory, 2.4, 'M-35 -8Q-35 -18 -25 -19');
  const head = 'M-34 1Q-39 -19 -17 -30L-21 -35Q-11 -33 -9 -35Q-5 -42 4 -43L-1 -38Q15 -40 22 -45L18 -36L29 -37L24 -31Q39 -23 36 1L42 8 37 9 42 18 36 16 38 22 30 21Q17 36 -11 29Q-34 23 -34 1Z';
  line('#2a2830', 2.8, head);
  fill(round(-16, -24, 63, '#fff4bc', '#ffbe55', '#af4d24', '#56332c', '#243142'), head);
  fill(across(-8, -40, 25, -13, '#fff5bc', '#eb9232', '#943807'), 'M-33 -7Q-33 -27 -14 -30L-17 -34Q-10 -30 -5 -35L0 -41L-1 -34Q10 -35 20 -42Q18 -36 12 -31L24 -33L18 -28L26 -28Q16 -17 5 -14Z');
  lock(-33, -14, 27, -20, 9, -7, '#fffad9ce', '#e88c39ae', '#fff4b9');
  lock(-15, -26, 29, -19, 12, 4, '#fac369c7', '#fff7d492', '#db722986');
  lock(4, -24, 33, 12, 15, -11, '#762e19ac', '#fbb445ba', '#d47728');
  lock(23, -14, 16, 15, 13, -5, '#d0672d80', '#612f28', '#ffc86190');
  lock(24, 9, 16, 15, 15, 3, '#673530', '#b67545', '#415164');
  // Cream whiskers frame the warm, bare heart of the face.
  fill(across(-30, -1, 30, 20, '#ffeaba', '#f7c17b', '#ae6339', '#674a3f'), 'M-32 -4Q-31 -25 -18 -17C-7 -24 7 -19 10 -10Q15 -2 24 -2L21 2L31 4 26 8 34 14 26 13 29 19Q10 30 -10 26Q-31 21 -32 -4');
  lock(9, -3, 18, 17, 8, 6, '#fbcb89c5', '#a6522caa', '#fff1bb83');
  lock(5, 6, 20, 14, 13, 9, '#f8c582a3', '#fff5c4cc', '#dd8b508e');
  lock(-8, 17, 24, 10, 9, 5, '#fff3d3aa', '#7e4534a5', '#e89754bb');
  dab(round(31, -6, 15, '#e9a458', '#a34a27', '#4e2e26', '#31303a'), 31, 0, 12.5, 14.3, .45);
  line('#f0b364', 2.4, 'M24 -10C38 -22 50 -5 38 8');
  dab(round(31, 4, 10, '#fc9b64', '#ab4e39', '#43252b'), 31, 0, 8.1, 9.3, .38);
  line('#ffa15d', 2.1, 'M26 4Q32 -6 36 -3Q40 1 32 6');
  lock(20, -11, 4, 15, 7, 3, '#ffd16baa', '#9b4828');
  fill(round(-22, -7, 38, '#ffdf9b', '#edaa69', '#c37248', '#783f35'), 'M-34 5Q-36 -17 -27 -17Q-22 -18 -20 -12Q-6 -24 5 -10C12 0 2 15 -9 21Q-27 22 -34 5');
  glow('#ff7448d8', -2, 6, 12, 7);
  line('#6a3029', 2.3, 'M-18 -10Q-8 -20 1 -12M-30 -14L-25 -12');
  line(ivory, 2.35, 'M-33 -10Q-31 -21 -23 -17L-20 -15Q-7 -26 5 -15');
  eye(-28.3, -4.8, .56, shut, down);
  eye(-8, -3.8, 1, shut, down);
  dab(across(-26, 5, -23, 24, '#ffe2a8', '#ffbc7c', '#c66248', '#67352c'), -23, 13, 15.5, 10.9, .25);
  line('#ffefc1', 2.9, 'M-37 10Q-36 5 -29 6M-36 16Q-34 20 -28 21');
  fill('#603131', 'M-30 6Q-26 2 -20 7L-24 10Q-28 9 -30 6');
  dab('#311d24', -27.2, 7, 1.43, 1.1);
  dab('#311d24', -23, 7.5, 1.63, 1.3);
  line('#fff5cc', 1.6, 'M-30 5Q-25 3 -22 5');
  if (surprise > .05) {
    dab('#56262a', -22.7, 15.2, 3.3, 4.2 * surprise);
    dab('#f77b5f', -22.6, 17, 2.2, 1.6 * surprise);
  }
  line('#733428', 1.6, `M-30 13Q-22 ${15 + 4 * down} -16 ${13 - 2 * down}`);
  line('#fff0b6', 1.5, 'M-32 -20Q-30 -25 -20 -28M-12 -33L-4 -36');
  brush.restore();
}
