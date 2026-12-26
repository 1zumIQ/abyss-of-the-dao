import Foundation

/// All that can be chosen about a film. `common.json` holds what both share, `breach.json` and `dive.json` the rest.
/// Lengths are map units (亿里), times seconds after the press, colours linear red, green and blue.
struct Settings: Codable {
  /// When the simulation begins, a little before the film does.
  var starts: Float

  var tank: Walls
  struct Walls: Codable {
    /// To the east, up and towards the viewer.
    var cells: [Int]
    var cell: Float
    var depth: Float
    /// How far its middle lies towards the viewer from the plane in which the Kun swims.
    var near: Float
    /// So many cells from the walls waves are calmed, and by so much a second.
    var rim: Float
    var calming: Float
  }

  var water: Water
  struct Water: Codable {
    /// Steps from one picture to the next.
    var steps: Int
    var gravity: Float
    /// How much of its own speed a particle keeps. With all of it water is wild, with none it is syrup.
    var flip: Float
    /// Turns that the search for the pressure takes, and how often it goes over each grid.
    var turns: Int
    var sweeps: Int
  }

  /// Later the water falls faster, or its last column would stand for longer than anyone looks.
  var falls: Falls
  struct Falls: Codable {
    var from: Float
    var to: Float
    var gravity: Float
  }

  var body: Body
  struct Body: Codable {
    /// How fast it drags the water along, and from how many cells off.
    var cling: Float
    var reach: Float
    /// Which of its fins move the water, and how much of their speed that takes over.
    var fins: [Kun.Fin]
    var finShare: Float
    /// Water that flies by itself is taken away until then: the first drops would be there before the wave.
    var clears: Float
  }

  /// Balls that swell under the surface and are gone. So slim a fish would throw up less than its size deserves.
  var pushes: [Push]
  struct Push: Codable {
    var from: Float
    var lasts: Float
    /// To the east and up from where the Kun crosses the water, and how far it rises on the way.
    var at: [Float]
    var lift: Float
    /// From this radius to that, faster at first by this power.
    var radius: [Float]
    var ease: Float
  }

  var foam: Foam
  struct Foam: Codable {
    /// How fast water takes up air by flying in drops, by whirling, by a blow and along the body.
    var drops: Float
    var whirls: Float
    var blows: Float
    var body: Float
    /// Seconds until most of it is lost again.
    var lasts: Float
    /// The whirls, in turns a second, at which it begins and at which it is at its most, and the speed of a full blow.
    var whirl: [Float]
    var blow: Float
    /// Seconds after which a particle notes anew where it is. The longer, the farther the lace is stretched.
    var renewal: Float
  }

  var spray: SprayKept
  struct SprayKept: Codable {
    /// The most drops at a time.
    var most: Int
    /// How many a lone particle sheds in a second, and the share of that for the rim of a wave.
    var sheds: Float
    var rimSheds: Float
    /// The wind to the east, up and towards the viewer, and the strength of its gusts.
    var wind: [Float]
    /// The share of all drops that is recorded, for the map to draw some of them.
    var recorded: Float
  }

  var surface: SurfaceKept
  struct SurfaceKept: Codable {
    /// How many times finer than the tank it is.
    var finer: Int
    /// How far a particle reaches and how large its ball is, in cells of the tank.
    var reach: Float
    var ball: Float
    /// Between these moments the sea is torn. How full the cells around water have to be for it to have a surface, and
    /// for a lump to be more than a few drops: before and after.
    var tears: [Float]
    var whole: [Float]
    var lump: [Float]
  }

  /// Where the burst opens the sea its water hides the map. Elsewhere low water only adds to the map's own calm sea.
  var burst: Burst
  struct Burst: Codable {
    /// Its middle, to the east and towards the viewer from the middle of the tank.
    var at: [Float]
    var begins: Float
    /// Its first speed, how far it comes, and how soft its edge is.
    var speed: Float
    var widest: Float
    var edge: Float
    /// From when to when the sea closes again.
    var heals: [Float]
  }

