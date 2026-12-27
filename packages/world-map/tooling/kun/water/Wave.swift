import Foundation
import simd

/// A spot in the picture, in map units from where the Kun crosses the water: to the east, and up the picture.
typealias Seen = SIMD2<Float>
/// A spot in the world, from there too: to the east, to the north and up.
typealias Spot = SIMD3<Float>

/// A strand that is seen to go through these spots. Its foot is on the sea, and it leans to where the crest stands, so
/// far north.
func strand(_ points: [Seen], to north: Float) -> [Spot] {
  let foot = points[0].y / TILT
  return points.enumerated().map { index, at in
    let north = mix(foot, north, smoothstep(0, 1, Float(index) / 3))
    return [at.x, north, max(0, (at.y - TILT * north) / RISE)]
  }
}

/// A wave as it is designed: how it stands at its greatest moment, and what it does before and after that.
/// A bearing of 0 is east, 180 west and -90 towards the viewer.
struct Wave {
  /// Four spots of its outermost strand, which lies in the light, from the sea to where the crest begins to roll. And
  /// of its innermost one.
  var outer: [Spot]
  var inner: [Spot]
  /// When it leaves the sea, stands at its highest, begins to fall and is gone, in seconds after the press.
  var life: SIMD4<Float>
  /// The bearing in which it rolls, how far in degrees, and how wide.
  var rolls: Float
  var over: Float = 155
  var radius: Float = 46
  /// How much tighter it rolls towards its end, and how much farther its outer strands go than the inner ones.
  var tightens: Float = 0.68
  var beak: Float = 0.5
  var bulge: Float = 30
  /// How far apart its strands still are at the crest, as a share of what they were. A tongue of water runs out in a
  /// point.
  var gathered: Float = 1
  /// How far up its outermost strands are lost in the water beside it, and its innermost ones, as a share of them.
  var merges: SIMD2<Float> = [0, 0]
  /// From which part of its strands it is foam (above 1 it has none), how many claws it has and how large they are.
  var foam: Float = 0.74
  var claws: Float = 9
  var claw: Float = 58
  var light: Float = 0
  var hue: Float = 0.25
  /// How much its back lies in the light and its face in the dark, and how wide the hollow under its crest is.
  var ridge: Float = 1
  var hollow: Float = 1
  /// How dark it is where it comes out of the sea.
  var sinks: Float = 0
  /// How high the water swells on its way.
  var swells: Float = 0
  /// How raggedly it comes out of the sea, as a share of its strands.
  var fades: Float = 0.16
  /// How far its crest hangs back when it is born, and is thrown forward when it breaks.
  var gathers: Float = 40
  var thrown: Float = 160
  /// How many drops it throws.
  var drops: Int = 14
  /// Where it comes from: its foot begins at this share of the way from there, and runs outwards while it rises.
  var origin: SIMD2<Float> = [0, 0]
  var begins: Float = 1
  /// And where that place itself is at first. The great crown is born round the Kun and opens towards the far side.
  var cradled: SIMD2<Float>?
  /// Whether its strands stand round that place, and are not side by side in a row. In a wall each of them also rolls
  /// its own way outwards, and `rolls` is beside that.
  var round = false
  var wall = false
  /// How uneven its crest is.
  var ragged: Float = 1
  /// Whether it is before the Kun, and its place among the others: what has a higher one covers what has a lower one.
  var near = false
  var order: Float
  var seed: Float

  var way: SIMD2<Float> { SIMD2(cos(degrees(rolls)), sin(degrees(rolls))) }

  /// How far up a part of a strand is, and how far down again. It gathers way, rises and comes to rest, so that no
  /// crest goes farther between two pictures of a film than the map can follow. The crest comes last and goes first.
  private func risen(_ time: Float, _ q: Float) -> Float {
    let rise = (time - life.x) / (life.y - life.x), x = min(1, max(0, rise * 1.08 - 0.08 * q))
    return Wave.surge(x)
  }
  static func surge(_ x: Float) -> Float { 1 - pow(1 - pow(x, 1.35), 2.1) }
  private func fallen(_ time: Float, _ q: Float) -> Float {
    let fall = max(0, (time - life.z) / (life.w - life.z)), x = min(1, max(0, fall * 1.14 - 0.14 * (1 - q)))
    return x * x * (1.6 - 0.6 * x)
  }

