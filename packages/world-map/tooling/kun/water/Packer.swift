import Foundation
import Metal
import simd

/// Writes the pictures of a sea down as the sheets of a film.
final class Packer {
  private let artist: Artist, sea: Sea
  private let packing: Packing
  private let sheet: MTLBuffer
  /// A picture of the film, the next one, and what is seen when half the time between them has gone by.
  private var first: Print, second: Print
  private let between: Print
  /// Which picture is the first.
  private var drawn: Int?
  /// Where the water goes, cell by cell, and the same softened three times and once in between.
  private let moves: [MTLBuffer]
  private let bytes: Int

  init(_ artist: Artist, of sea: Sea) {
    (self.artist, self.sea) = (artist, sea)
    (first, second, between) = (artist.paper(), artist.paper(), artist.paper())
    let size = artist.size, told = Leap.told
    packing = Packing(
      ground: artist.ground, size: SIMD2(UInt32(size.x), UInt32(size.y)), scale: artist.scale, edge: told.waterEdge,
      reach: told.waterReach, finer: Float(artist.finer), cells: SIMD2(UInt32(size.x * 2 / 5), UInt32(size.y / 8)))
    bytes = size.x * size.y * 13 / 8 * 3
    sheet = artist.gpu.buffer(bytes, of: UInt8.self)
    let cells = size.x * 2 / 5 * (size.y / 8)
    moves = (0..<5).map { _ in artist.gpu.buffer(cells, of: SIMD4<Float>.self) }
  }

  /// The sheet of a picture. It also tells how the water gets from there to the next one, which is seen best half-way.
  func sheet(_ picture: Int) -> Data {
    let film = artist.film
    func draw(_ later: Float, _ print: Print) {
      artist.draw(sea, at: film.begins + (Float(picture) + later) / film.pace, on: print)
    }
    if drawn != picture { draw(0, first) }
    draw(1, second)
    draw(0.5, between)
    pack()
    swap(&first, &second)
    drawn = picture + 1
    return Data(bytes: sheet.contents(), count: bytes)
  }

  private func pack() {
    let gpu = artist.gpu, work = gpu.queue.makeCommandBuffer()!, encoder = work.makeComputeCommandEncoder()!
    func run(_ kernel: String, _ size: SIMD2<Int>, _ buffers: [MTLBuffer]) {
      encoder.setBuffers(buffers)
      encoder.give(packing, buffers.count)
      encoder.run(gpu.kernel(kernel), size.x, size.y)
    }
    let cells = SIMD2(Int(packing.cells.x), Int(packing.cells.y))
    run("packColours", artist.size, [first.colours, sheet])
    run("packCover", artist.size / 2, [first.colours, first.told, sheet])
    run("gatherMoves", cells, [between.told, moves[0]])
    // How far each blur reaches, in map units.
    for (index, far) in [Float(8), 24, 95].enumerated() {
      for (way, from, to, wide) in [
        (SIMD2<Int32>(1, 0), moves[0], moves[4], Float(2.5)), (SIMD2<Int32>(0, 1), moves[4], moves[index + 1], 8),
      ] {
        encoder.setBuffers([from, to])
        encoder.give(way, 2)
        encoder.give(max(0.4, far * packing.scale / wide), 3)
        encoder.run(gpu.kernel("spreadMoves"), cells.x, cells.y)
      }
    }
    run("settleMoves", cells, [moves[1], moves[2], moves[3], moves[4]])
    let seen = [first.colours, between.colours, second.colours]
    run("seekMoves", cells, seen + [moves[4], moves[0]])
    run("packMoves", cells, [moves[0], sheet])
    run("packShown", SIMD2(cells.x / 2, cells.y), seen + [moves[0], sheet])
    encoder.endEncoding()
    work.commit()
    work.waitUntilCompleted()
    if let error = work.error { fatalError("The graphics card gave up: \(error)") }
  }
}
