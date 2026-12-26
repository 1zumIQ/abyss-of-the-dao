import Foundation
import Metal

/// Keeps moments of the simulation, with all that a picture needs of them, so that they can be painted again and again.
extension Sea {
  private static let HEAD = 6

  private func moment(_ time: Float) -> URL { workshop.file(String(format: "moments/%05.2f", time)) }

  /// A particle deep in the water shows in no picture.
  func keep(_ time: Float) throws {
    let url = moment(time)
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    FileManager.default.createFile(atPath: url.path, contents: nil)
    let file = try FileHandle(forWritingTo: url)
    defer { try? file.close() }

    let (places, isDeep) = (position.elements(of: Packed.self), deep.elements(of: UInt8.self))
    let shown = (0..<particleCount).filter { index in
      let p = places[index]
      guard p.x >= 0 else { return false }
      let (x, y, z) = (min(cells.x - 1, Int(p.x)), min(cells.y - 1, Int(p.y)), min(cells.z - 1, Int(p.z)))
      return isDeep[x + cells.x * (y + cells.y * z)] == 0
    }
    func write<Element>(_ list: [Element]) throws { try list.withUnsafeBytes { try file.write(contentsOf: Data($0)) } }
    func write<Element>(shownOf buffer: MTLBuffer, as _: Element.Type) throws {
      let all = buffer.elements(of: Element.self)
      try write(shown.map { all[$0] })
    }
    try write([
      self.time.bitPattern, UInt32(rows), UInt32(shown.count), UInt32(balls.count), UInt32(trunkCount),
      UInt32(finCount),
    ])
    try write(balls)
    try write(shownOf: position, as: Packed.self)
    try write(shownOf: velocity, as: Packed.self)
    try write(shownOf: air, as: Float16.self)
    try write(shownOf: originA, as: PackedShort.self)
    try write(shownOf: originB, as: PackedShort.self)
    for buffer in [count, deep, spray, finPoints] {
      try file.write(contentsOf: Data(bytesNoCopy: buffer.contents(), count: buffer.length, deallocator: .none))
    }
    print("kept the moment \(url.lastPathComponent) with \(shown.count / 1000) thousand particles")
  }

  func restore(_ time: Float) throws {
    let file = try FileHandle(forReadingFrom: moment(time))
    defer { try? file.close() }
    func read(_ bytes: Int, into memory: UnsafeMutableRawPointer) throws {
      var done = 0
      while done < bytes {
        guard let part = try file.read(upToCount: min(bytes - done, 1 << 28)), !part.isEmpty else {
          throw Failure("The moment \(time) was kept with other settings")
        }
        part.withUnsafeBytes { memory.advanced(by: done).copyMemory(from: $0.baseAddress!, byteCount: part.count) }
        done += part.count
      }
    }
    var head = [UInt32](repeating: 0, count: Self.HEAD)
    try read(Self.HEAD * 4, into: &head)
    let particles = Int(head[2])
    let balls = try [Ball](unsafeUninitializedCapacity: Int(head[3])) { memory, count in
      count = Int(head[3])
      try read(count * MemoryLayout<Ball>.stride, into: memory.baseAddress!)
    }
    let kept: [(MTLBuffer, Int)] = [
      (position, MemoryLayout<Packed>.stride), (velocity, MemoryLayout<Packed>.stride), (air, 2),
      (originA, MemoryLayout<PackedShort>.stride), (originB, MemoryLayout<PackedShort>.stride),
    ]
    for (buffer, stride) in kept { try read(particles * stride, into: buffer.contents()) }
    for buffer in [count, deep, spray, finPoints] { try read(buffer.length, into: buffer.contents()) }
    resume(
      time: Float(bitPattern: head[0]), rows: Int(head[1]), particles: particles, balls: balls, trunk: Int(head[4]),
      fins: Int(head[5]))
  }
}