  /// Where the middle of its ring is by now.
  private func centre(at time: Float) -> SIMD2<Float> {
    guard let cradled else { return origin }
    return cradled + (origin - cradled) * risen(time, 0)
  }
  /// Where a wave is born that does not stand in a crown: between its foot and where its crest will stand.
  private var cradle: Spot {
    let foot = (outer[0] + inner[0]) / 2, crest = (outer[3] + inner[3]) / 2
    return [mix(foot.x, crest.x, 0.6), mix(foot.y, crest.y, 0.6), 0]
  }

  /// Where the spots of a strand are at a moment.
  func posed(_ points: [Spot], at time: Float) -> [Spot] {
    let stood = min(3, max(0, time - life.y)), ran = risen(time, 0), crowned = round || wall
    let sways = sin(1.9 * time + seed * 1.7), swings = sin(1.3 * time + seed * 2.9)
    // In a crown the foot runs outwards. Any other wave is born whole and small, and grows in all directions.
    let out = points[0] - Spot(origin, 0),
      runs = mix(begins, 1, ran) + (1 - begins) * (0.03 * stood + 0.16 * fallen(time, 0))
    let foot = crowned ? Spot(centre(at: time), 0) + out * runs : points[0]
    let grown = over < 1 ? 1 : mix(0.10, 1, risen(time, 0.5))
    return points.enumerated().map { index, whole in
      let q = Float(index) / 3, up = risen(time, q), down = fallen(time, q)
      let narrow = crowned && !wall ? mix(1, mix(0.22, 1, ran), q) : 1
      let middle = (outer[index] + inner[index]) / 2, at = middle + (whole - middle) * narrow
      let stands: Float = up * (1 - down) * (1 + 0.022 * sways * q)
      let far: Float = thrown * down + 26 * stood + 9 * swings
      let ahead: Float = q * q * far - (1 - up) * gathers * q
      let goes = wall ? simd_normalize(SIMD2(at.x, at.y) - origin) : way
      let along = mix(0.24, 1, up)
      let place = crowned ? foot + (at - points[0]) * along : cradle + (at - cradle) * grown
      return [place.x + goes.x * ahead, place.y + goes.y * ahead, at.z * stands]
    }
  }

  /// The wave at a moment, and behind it the dark hollow under its crest.
  func fans(at time: Float) -> [Fan] {
    let age = time - life.x, rise = age / (life.y - life.x), fall = max(0, (time - life.z) / (life.w - life.z))
    let up = risen(time, 0.8), down = fallen(time, 1), stood = min(3, max(0, time - life.y))
    let flow = 250 * age + 620 * (1 - exp(-2.2 * age)) / 2.2
    let middle = centre(at: time), crested = over >= 1,
      ring = SIMD4<Float>(middle.x, middle.y, wall ? 2 : round ? 1 : 0, over < 90 && !wall ? 1 : 0)
    // Bearings are as they are when it is open.
    let near = Spot(middle - origin, 0) + (outer[0] + inner[0]) / 2
    func strand(_ points: [Spot]) -> Fan.Strand { Fan.strand(points, round: round || wall ? middle : nil, near: near) }
    let rolled = over * mix(0.62, 1, up) * (1 + 0.05 * stood + 0.22 * down)
    let wide = radius * mix(0.24, 1, up) * (1 - 0.45 * down)
    // It comes crest first and draws its strands out behind it, and when it goes they thin out in the same way.
    let comes: Float = crested ? 0.7 * (1 - smoothstep(0, 0.5, rise)) : 2.2 * (1 - smoothstep(0, 1, rise))
    let thins = mix(fades, crested ? 1.1 : 2.4, smoothstep(0.62, 1, fall)) + comes
    // First its body goes, then stroke after stroke of it.
    let body = crested ? 1 - smoothstep(0.42, 0.74, fall) : 1, many = crested ? 1 - smoothstep(0.55, 1, fall) : 1
    let foams = foam > 1 ? foam : foam + 0.10 * (1 - smoothstep(0, 0.7, rise)) - 0.34 * down
    let grown = mix(0.25, 1, smoothstep(0, 0.75, rise)) * (1 - 0.6 * down) * (1 - smoothstep(0.52, 0.86, fall))
    let heads = foam > 1 ? 0 : 0.6 * smoothstep(0.05, 0.85, rise) * (1 - 0.6 * down)
    // It comes softly, for as long as it is but a scrap, and water that only flows along goes in the same way.
    let there = crested ? smoothstep(0.03, 0.17, rise) : smoothstep(0, 0.5, rise) * (1 - smoothstep(0.6, 1, fall))
    let own = Fan(
      outer: strand(posed(outer, at: time)), inner: strand(posed(inner, at: time)),
      rolls: [degrees(rolls), degrees(rolled), wide, tightens], shape: [bulge * up, ragged, beak, swells],
      water: [flow, seed, there, light], foam: [foams, heads, claw * grown, claws], ring: ring,
      narrows: [gathered, merges.x, merges.y, 0],
      tint: [sinks, min(0.30, max(0.07, 88 / max(1, distance(outer[2], inner[2])))), body, many],
      looks: [hue, ridge, thins, self.near ? 1000 + order : order])
    guard over > 90, hollow > 0, !wall else { return [own] }
    let back = zip(outer, inner).map { ($0 + $1) / 2 }
    let under = inner.enumerated().map { index, at in
      at + Spot(way, 0) * hollow * radius * [0.1, 0.7, 1.7, 1.7][index] - Spot(0, 0, radius)
        * [0.2, 0.7, 0.8, -0.7][index]
    }
    let behind = Fan(
      outer: strand(posed(back, at: time)), inner: strand(posed(under, at: time)),
      rolls: [degrees(rolls), degrees(26), wide, 0], shape: [0, 1, 0.3, 0],
      water: [flow, seed + 500, 1, light - 0.105], foam: [2, 0, claw, 0], ring: ring, tint: [sinks, 0.2, body, many],
      looks: [hue, 0, thins * 1.6, own.looks.w - 0.5])
    return [behind, own]
  }
}

