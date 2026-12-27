import Foundation
import ImageIO
import UniformTypeIdentifiers
import simd

/// Writes a picture on the plain sea for the eye.
func write(_ url: URL, _ print: Print, of size: SIMD2<Int>, on ground: SIMD4<Float>) throws {
  let colours = print.colours.elements(of: SIMD4<Float>.self)
  var bytes = [UInt8](repeating: 255, count: size.x * size.y * 4)
  for pixel in 0..<size.x * size.y {
    let colour = colours[pixel] + ground * (1 - colours[pixel].w)
    for channel in 0..<3 { bytes[pixel * 4 + channel] = UInt8(max(0, min(255, colour[channel] * 255 + 0.5))) }
  }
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
