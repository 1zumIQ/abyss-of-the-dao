import simd

/// Where the Kun is in the picture, and how near. The seam between the two layers has to lie on it.
final class Outline {
  private static let NOTHING: Float = -1e9
  private let size: SIMD2<Int>
  private var fins: [Float]
  /// How far each pixel of a fin is from its border, in thirds of a pixel.
  private var inwards: [Int32]

  init(_ size: SIMD2<Int>) {
    self.size = size
    fins = [Float](repeating: 0, count: size.x * size.y)
    inwards = [Int32](repeating: 0, count: size.x * size.y)
  }

  func trace(_ sea: Sea, _ view: View, onto depths: UnsafeMutableBufferPointer<Float>) {
    depths.update(repeating: Self.NOTHING)
    let scale = view.scale * view.cell
    fins.withUnsafeMutableBufferPointer { fins in
      fins.update(repeating: Self.NOTHING)
      for point in sea.finPoints.elements(of: Ball.self)[0..<sea.finCount] {
        lay(point, sea, view, onto: fins, flat: true)
      }
      findInwards(fins)
      // As far as the points reach beyond the painted fin they are taken away again.
      let beyond = Int32(3 * 1.25 * 1.15 * scale)
      for pixel in fins.indices where inwards[pixel] > beyond { depths[pixel] = fins[pixel] }
    }
    for ball in sea.balls.prefix(sea.trunkCount) { lay(ball, sea, view, onto: depths, flat: false) }
  }

  /// Draws a ball. The points of a fin are flat, or water would show between two of them.
  private func lay(_ ball: Ball, _ sea: Sea, _ view: View, onto depths: UnsafeMutableBufferPointer<Float>, flat: Bool) {
    let scale = view.scale * view.cell
    let at = ball.at.simd - SIMD3(0.5 * Float(sea.cells.x), sea.rest, sea.tank.middle)
    let depth = at.y * TILT + at.z * RISE
    let x = (at.x * view.cell - view.middle.x) * view.scale + 0.5 * Float(size.x)
    let y = 0.5 * Float(size.y) - ((at.y * RISE - at.z * TILT) * view.cell - view.middle.y) * view.scale
    let radius = max(ball.radius * scale, 1.5)
    guard y + radius >= 0, y - radius < Float(size.y), x + radius >= 0, x - radius < Float(size.x) else { return }
    for j in max(0, Int(y - radius))...min(size.y - 1, Int(y + radius)) {
      for i in max(0, Int(x - radius))...min(size.x - 1, Int(x + radius)) {
        let (a, b) = (Float(i) + 0.5 - x, Float(j) + 0.5 - y)
        let bulge = radius * radius - a * a - b * b
        guard bulge > 0 else { continue }
        let pixel = j * size.x + i
        depths[pixel] = max(depths[pixel], depth + (flat ? 0.9 * radius : bulge.squareRoot()) / scale)
      }
    }
  }

  /// Goes over the picture twice, each time from the neighbours that are done (a chamfer distance).
  private func findInwards(_ fins: UnsafeMutableBufferPointer<Float>) {
    let (width, height) = (size.x, size.y)
    inwards.withUnsafeMutableBufferPointer { a in
      for pixel in a.indices { a[pixel] = fins[pixel] > Self.NOTHING ? 30000 : 0 }
      for y in 1..<height - 1 {
        for x in 1..<width - 1 {
          let k = y * width + x
          guard a[k] > 0 else { continue }
          a[k] = min(a[k], a[k - 1] + 3, a[k - width] + 3, min(a[k - width - 1], a[k - width + 1]) + 4)
        }
      }
      for y in (1..<height - 1).reversed() {
        for x in (1..<width - 1).reversed() {
          let k = y * width + x
          guard a[k] > 0 else { continue }
          a[k] = min(a[k], a[k + 1] + 3, a[k + width] + 3, min(a[k + width - 1], a[k + width + 1]) + 4)
        }
      }
    }
  }
}
