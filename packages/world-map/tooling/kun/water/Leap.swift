import Foundation
import simd

/// What the map knows of the leap, as `leap.ts` has written it down from the package's own code.
struct Leap: Decodable {
  private var framesASecond: Float
  /// The farthest that water can be told to go until the next frame, and how far from the edge of what is before the
  /// Kun a spot can be told to be, in map units.
  var waterReach: Float
  var waterEdge: Float
  /// The plain sea on which the films are drawn, of 255.
  var waterGround: [Float]
  private var films: [String: Facts]
  private struct Facts: Decodable {
    var crossing: SIMD2<Float>
    var area: [Float]
    var begins: Float
    var frames: Int
  }

  /// Where everything lies that is made on the way. Git ignores it.
  private static let made = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
    .appending(path: "../../../../../.daoyuan/world-map/kun").standardized
  static let told = try! JSONDecoder().decode(Leap.self, from: Data(contentsOf: made.appending(path: "leap.json")))

  func film(_ name: String) throws -> Film {
    guard let facts = films[name] else { throw Failure("There is no film \(name)") }
    let (west, south, east, north) = (facts.area[0], facts.area[1], facts.area[2], facts.area[3])
    return Film(
      ground: [
        (west + east) / 2 - facts.crossing.x, (south + north) / 2 - facts.crossing.y, east - west, north - south,
      ],
      begins: facts.begins, frames: facts.frames, pace: framesASecond, made: Self.made.appending(path: name))
  }
}

struct Film {
  /// The middle of the ground on which it lies, from where the Kun crosses the water, and its width and height.
  var ground: SIMD4<Float>
  /// Seconds after the press, and how many pictures it has, and in a second.
  var begins: Float
  var frames: Int
  var pace: Float
  fileprivate var made: URL

  func folder(_ name: String) throws -> URL {
    let folder = made.appending(path: name)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return folder
  }

  /// How near the land of the map is, as `coast.py` has worked it out: so many rows of so many numbers.
  func land() throws -> (size: SIMD2<Int>, near: [Float]) {
    let finely: Float = 0.857142857
    let size = SIMD2(Int((ground.z * finely).rounded()), Int((ground.w * finely).rounded()))
    let data = try Data(contentsOf: made.appending(path: "coast.f32"))
    guard data.count == size.x * size.y * 4 else {
      throw Failure("coast.f32 does not fit the film: run coast.py again")
    }
    return (size, data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) })
  }
}
