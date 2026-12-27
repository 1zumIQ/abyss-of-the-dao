import Foundation
import simd

/// Numbers that look like chance and are the same every time.
struct Dice {
  private var state: UInt64
  init(_ seed: Float) { state = UInt64(bitPattern: Int64(seed * 1000)) &* 0x9E37_79B9_7F4A_7C15 | 1 }
  mutating func next() -> Float {
    state ^= state << 13
    state ^= state >> 7
    state ^= state << 17
    return Float(state >> 40) / Float(1 << 24)
  }
  mutating func between(_ low: Float, _ high: Float) -> Float { mix(low, high, next()) }
}

/// A drop: where and when it leaves the water, how it flies, and how large it is.
struct Splash {
  var from: Spot
  var at: Float
  var flies: Spot
  var radius: Float
  var near: Bool
  static let falls: Float = 760

  func place(_ time: Float) -> Spot {
    let age = time - at
    return from + flies * age - Spot(0, 0, Self.falls / 2 * age * age)
  }
  /// It is there until it is back in the sea. It swells up and shrinks a little on its way.
  func drop(at time: Float) -> Drop? {
    let age = time - self.at, here = place(time),
      lasts = (flies.z + (flies.z * flies.z + 2 * Self.falls * max(from.z, 1)).squareRoot()) / Self.falls
    guard age > 0, age < lasts, here.z > -4 else { return nil }
    let size = radius * smoothstep(0, 0.12, age) * (1 - 0.6 * smoothstep(0.55, 1, age / lasts))
    return Drop(now: SIMD4(here, size), way: SIMD4(flies - Spot(0, 0, Self.falls * age), radius * 7.7))
  }
}

extension Wave {
  /// The drops that come off its crest while it rolls over.
  var splashes: [Splash] {
    guard over > 90, drops > 0 else { return [] }
    var dice = Dice(seed + 3)
    return (0..<(drops * 2 / 5)).map { _ in
      let share = dice.next(), at = mix(mix(life.x, life.y, 0.55), mix(life.z, life.w, 0.35), share)
      let place = wall ? dice.next() : 0, edge = zip(outer, inner).map { spot(between: $0, $1, place) }
      let crest = posed(edge, at: at)[3], before = posed(edge, at: at - 0.05)[3]
      let way = wall ? simd_normalize(SIMD2(crest.x, crest.y) - origin) : self.way
      let from =
        crest + Spot(way, 0) * radius * dice.between(0.9, 2.0) + Spot(0, dice.between(-30, 30), dice.between(-10, 46))
      let own = (crest - before) / 0.05
      let flies =
        own * 0.55 + Spot(way, 0) * dice.between(30, 260)
        + Spot(dice.between(-60, 60), dice.between(-80, 80), dice.between(60, 400))
      let large = dice.next()
      return Splash(from: from, at: at, flies: flies, radius: mix(2.4, 10.5, large * large * large), near: near)
    }
  }
}
