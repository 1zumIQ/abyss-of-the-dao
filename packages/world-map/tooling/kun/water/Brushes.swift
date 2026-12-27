/// The strokes with which every wave is painted, in the order in which they are laid, and how many of each go round on
/// it. A stroke takes the lightness of the water below it and is so much lighter or darker (`tones`). Foam has its own.
let BRUSHES: [(brush: Brush, many: Int)] = [
  // Broad ribbons that give the body its forms, first the dark ones.
  (
    Brush(
      lengths: [420, 1050], widths: [46, 125], tones: [-0.20, -0.05], strengths: [0.5, 0.95], spans: [0, 0.94],
      split: 0.3, lost: 0.5, line: 0.45, wavy: 0.5, kind: 1), 90
  ),
  (
    Brush(
      lengths: [420, 1150], widths: [34, 105], tones: [0.04, 0.26], strengths: [0.55, 1.0], spans: [0, 1], split: 0.3,
      lost: 0.5, line: 0.9, wavy: 0.55, kind: 2), 110
  ),
  // Narrower ones among them.
  (
    Brush(
      lengths: [220, 680], widths: [14, 46], tones: [-0.18, 0.24], strengths: [0.55, 1.0], spans: [0, 1], split: 0.3,
      lost: 0.45, line: 0.8, wavy: 0.6, kind: 3), 170
  ),
  // The long light ribbons on the back of a wave.
  (
    Brush(
      lengths: [420, 1000], widths: [16, 54], tones: [0.10, 0.30], strengths: [0.6, 1.0], spans: [0.06, 1],
      sides: [0, 0.2], split: 0.4, lost: 0.4, line: 0.9, wavy: 0.55, kind: 8), 34
  ),
  // A few thin lines, light and dark.
  (
    Brush(
      lengths: [200, 620], widths: [1.6, 4.0], tones: [0.12, 0.28], strengths: [0.35, 0.85], spans: [0.08, 1],
      split: 0.3, lost: 0, stray: -0.06, kind: 4), 60
  ),
  (
    Brush(
      lengths: [200, 520], widths: [1.4, 3.2], tones: [-0.17, -0.09], strengths: [0.3, 0.7], spans: [0.0, 0.95],
      split: 0.3, lost: 0, kind: 5), 60
  ),
  // Foam, which runs down from the crest in ribbons of its own.
  (
    Brush(
      lengths: [170, 520], widths: [16, 52], tones: [0.54, 0.74], strengths: [0.55, 0.95], spans: [0.42, 1],
      sides: [0, 0.65], split: 0.5, lost: 0.35, line: 0.55, wavy: 0.7, kind: 6, foam: 1), 90
  ),
  (
    Brush(
      lengths: [80, 240], widths: [10, 34], tones: [0.63, 0.84], strengths: [0.7, 1.0], spans: [0.62, 1], split: 0.4,
      lost: 0.3, line: 0.6, wavy: 0.8, kind: 7, foam: 1), 120
  ),
]
