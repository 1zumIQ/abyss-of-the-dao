import { MARKET_POSES as pose } from '@daoyuan/world-map/ui/tooling';

/** Traced on each drawing after sizing it to the width given here. The sole is measured from the top of the
 * drawing, its centre from the left of its own cell. A row ends clear of the next creature's ears. */
const rows = [[8, 332], [344, 671], [678, 1024]];
export const walks = [
  { name: 'walk', row: 0, width: 1536, cuts: rows, soles: [
    [[191, 314], [193, 314], [192, 314], [192, 314]],
    [[184, 651], [183, 646], [182, 654], [186, 653]],
    [[185, 1000], [184, 996], [188, 998], [185, 996]],
  ] },
  { name: 'turn', row: pose.back, width: 1536, cuts: rows, soles: [
    [[201, 317], [197, 316], [199, 314], [199, 311]],
    [[204, 659], [205, 659], [204, 660], [205, 657]],
    [[189, 1000], [189, 991], [189, 990], [188, 991]],
  ] },
  { name: 'mouse', row: pose.mouse, width: 1328, cuts: [[0, 332], [332, 664]], soles: [
    [[160, 317], [155, 306], [156, 319], [159, 317]],
    [[176, 647], [165, 646], [165, 647], [157, 646]],
  ] },
  { name: 'listen', row: pose.bend, width: 957, cuts: [[0, 319]], soles: [
    [[161, 302], [144, 304], [145, 301]],
  ] },
  { name: 'listen', row: pose.listen, width: 1014, cuts: [[338, 676]], soles: [
    [[159, 638], [164, 638], [162, 638]],
  ] },
];
