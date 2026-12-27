import simd

// What the shaders are told. Each struct has the same fields in the same order as its namesake in common.metal.

struct Scene {
  var size: SIMD2<Float>
  var middle: SIMD2<Float>
  var scale: Float
  var time: Float
  var pace: Float
  var ground: SIMD4<Float>
}

struct Fan {
  typealias Strand = (SIMD4<Float>, SIMD4<Float>, SIMD4<Float>, SIMD4<Float>)
  var outer: Strand
  var inner: Strand
  var rolls: SIMD4<Float>
  var shape: SIMD4<Float>
  var water: SIMD4<Float>
  var foam: SIMD4<Float>
  var ring: SIMD4<Float> = SIMD4()
  var narrows: SIMD4<Float> = [1, 0, 0, 0]
  var tint: SIMD4<Float> = [0, 0.27, 1, 1]
  var looks: SIMD4<Float>
}

extension Fan {
  /// None at all, for what is laid over the picture without a wave.
  static func nothing(order: Float) -> Fan {
    let none = Strand(SIMD4(), SIMD4(), SIMD4(), SIMD4())
    return Fan(
      outer: none, inner: none, rolls: SIMD4(), shape: SIMD4(), water: SIMD4(), foam: SIMD4(), looks: [0, 0, 0, order])
  }
}

struct Brush {
  var lengths: SIMD2<Float>
  var widths: SIMD2<Float>
  var tones: SIMD2<Float>
  var strengths: SIMD2<Float>
  var spans: SIMD2<Float>
  var sides: SIMD2<Float> = [0, 1]
  var split: Float
  var lost: Float
  var stray: Float = 0.004
  var line: Float = 0
  var wavy: Float = 0.22
  var kind: UInt32
  var foam: UInt32 = 0
}

struct Bead {
  var place: SIMD4<Float>
  var facts: SIMD4<Float>
  var brush: SIMD4<Float>
}

struct Drop {
  var now: SIMD4<Float>
  var way: SIMD4<Float>
}

struct Ring {
  var middle: SIMD2<Float>
  var age: Float
  var strong: Float
  var fast: Float
  var seed: Float
}

struct Dark {
  var middle: SIMD2<Float>
  var reach: Float
  var strong: Float
  var deep: Float
  var seed: Float
}

struct Packing {
  var ground: SIMD4<Float>
  var size: SIMD2<UInt32>
  var scale: Float
  var edge: Float
  var reach: Float
  var finer: Float
  var cells: SIMD2<UInt32>
}

struct Puff {
  var middle: SIMD2<Float>
  var wide: SIMD2<Float>
  var strong: Float
  var light: Float
  var age: Float
  var seed: Float
}

enum Grid {
  static let across = 65
  static let along = 129
  static let points = across * along
  static let claws = 26
  static let beads = 40
  static let heads = 110
  static let pearls = 9
  static let grains = claws * beads + heads
  /// The corners of all triangles of a sheet, and those of a stroke, which bends 40 times.
  static let corners = (across - 1) * (along - 1) * 6
  static let stroke = 2 * (40 + 1)
}

let TILT: Float = 0.51
let RISE: Float = 0.86017440

func degrees(_ value: Float) -> Float { value * .pi / 180 }
func degrees(_ a: Float, _ b: Float) -> SIMD2<Float> { SIMD2(degrees(a), degrees(b)) }
func mix(_ a: Float, _ b: Float, _ t: Float) -> Float { a + (b - a) * t }
func smoothstep(_ low: Float, _ high: Float, _ x: Float) -> Float {
  let t = min(1, max(0, (x - low) / (high - low)))
  return t * t * (3 - 2 * t)
}
