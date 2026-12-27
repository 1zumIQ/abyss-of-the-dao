import Foundation
import simd

/// A crown of water that opens round a spot of the sea. Below it is a wall round a ring, which leans outwards and
/// breaks along its rim, and hooks grow out of that. Its foot runs outwards while it rises.
struct Crown {
  var middle: SIMD2<Float>
  /// How far from the middle its foot stands when it is open, and at which share of that it is born.
  var radius: Float
  var begins: Float
  var life: SIMD4<Float>
  /// Where its middle is when it is born, if that is elsewhere.
  var cradled: SIMD2<Float>?
  /// How large everything about it is, beside the great crown of the dive.
  var scale: Float = 1
  /// How far it is thrown outwards when it falls.
  var thrown: Float = 100

  /// The sea within it, all but black, which reaches to its foot.
  func pit(at time: Float, seed: Float) -> Dark? {
    guard time > life.x, time < life.w + 0.9 else { return nil }
    let rise = min(1, (time - life.x) / (life.y - life.x) * 1.08), ran = Wave.surge(rise)
    let foot = radius * mix(begins, 1, ran), goes = smoothstep(life.z + 0.2, life.w + 0.9, time)
    let place = cradled.map { $0 + (middle - $0) * ran } ?? middle
    return Dark(
      middle: place + [0, 46 * scale], reach: foot + 34 * scale + 260 * goes,
      strong: smoothstep(life.x, mix(life.x, life.y, 0.35), time) * (1 - goes), deep: 1, seed: seed)
  }

  private func spot(_ bearing: Float, _ out: Float, _ up: Float) -> Spot {
    [middle.x + cos(degrees(bearing)) * (radius + out), middle.y + sin(degrees(bearing)) * (radius + out), up]
  }

  /// `from` and `to` are bearings, `high` is how high it stands at both, `out` how far the rim leans outwards, and
  /// `twist` how far beside its foot the rim is, so that the water sweeps up it aslant.
  func wall(
    _ from: Float, _ to: Float, high: (Float, Float), out: Float, twist: Float, late: Float = 0, order: Float,
    seed: Float,
    _ change: (inout Wave) -> Void = { _ in }
  ) -> Wave {
    func edge(_ bearing: Float, _ high: Float) -> [Spot] {
      (0..<4).map {
        spot(bearing - twist * [1, 0.72, 0.34, 0][$0], out * [0, 0.12, 0.42, 1][$0], high * [0, 0.38, 0.74, 1][$0])
      }
    }
    let near = sin(degrees((from + to) / 2)) < 0
    var wave = Wave(
      outer: edge(from, high.0), inner: edge(to, high.1), life: life + late * [1, 0.6, 0.6, 1], rolls: 0, near: near,
      order: order, seed: seed)
    (wave.origin, wave.begins, wave.wall, wave.gathers, wave.thrown, wave.bulge) = (
      middle, begins, true, 70 * scale, thrown * 0.9, 0
    )
    wave.cradled = cradled
    (wave.over, wave.radius, wave.claws, wave.claw) = (
      near ? 135 : 52, (near ? 44 : 40) * scale, 26, (near ? 84 : 92) * scale
    )
    (wave.drops, wave.fades, wave.sinks, wave.light) = (40, 0.10, near ? 0.04 : 0.20, near ? 0.05 : 0.0)
    (wave.beak, wave.ragged, wave.ridge, wave.foam) = (0, 2.6, near ? 0.3 : 0.2, near ? 0.76 : 0.82)
    change(&wave)
    return wave
  }

