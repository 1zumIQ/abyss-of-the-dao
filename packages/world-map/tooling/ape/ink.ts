import { WONDERS } from '@daoyuan/world-map/ui/tooling';
import { give } from '../kit/gpu';
import { across, brush, cell, fill, fine, line } from './coat';
import { little } from './cub';
import { giant } from './hand';

const { cub, hand } = WONDERS.ape;

/** A flake bridging the two sloping faces of the tip. The toes disappear behind its broken lip. */
function ledge() {
  fill(across(-22, 8, 19, 14, '#fff7d6', '#d6b280', '#51483c', '#263242', '#394351'), 'M-26 20L-24 4 -16 -3 -6 -2 0 -5 10 -3 17 -5 25 3 19 16 9 26 5 18 -2 14 -15 25Z');
  fill(across(0, 6, 3, 46, '#27303c', '#23303cc1', '#26303900'), 'M-14 9L19 4 18 10 31 40 0 47 -12 23Z');
  fill(across(-17, 6, 5, 40, '#fffdef', '#d5b998', '#b384545b', '#fffde000'), 'M-17 6L0 4 -10 19 -17 48 -19 41 -22 42 -15 14 -22 17Z');
  fill('#75858b', 'M-16 1L-12 -1 -4 2 10 -1 18 -2 22 4 11 5 -3 3 -17 6 -22 4Z');
  line('#fbe1b6', 1.9, 'M-22 4L-17 1 -11 1M-5 3L3 3M10 0L16 -2 20 0M-12 8L-16 15');
  line('#222939', 2.7, 'M-10 4L-3 4M7 7L18 5 14 13');
  line('#a86a3b', 1.9, 'M-8 7L-4 24 -9 33M15 4L20 5 18 11');
}

/** Traced on a 1200 by 1020 view, 24 pixels per unit. Red is the edge in front of the arm.
 * Green picks out the facets of the ore that face the star. */
function peaks() {
  const [x, y, w, h] = hand.tracing;
  brush.scale(hand.size[0] / w, hand.size[1] / h);
  brush.translate(-x - 600, -y - 750);
  fill('#000', 'M0 0H1300V1100H0Z');
  fill('#f00', 'M652 1088L732 873 740 832 754 796 763 735 781 662 775 622 785 590 807 564 817 540 829 529 837 530 854 485 870 465 892 451 904 453 907 470 915 458 930 448 939 451 940 465 971 376 994 345 1004 323 1026 310 1024 333 1046 317 1081 311 1115 276 1137 274 1156 240 1187 215 1210 189H1300V1100Z');
  brush.globalCompositeOperation = 'lighter';
  line('#007900', 24, 'M596 758L574 816 549 867 518 956 485 1035M813 713L790 819 769 858 740 973');
  line('#00ff00', 7, 'M601 749L591 755 575 790 550 813 537 836 515 897 505 949 485 1002M588 774L573 839 575 846M581 858L556 880 547 914 523 931 505 972 499 1025M553 935L539 977 533 1019M781 676L766 744 757 792 745 839 724 913 709 980M838 675L826 729 799 789 785 844 769 856 754 909 736 947M885 760L871 824 824 917 804 940 793 986');
  line('#00c000', 3, 'M612 761L632 788 644 794M622 819L639 857 646 889M701 850L690 857M636 921L656 978M565 843L541 882M528 963L509 1002M544 944L557 894');
}

async function sheet(name: string, { size: [w, h], grid: [columns, rows], pixels: [width, height] }: typeof cub | typeof hand, paint: (i: number) => void) {
  const paper = new OffscreenCanvas(columns * width, rows * height);
  const page = paper.getContext('2d')!;
  page.imageSmoothingQuality = 'high';
  page.filter = name === 'ape' ? 'blur(.47px)' : 'blur(.62px)';
  for (let i = 0; i < columns * rows; i++) {
    brush.clearRect(0, 0, w, h);
    brush.save();
    paint(i);
    brush.restore();
    page.drawImage(cell, 0, 0, w * fine, h * fine, i % columns * width, Math.floor(i / columns) * height, width, height);
  }
  await give(new Uint8Array(await (await paper.convertToBlob()).arrayBuffer()), name);
}

export async function draw() {
  await sheet('ape', cub, (i) => {
    if (i === cub.rock) {
      brush.translate(cub.size[0] / 2, cub.size[1] / 2);
      ledge();
    } else {
      brush.translate(...cub.sole);
      little(i);
    }
  });
  await sheet('ape-hand', hand, (i) => {
    if (i > hand.shut) return peaks();
    brush.translate(...hand.pinch);
    giant(i);
  });
}
