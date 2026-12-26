import Foundation

/// What the map knows of the leap, as `poses.ts` has written it down from the package's own code.
struct Leap: Decodable {
  /// Poses a second, and joints of the spine.
  var rate: Float
  var joints: Int
  var framesASecond: Float
  var films: [String: Film]
  struct Film: Decodable {
    /// Where the Kun crosses the water, to the east and north.
    var crossing: SIMD2<Float>
    /// The ground on which the film lies: west, south, east and north.
    var area: [Float]
    /// Seconds after the press, and how many pictures it has.
    var begins: Float
    var frames: Int

    var size: SIMD2<Float> { SIMD2(area[2] - area[0], area[3] - area[1]) }
    /// The middle of the picture, from where the Kun crosses the water.
    var middle: SIMD2<Float> { SIMD2(area[0] + area[2], area[1] + area[3]) / 2 - crossing }
  }
}

/// Where everything lies that is made on the way: `.daoyuan/world-map/kun`, which Git ignores.
struct Workshop {
  static let sources = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
  static let settings = sources.deletingLastPathComponent()
  static let made = settings.appending(path: "../../../../.daoyuan/world-map/kun").standardized

  let film: String
  var folder: URL { Self.made.appending(path: film) }
  func file(_ name: String) -> URL { folder.appending(path: name) }

  /// A file of plain numbers, of which there have to be just as many as are wanted.
  func numbers(_ name: String, count: Int) throws -> [Float] {
    let data = try Data(contentsOf: file(name))
    guard data.count == count * MemoryLayout<Float>.stride else {
      throw Failure("\(name) does not fit the settings of the \(film): run coast.py again")
    }
    return data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
  }
}
