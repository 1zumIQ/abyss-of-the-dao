import Foundation
import ImageIO
import UniformTypeIdentifiers
import simd

extension Painter {
  /// Writes a picture for the eye: the calm sea, what lies behind the Kun, the Kun in grey, and what lies before it.
  func preview(_ url: URL) throws {
    let (front, back) = (front.elements(of: SIMD4<Float>.self), back.elements(of: SIMD4<Float>.self))
    let body = body.elements(of: Float.self)
    func over(_ layer: SIMD4<Float>, _ below: SIMD3<Float>) -> SIMD3<Float> {
      SIMD3(layer.x, layer.y, layer.z) + below * (1 - layer.w)
    }
    var bytes = [UInt8](repeating: 255, count: size.x * size.y * 4)
    for pixel in 0..<size.x * size.y {
      var colour = over(back[pixel], SIMD3(0.035, 0.094, 0.164))
      if body[pixel] > -1e8 { colour = SIMD3(0.22, 0.27, 0.33) }
      colour = over(front[pixel], colour)
      for channel in 0..<3 { bytes[pixel * 4 + channel] = UInt8(max(0, min(255, colour[channel] * 255 + 0.5))) }
    }
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    guard
      let data = CGDataProvider(data: Data(bytes) as CFData), let space = CGColorSpace(name: CGColorSpace.sRGB),
      let image = CGImage(
        width: size.x, height: size.y, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: size.x * 4, space: space,
        bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: data, decode: nil,
        shouldInterpolate: false, intent: .defaultIntent),
      let file = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)
    else { throw Failure("There is no way to write \(url.path)") }
    CGImageDestinationAddImage(file, image, nil)
    guard CGImageDestinationFinalize(file) else { throw Failure("\(url.path) could not be written") }
  }
}
