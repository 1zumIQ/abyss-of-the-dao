import Foundation
import simd

/// How the map is seen: `TILT` of a step towards the viewer goes down the picture, `RISE` of a step up goes up it.
let TILT: Float = 0.51
let RISE: Float = (1 - TILT * TILT).squareRoot()

/// The body of the Kun as the map draws it (`render/shaders/kun.ts`), set upright over one line of the water. From the
/// map's own point of view it is the same Kun to the pixel.
struct Kun {
  struct Part {
    /// In map units from where it crosses the water: to the east, up and towards the viewer.
    var at: SIMD3<Float>
    var radius: Float
  }
  /// The body in one pose: balls that fill the trunk, and points all over the fins.
  struct Shape {
    var trunk: [Part] = []
    var fins: [SIMD3<Float>] = []
  }
  enum Fin: String, Codable { case pectoral, flukes }

  private static let BALLS = 56
  /// The joint on which the pectoral fins turn, along the spine.
  fileprivate static let SHOULDER: Float = 5.0 / 16

  private let leap: Leap
  private let poses: [Float]
  private let width: Int
  /// Spots on the painting of each fin where it is there, across and down.
  private let fins: [Fin: [SIMD2<Float>]]

  init(_ leap: Leap) throws {
    self.leap = leap
    width = 8 + leap.joints * 4
    let made = Workshop.made
    poses = try Data(contentsOf: made.appending(path: "poses.f32")).withUnsafeBytes {
      Array($0.bindMemory(to: Float.self))
    }
    let spots = try JSONDecoder().decode(
      [String: [SIMD2<Float>]].self, from: Data(contentsOf: made.appending(path: "fins.json")))
    fins = Dictionary(uniqueKeysWithValues: spots.compactMap { name, list in Fin(rawValue: name).map { ($0, list) } })
  }

  /// One moment of the leap.
  private struct Pose {
    var time: Float
    var crossing: SIMD2<Float>
    var at: SIMD2<Float>
    var length: Float
    var roll: Float
    var sweep: Float
    var stroke: Float
    var flukes: Float
    /// Of each joint: where it is in body lengths, its pitch and its bearing.
    var spine: [SIMD4<Float>]

    /// A place on the body. `along` runs from 0 at the nose to 1 at the root of the tail, and `off` is in body lengths:
    /// farther along, up from the spine and to its near side.
    func place(_ along: Float, _ off: SIMD3<Float>) -> SIMD3<Float> {
      let at = min(1, max(0, along)) * Float(spine.count - 1)
      let first = min(Int(at), spine.count - 2)
      let joint = spine[first] + (spine[first + 1] - spine[first]) * (at - Float(first))
      let forward = SIMD3<Float>(cos(joint.z), -sin(joint.z), 0)
      let axis = forward * cos(joint.w) + SIMD3(0, 0, sin(joint.w))
      let vertical = SIMD3<Float>(-forward.y, forward.x, 0)
      let near = cross(axis, vertical)
      let up = vertical * cos(roll) + near * sin(roll)
      let side = near * cos(roll) - vertical * sin(roll)
      let q = (axis * off.x + up * off.y + side * off.z) * length
      let from = self.at - crossing + length * SIMD2(joint.x, joint.y)
      return SIMD3(from.x + q.x, from.y / RISE + q.y * RISE + q.z * TILT, q.z * RISE - q.y * TILT)
    }

    /// A spot of a pectoral fin, on the far side (-1) or the near one (1).
    func fin(_ spot: SIMD2<Float>, side: Float) -> SIMD3<Float> {
      let (u, v) = (spot.x, spot.y)
      let draped = sin(5.2 * u - 2.6 * time)
      let span = u * (side == 1 ? 0.51 : 0.448)
      let swept = 0.064 + 0.80 * sweep + 0.105 * side + 0.10 * sin(3.4 * u - 1.9 * time)
      let tilt = 0.88 - 0.48 * roll - 0.31 * stroke + 0.14 * draped
      let fold = (v - 0.236 - 0.434 * u) * 0.255
      let wide = span * sin(swept) + fold * cos(swept)
      let off = SIMD3(
        span * cos(swept) - fold * sin(swept), -0.021 - side * wide * sin(tilt) + 0.037 * draped * u,
        side * (0.114 + wide * cos(tilt)))
      return place(Kun.SHOULDER, off)
    }

    /// A spot of the flukes.
    func fluke(_ spot: SIMD2<Float>) -> SIMD3<Float> {
      let reach = 1 - spot.y
      let along = 0.866 + 0.437 * reach
      let across = (spot.x - 0.473) * 0.635 * (0.48 + 0.52 * smoothstep(0.08, 0.48, reach))
      let bend = roll + 1.01 + 0.43 * flukes + 0.15 * sin(3.4 * reach - 2.3 * time)
      let high = reach * reach * (0.087 * sin(2.8 * time - reach * 2.4) - 0.085 * abs(across))
      return place(min(1, along), SIMD3(max(0, along - 1), high + sin(bend) * across, across * cos(bend)))
    }
  }

  private func pose(at time: Float, crossing: SIMD2<Float>) -> Pose {
    let at = min(max(0, time * leap.rate), Float(poses.count / width - 2))
    let row = Int(at) * width
    let v = (0..<width).map { mix(poses[row + $0], poses[row + width + $0], at - Float(Int(at))) }
    return Pose(
      time: time, crossing: crossing, at: SIMD2(v[1], v[2]), length: v[3], roll: v[4], sweep: v[5], stroke: v[6],
      flukes: v[7], spine: (0..<leap.joints).map { SIMD4(v[8 + $0 * 4], v[9 + $0 * 4], v[10 + $0 * 4], v[11 + $0 * 4]) }
    )
  }

  /// Half the thickness of the trunk along the spine, in body lengths.
  private static func radius(_ along: Float) -> Float {
    let brow = min(1, max(0, 1 - along / 0.311))
    return 0.155 * (1 - brow * brow).squareRoot() * (1 - 0.789 * smoothstep(0.35, 0.891, along))
      * (1 - smoothstep(0.843, 0.984, along))
  }

  func shape(at time: Float, crossing: SIMD2<Float>, fins kinds: [Fin]) -> Shape {
    let pose = pose(at: time, crossing: crossing)
    var shape = Shape()
    for ball in 0..<Self.BALLS {
      let along = 0.5 * (1 - cos(Float.pi * (Float(ball) + 0.5) / Float(Self.BALLS)))
      let radius = Self.radius(along) * 0.96 * pose.length
      guard radius > 6 else { continue }
      let belly = -0.023 * (1 - smoothstep(0, 0.28, along))
      shape.trunk.append(Part(at: pose.place(along, SIMD3(0, belly, 0)), radius: radius))
    }
    for kind in kinds {
      let spots = fins[kind]!
      switch kind {
      case .pectoral: for side: Float in [-1, 1] { shape.fins += spots.map { pose.fin($0, side: side) } }
      case .flukes: shape.fins += spots.map { pose.fluke($0) }
      }
    }
    return shape
  }
}
