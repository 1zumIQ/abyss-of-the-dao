import simd

/// Everything there is in a film, and when.
struct Sea {
  var waves: [Wave] = []
  var swells: [Swell] = []
  var wakes: [Wake] = []
  var crowns: [Crown] = []
  var rings: [Circle] = []
  var darks: [Depth] = []
  var mists: [Mist] = []
  /// The drops that its waves throw.
  private(set) var splashes: [Splash] = []

  /// Thin rings that run outwards: where and when they begin, how strong and how fast they are.
  struct Circle {
    var middle: SIMD2<Float>
    var at: Float
    var strong: Float
    var fast: Float
  }
  /// Dark water under all the rest: where, when it comes, is widest and is gone, how far it reaches at first and at
  /// last, and how strong it is.
  struct Depth {
    var middle: SIMD2<Float>
    var life: SIMD3<Float>
    var reach: SIMD2<Float>
    var strong: Float
  }
  /// A wash of mist: where it is seen, how wide it is, when it comes, is thickest and is gone, how strong and how light
  /// it is, where it drifts, and what it lies before.
  struct Mist {
    var middle: Seen
    var wide: Seen
    var life: SIMD3<Float>
    var strong: Float
    var light: Float
    var drifts: Seen
    var before: Float
  }

  /// Lets all waves throw their drops. Nothing may be added to them afterwards.
  mutating func throwDrops() { splashes = waves.flatMap(\.splashes) }
}

extension Sea {
  /// All waves, swells and wakes at a time, of those that are there at the other one.
  func fans(at time: Float, thatAre there: Float? = nil) -> [Fan] {
    let there = there ?? time
    return waves.filter { $0.life.x < there && there < $0.life.w }.flatMap { $0.fans(at: time) }
      + swells.filter { $0.life.x < there && there < $0.life.w }.map { $0.fan(at: time) }
      + wakes.filter { $0.life.x < there && there < $0.life.z }.flatMap { $0.fans(at: time) }
  }

  func rings(at time: Float) -> [Ring] {
    rings.enumerated().compactMap { index, ring in
      guard time > ring.at else { return nil }
      return Ring(
        middle: ring.middle, age: time - ring.at, strong: ring.strong, fast: ring.fast, seed: Float(index * 31 + 5))
    }
  }

  func darks(at time: Float) -> [Dark] {
    let open = darks.enumerated().compactMap { index, dark -> Dark? in
      guard time > dark.life.x, time < dark.life.z else { return nil }
      let share = smoothstep(dark.life.x, dark.life.z, time)
      let comes = smoothstep(dark.life.x, dark.life.y, time), goes = smoothstep(dark.life.y, dark.life.z, time)
      return Dark(
        middle: dark.middle, reach: mix(dark.reach.x, dark.reach.y, share), strong: dark.strong * comes * (1 - goes),
        deep: 0,
        seed: Float(index * 57 + 11))
    }
    return open + crowns.enumerated().compactMap { $1.pit(at: time, seed: Float($0 * 41 + 3)) }
  }

  func puffs(at time: Float) -> [(puff: Puff, before: Float)] {
    mists.enumerated().compactMap { index, mist in
      guard time > mist.life.x, time < mist.life.z else { return nil }
      let age = time - mist.life.x
      let comes = smoothstep(mist.life.x, mist.life.y, time), goes = smoothstep(mist.life.y, mist.life.z, time)
      let puff = Puff(
        middle: mist.middle + mist.drifts * age, wide: mist.wide * (0.55 + 0.45 * comes + 0.35 * goes),
        strong: mist.strong * comes * (1 - goes), light: mist.light, age: age, seed: Float(index * 23 + 7))
      return (puff, mist.before)
    }
  }
}