extension Wave {
  /// A wave as it is seen in the picture.
  init(
    _ outer: [Seen], _ inner: [Seen], north: Float, rolls: Float, life: SIMD4<Float> = SIMD4(), near: Bool = false,
    order: Float, seed: Float,
    _ change: (inout Wave) -> Void = { _ in }
  ) {
    self.init(
      outer: strand(outer, to: north), inner: strand(inner, to: north), life: life, rolls: rolls, near: near,
      order: order, seed: seed)
    change(&self)
  }
  /// A spot between two strands, round the ring or straight across.
  func spot(between one: Spot, _ other: Spot, _ share: Float) -> Spot {
    guard round || wall else { return simd_mix(one, other, Spot(repeating: share)) }
    let (a, b) = (SIMD2(one.x, one.y) - origin, SIMD2(other.x, other.y) - origin)
    let first = atan2(a.y, a.x), turn = atan2(b.y, b.x) - first
    let near = atan2(outer[0].y - origin.y + inner[0].y - origin.y, outer[0].x - origin.x + inner[0].x - origin.x)
    // The way round that goes by its middle.
    var angle = first + turn * share
    let middle = first + turn / 2, off = abs(remainder(middle - near, 2 * .pi))
    if off > .pi / 2 { angle = first + (turn - (turn > 0 ? 2 : -2) * .pi) * share }
    let far = mix(length(a), length(b), share)
    return [origin.x + cos(angle) * far, origin.y + sin(angle) * far, mix(one.z, other.z, share)]
  }
  /// Water that only flows along: it has no crest.
  mutating func lieFlat() { (over, radius, foam, claws, drops, bulge) = (0, 10, 2, 0, 0, 0) }
}

extension Fan {
  /// `round` is the middle of the ring on which the strands stand. Bearings are told as they are nearest to that of
  /// `near`, for none may go the long way round.
  static func strand(_ points: [Spot], round middle: SIMD2<Float>? = nil, near: Spot = Spot()) -> Strand {
    let all = points.map { point -> SIMD4<Float> in
      guard let middle else { return SIMD4(point, 0) }
      let first = atan2(near.y - middle.y, near.x - middle.x), own = atan2(point.y - middle.y, point.x - middle.x)
      return SIMD4(point, own + 2 * .pi * ((first - own) / (2 * .pi)).rounded())
    }
    return (all[0], all[1], all[2], all[3])
  }
}
