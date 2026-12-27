import Foundation
import simd

/// A swell that runs outwards over the sea: the strands of each piece go along the ring.
struct Swell {
  var middle: SIMD2<Float>
  /// From which bearing to which.
  var from: Float
  var to: Float
  /// How far from the middle it begins and ends, how wide its back is, and how high it is at first.
  var reach: SIMD2<Float>
  var wide: Float
  var high: Float
  /// When it comes, is strongest, begins to thin out and is gone.
  var life: SIMD4<Float>
  var light: Float = 0
  var near = false
  var order: Float
  var seed: Float

  func fan(at time: Float) -> Fan {
    let share = min(1, max(0, (time - life.x) / (life.w - life.x))),
      out = mix(reach.x, reach.y, 1 - pow(1 - share, 1.8))
    let comes = smoothstep(life.x, life.y, time), goes = smoothstep(life.z, life.w, time)
    func edge(_ off: Float, _ up: Float) -> Fan.Strand {
      Fan.strand(
        (0..<4).map { index in
          let q = Float(index) / 3, angle = degrees(mix(from, to, q)),
            swings = 1 + 0.018 * sin(q * 5 + seed * 2.3 + time * 0.5)
          // Like a stroke of the brush it is broad in the middle and runs out in points.
          let far = (out + off * [0.05, 0.9, 0.9, 0.05][index]) * swings
          return [middle.x + cos(angle) * far, middle.y + sin(angle) * far, up * [0, 0.87, 0.87, 0][index]]
        })
    }
    let up = high * comes * (1 - share)
    return Fan(
      outer: edge(0, up), inner: edge(sin(degrees((from + to) / 2)) < 0 ? wide : -wide, 0), rolls: [0, 0, 10, 0],
      shape: [0, 1, 0, 10],
      water: [190 * (time - life.x) + 400, seed, 1, light], foam: [2, 0, 1, 0],
      ring: [0, 0, 0, 1], tint: [0, 0.27, 1 - smoothstep(0.35, 0.85, goes), 1 - smoothstep(0.15, 1, goes)],
      looks: [0.2, 1, 0.12 + 2.2 * (1 - comes) + 2.2 * goes, near ? 1000 + order : order > 0 ? order - 1500 : order])
  }
}

/// A ring of swells that runs outwards: crescents of unlike length and place, with gaps between them.
func swells(
  round middle: SIMD2<Float>, from near: Float, to far: Float, pieces: Int, life: SIMD4<Float>, light: Float,
  order: Float, seed: Float,
  near before: Bool = false
) -> [Swell] {
  var dice = Dice(seed)
  return (0..<pieces).map { piece in
    let bearing = (Float(piece) + dice.between(-0.3, 0.3)) * 360 / Float(pieces), half = dice.between(22, 50),
      late = dice.between(-0.05, 0.25)
    let off = dice.between(-0.035, 0.035), way: Float = dice.next() < 0.5 ? 1 : -1
    return Swell(
      middle: middle, from: bearing - half * way, to: bearing + half * way, reach: SIMD2(near, far) * (1 + off),
      wide: dice.between(20, 34) + half * dice.between(0.5, 1.1), high: dice.between(20, 70),
      life: life + SIMD4(repeating: late),
      light: light + dice.between(-0.03, 0.03), near: before, order: order + Float(piece), seed: seed + Float(piece) * 7
    )
  }
}

/// What is left on the sea where waves broke: dabs of foam and thin lines that go round and outwards and thin out one
/// after the other.
struct Wake {
  var middle: SIMD2<Float>
  /// From how near to how far it lies when it comes, and when it is gone.
  var reach: SIMD4<Float>
  var life: SIMD3<Float>
  var many: Float
  var order: Float
  var seed: Float

  func fans(at time: Float) -> [Fan] {
    let share = smoothstep(life.x, life.z, time), comes = smoothstep(life.x, life.y, time),
      goes = smoothstep(life.y, life.z, time)
    return (0..<4).map { quarter in
      let turn: Float = quarter % 2 == 0 ? 1 : -1, from = Float(quarter + (turn < 0 ? 1 : 0)) * 90 + seed * 13
      func edge(_ near: Float, _ far: Float) -> Fan.Strand {
        Fan.strand(
          (0..<4).map { index in
            let q = Float(index) / 3, angle = degrees(from + turn * (q * 116 - 13)),
              out = mix(near, far, 1 - pow(1 - share, 1.6))
            return [middle.x + cos(angle) * out, middle.y + sin(angle) * out, 0]
          })
      }
      return Fan(
        outer: edge(reach.y, reach.w), inner: edge(reach.x, reach.z), rolls: [0, 0, 10, 0], shape: [0, 1, 0, 0],
        water: [70 * (time - life.x) + 900 + 300 * Float(quarter), seed + Float(quarter), 1, 0.02],
        foam: [0.1, 0.6, 1, 0],
        ring: [0, 0, 0, 1], tint: [0, 0.3, 0, many * comes * (1 - goes)], looks: [0.1, 0, 0.10, order])
    }
  }
}