  /// `bearing` is where it stands, `wide` half of what it takes of the ring in degrees, and `leans` how far its crest
  /// is beside that. Its strands begin on the wall, here and there, so that it is one with it.
  func hook(
    _ bearing: Float, wide: Float = 17, leans: Float, out: Float, high: Float, rolls: Float, late: Float = 0,
    seed: Float,
    _ change: (inout Wave) -> Void = { _ in }
  ) -> Wave {
    let way = SIMD2(cos(degrees(rolls)), sin(degrees(rolls))),
      onwards = SIMD2(-sin(degrees(bearing)), cos(degrees(bearing)))
    // Its outer strands are on the side from which it comes.
    let side: Float = simd_dot(way, onwards) > 0 ? -1 : 1
    func edge(_ side: Float, _ up: [Float], _ across: [Float]) -> [Spot] {
      (0..<4).map { index in
        spot(
          bearing + side * wide * across[index] + leans * [0, 0.10, 0.42, 1][index],
          2 * scale + out * [0.02, 0.15, 0.46, 1][index],
          high * up[index])
      }
    }
    var wave = Wave(
      outer: edge(side, [0.16, 0.46, 0.80, 1], [1, 0.86, 0.60, 0.36]),
      inner: edge(-side, [0.14, 0.42, 0.70, 0.86], [1, 0.84, 0.58, 0.36]),
      life: life + 0.04 + late * [1, 0.6, 0.6, 1], rolls: rolls, near: sin(degrees(bearing)) < -0.12,
      order: -300 * sin(degrees(bearing)) - 200,
      seed: seed)
    (wave.origin, wave.begins, wave.round, wave.gathers, wave.thrown, wave.bulge) = (
      middle, begins, true, 70 * scale, thrown * 1.1, 0
    )
    wave.cradled = cradled
    (wave.radius, wave.claws, wave.claw, wave.drops, wave.fades, wave.sinks, wave.hollow, wave.light) = (
      62 * scale, 13, 112 * scale, 20, 0.42, 0.06, 0.5, 0.05
    )
    change(&wave)
    if wave.near { wave.order += 420 }
    return wave
  }

  /// A tongue of it, told by its outermost and its innermost strand as they are seen when the crown is open.
  func tongue(
    _ outer: [Seen], _ inner: [Seen], north: Float, rolls: Float, late: Float = 0, near: Bool = false, order: Float,
    seed: Float,
    _ change: (inout Wave) -> Void = { _ in }
  ) -> Wave {
    var wave = Wave(
      outer, inner, north: north, rolls: rolls, life: life + 0.04 + late * [1, 0.6, 0.6, 1], near: near, order: order,
      seed: seed)
    (wave.origin, wave.begins, wave.round, wave.gathers, wave.thrown, wave.bulge) = (
      middle, begins, true, 70 * scale, thrown * 1.1, 0
    )
    wave.cradled = cradled
    (wave.radius, wave.claws, wave.claw, wave.drops, wave.fades, wave.sinks, wave.hollow, wave.light) = (
      62 * scale, 14, 92 * scale, 24, 0.22, 0.08, 0.5, 0.05
    )
    change(&wave)
    return wave
  }
}

extension Crown {
  /// All of a crown with low hooks all round: what the Kun breaks through, on its way out and in.
  func low(high: Float, seed: Float, order: Float = 0) -> [Wave] {
    var dice = Dice(seed)
    var waves = [
      wall(206, 84, high: (high * 0.62, high * 0.66), out: 52, twist: 24, order: -700 + order, seed: seed),
      wall(-30, 97, high: (high * 0.56, high * 0.66), out: 52, twist: -24, order: -690 + order, seed: seed + 1),
      wall(188, 276, high: (high * 0.60, high * 0.52), out: 52, twist: -28, order: 20 + order, seed: seed + 2),
      wall(-4, -92, high: (high * 0.58, high * 0.50), out: 52, twist: 28, order: 22 + order, seed: seed + 3),
    ]
    // The Kun must not be seen through it, so close to the body it is solid from the sea on.
    for index in waves.indices {
      (waves[index].claws, waves[index].drops, waves[index].fades) = (18, 12, waves[index].near ? 0 : 0.1)
    }
    // Those on the left roll to the left, those on the right to the right, and those before it towards the viewer as
    // well.
    let bearings: [(Float, Float)] = [
      (100, 180), (70, 0), (130, 180), (42, 0), (158, 182), (14, -2), (186, 186), (-14, -8), (214, 196), (-42, -22),
      (244, 212), (-74, -44),
    ]
    for (index, (bearing, rolls)) in bearings.enumerated() {
      let front = max(0, -sin(degrees(bearing))), side: Float = cos(degrees(rolls)) < 0 ? 1 : -1
      waves.append(
        hook(
          bearing + dice.between(-5, 5), wide: dice.between(17, 22), leans: side * dice.between(5, 11),
          out: dice.between(60, 110),
          high: high * dice.between(0.86, 1.18) * (1 - 0.22 * front), rolls: rolls, late: dice.between(0, 0.08),
          seed: seed + 10 + Float(index)
        ) {
          ($0.hue, $0.claws, $0.drops) = (dice.between(-0.4, 0.4), 9, 9)
          $0.radius *= dice.between(0.9, 1.35)
          $0.order += order
        })
    }
    return waves
  }
}