  /// Waves die away in a ring around the burst, and not at the walls of the tank.
  var ring: Ring
  struct Ring: Codable {
    /// Between these distances at first, between those later, and from when to when it changes.
    var first: [Float]
    var later: [Float]
    var changes: [Float]
    /// How much sooner they die away on the far side, later.
    var beyond: Float
  }

  /// From when to when low water beside the Kun begins to hide the map, if ever. Before a leaping Kun it has to, or one
  /// would see the calm sea through the torn one.
  var hides: [Float]?

  var picture: Picture
  struct Picture: Codable {
    /// Pixels a map unit.
    var scale: Float
    /// How many times each side of a pixel is sampled.
    var samples: Int
    var shutter: Float
  }

  var look: Look

  /// What the two files say, with changes in the order in which they are given.
  static func read(film: String, changes: [String]) throws -> Settings {
    let files = try ["common", film].map { try Data(contentsOf: Workshop.settings.appending(path: $0 + ".json")) }
    let layers = try (files + changes.map { Data($0.utf8) }).map { try JSONSerialization.jsonObject(with: $0) }
    let all = layers.dropFirst().reduce(layers[0], overlaid)
    let settings = try JSONDecoder().decode(Settings.self, from: JSONSerialization.data(withJSONObject: all))
    try check(all, against: JSONSerialization.jsonObject(with: JSONEncoder().encode(settings)), name: "")
    return settings
  }
  /// A name that is spelled wrongly would otherwise change nothing, and no one would know why.
  private static func check(_ given: Any, against known: Any, name: String) throws {
    guard let given = given as? [String: Any], let known = known as? [String: Any] else { return }
    for (key, value) in given where !(value is NSNull) {
      guard let own = known[key] else { throw Failure("There is no setting \(name)\(key)") }
      try check(value, against: own, name: "\(name)\(key).")
    }
  }
  private static func overlaid(_ base: Any, with over: Any) -> Any {
    guard let base = base as? [String: Any], let over = over as? [String: Any] else { return over }
    return base.merging(over, uniquingKeysWith: overlaid)
  }
}

/// How the water looks. The shaders have the same fields in the same order.
struct Look: Codable {
  /// Towards the light: to the east, up and towards the viewer.
  var light: SIMD3<Float>
  /// Water that no light comes through, less deep water, and thin water against the light.
  var deep: SIMD3<Float>
  var middle: SIMD3<Float>
  var glow: SIMD3<Float>
  /// Foam in the dark and in the light.
  var shade: SIMD3<Float>
  var foam: SIMD3<Float>
  /// The sky that the water mirrors.
  var sky: SIMD3<Float>
  /// The calm sea of the map, as it is painted where there is no mist.
  var calm: SIMD3<Float>
  /// How fast deep water swallows the light.
  var murk: Float
  /// Map units of water after which most of its glow is lost.
  var glowDepth: Float
  var mist: Float
  /// How plain the drops of a lump are, and how many cells they are strewn over.
  var drops: Float
  var swarm: Float
  /// How strongly the light is mirrored.
  var shine: Float
  /// How bright foam is in the dark, how much brighter towards the light, and how much brighter once the sea is torn.
  var dim: Float
  var lit: Float
  var tornLight: Float
  /// How much foam crests lose once the sea is torn.
  var crestFades: Float
  /// How fast torn and whole water take the light from what lies behind them.
  var veilShadow: Float
  var waterShadow: Float
  /// Torn water: how dense it is, how much of it is even, how far apart its layers are in map units, how plain its
  /// bundles and lines are, and how much darker its darks.
  var veilDensity: Float
  var veilEven: Float
  var veilApart: Float
  var veilBundles: Float
  var veilLines: Float
  var veilContrast: Float
}

func smoothstep(_ from: Float, _ to: Float, _ x: Float) -> Float {
  let t = min(1, max(0, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
func mix(_ a: Float, _ b: Float, _ share: Float) -> Float { a + (b - a) * share }
