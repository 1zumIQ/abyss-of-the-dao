import Foundation
import Metal
import simd

/// Paints a moment of the sea: what lies before the Kun and what lies behind it, each as colours with how much they
/// cover and as how fast they move.
final class Painter {
  let size: SIMD2<Int>
  let front: MTLBuffer
  let back: MTLBuffer
  /// How near the Kun is in each pixel.
  let body: MTLBuffer

  private let sea: Sea
  private let gpu: Gpu
  private let pixels: Int
  private let outline: Outline
  /// For each pixel how the front moves and then the back.
  private let moves: MTLBuffer
  private let stops: MTLBuffer
  private let dropSums: MTLBuffer
  private let coast: MTLBuffer
  private let ice: MTLBuffer

  private let half: Extent
  private let fine: SIMD3<Int>
  private static let SLICES = 4
  private let sliceLayers: Int
  private let fineSums: MTLBuffer
  private let sums: MTLBuffer
  private let heights: MTLBuffer
  /// Pairs of which one is read while the other is written.
  private var level: (MTLTexture, MTLTexture)
  private var fullness: (MTLTexture, MTLTexture)
  private let lively: (MTLTexture, MTLTexture)
  private let matter: (MTLTexture, MTLTexture)
  private let veil: MTLTexture
  private let motion: MTLTexture
  private let mist: MTLTexture
  private let light: MTLTexture
  private let ground: MTLTexture
  private let cellNoise: MTLTexture
  private let clouds: MTLTexture

  init(_ sea: Sea) throws {
    (self.sea, gpu) = (sea, sea.gpu)
    let (gpu, cells, picture) = (sea.gpu, sea.cells, sea.settings.picture)
    let area = (sea.film.size * picture.scale).rounded(.toNearestOrAwayFromZero)
    size = SIMD2(Int(area.x), Int(area.y))
    pixels = size.x * size.y
    outline = Outline(size)
    front = gpu.buffer(pixels, of: SIMD4<Float>.self)
    back = gpu.buffer(pixels, of: SIMD4<Float>.self)
    body = gpu.buffer(pixels, of: Float.self)
    moves = gpu.buffer(pixels * 2, of: SIMD4<Float>.self)
    stops = gpu.buffer(pixels * 8, of: Float.self)
    dropSums = gpu.buffer(pixels * 8, of: Float.self)
    coast = gpu.buffer(pixels, of: Float.self)
    ice = gpu.buffer(pixels, of: Float.self)

    let whole: Extent = (cells.x, cells.y, cells.z)
    half = (cells.x / 2, cells.y / 2, cells.z / 2)
    fine = cells &* sea.settings.surface.finer
    sliceLayers = (fine.z + Self.SLICES - 1) / Self.SLICES
    fineSums = gpu.buffer(fine.x * fine.y * sliceLayers * 4, of: Float.self)
    sums = gpu.buffer(sea.cellCount * 8, of: Float.self)
    heights = gpu.buffer(cells.x * cells.z, of: Float.self)
    func pair(_ size: Extent, _ format: MTLPixelFormat) -> (MTLTexture, MTLTexture) {
      (gpu.texture(size, format), gpu.texture(size, format))
    }
    level = pair((fine.x, fine.y, fine.z), .r16Float)
    fullness = pair(whole, .r16Float)
    lively = pair((cells.x, cells.z, 1), .r16Float)
    matter = pair(whole, .rgba32Float)
    veil = gpu.texture(whole, .r32Float)
    motion = gpu.texture(whole, .rgba16Float)
    mist = gpu.texture(half, .r32Float)
    light = gpu.texture(half, .rgba16Float)
    ground = gpu.texture(whole, .r16Float)
    cellNoise = gpu.texture((192, 192, 192), .rgba16Float)
    clouds = gpu.texture((128, 128, 128), .rgba16Float)

    // Depths are counted in cells, as all else in the shaders.
    let depths = coast.elements(of: Float.self)
    for (pixel, depth) in try sea.workshop.numbers("coast.f32", count: pixels).enumerated() {
      depths[pixel] = depth < -1e8 ? depth : depth / sea.cell
    }
    _ = ice.elements(of: Float.self).update(from: try sea.workshop.numbers("ice.f32", count: pixels))
    gpu.run("makeCells", (192, 192, 192), [.v(Int32(12))], [cellNoise])
    gpu.run("makeClouds", (128, 128, 128), [.v(Int32(8))], [clouds])
    gpu.run("groundTexture", whole, [.b(sea.land), .v(sea.tank)], [ground])
    gpu.finish()
  }

  /// How torn the sea is at this moment, from 0 to 1.
  private var torn: Float { smoothstep(sea.settings.surface.tears[0], sea.settings.surface.tears[1], sea.time) }

  private var view: View {
    let (settings, time) = (sea.settings, sea.time)
    let (picture, burst, ring) = (settings.picture, settings.burst, settings.ring)
    let changed = smoothstep(ring.changes[0], ring.changes[1], time)
    let burstTime = max(0, time - burst.begins)
    return View(
      size: SIMD2<Int32>(truncatingIfNeeded: size), samples: Int32(picture.samples), scale: picture.scale,
      middle: SIMD2(0, sea.film.middle.y), cell: sea.cell, time: time, renewal: settings.foam.renewal,
      shutter: picture.shutter, torn: torn, lump: mix(settings.surface.lump[0], settings.surface.lump[1], torn),
      hides: settings.hides.map { smoothstep($0[0], $0[1], time) } ?? 0,
      burstReach: burst.widest * (1 - exp(-burstTime * burst.speed / burst.widest)),
      burst: SIMD2(burst.at[0], burst.at[1]), burstEdge: burst.edge,
      burstLeft: 1 - smoothstep(burst.heals[0], burst.heals[1], time),
      ringFrom: mix(ring.first[0], ring.later[0], changed), ringTo: mix(ring.first[1], ring.later[1], changed),
      ringBeyond: 1 + ring.beyond * changed)
  }

  func paint() {
    var look = sea.settings.look
    look.light = simd_normalize(look.light)
    outline.trace(sea, view, onto: body.elements(of: Float.self))
    findFields(look)
    gpu.run(
      "paintSea", (size.x, size.y, 1),
      [.b(front), .b(back), .b(moves), .b(stops), .b(body), .b(coast), .b(ice), .v(sea.tank), .v(view), .v(look)],
      [level.0, matter.0, matter.1, cellNoise, clouds, mist, light, ground, lively.0, veil, motion])
    gpu.finish()
    gpu.fill(dropSums, pixels * 8, with: Float(0))
    gpu.run(
      "sumDrops", sea.particleCount,
      [
        .b(sea.position), .b(sea.velocity), .b(sea.count), .b(sea.deep), .b(dropSums), .b(stops), .b(body), .b(coast),
        .v(sea.tank), .v(view), .v(look),
      ], [light, fullness.0])
    gpu.run("layDrops", pixels, [.b(front), .b(back), .b(moves), .b(dropSums), .v(look)])
    gpu.finish()
  }

  private func findFields(_ look: Look) {
    let (cells, particles, tank) = (sea.cells, sea.particleCount, Argument.v(sea.tank))
    let whole: Extent = (cells.x, cells.y, cells.z)
    let (position, deep, air) = (Argument.b(sea.position), Argument.b(sea.deep), Argument.b(sea.air))
    let kept = sea.settings.surface
    var surface = Surface(
      cells: SIMD3<Int32>(truncatingIfNeeded: fine), finer: Int32(kept.finer), reach: kept.reach, ball: kept.ball,
      whole: mix(kept.whole[0], kept.whole[1], torn), firstLayer: 0, layers: Int32(sliceLayers))

    gpu.run("fillFullness", whole, [.b(sea.count), tank], [fullness.0])
    for axis in [SIMD3<Int32>(1, 0, 0), SIMD3(0, 1, 0), SIMD3(0, 0, 1)] {
      gpu.run("blurFullness", whole, [.v(axis)], [fullness.0, fullness.1])
      fullness = (fullness.1, fullness.0)
    }
    for slice in 0..<Self.SLICES {
      surface.firstLayer = Int32(slice * sliceLayers)
      let layers = min(sliceLayers, fine.z - slice * sliceLayers)
      gpu.fill(fineSums, fine.x * fine.y * sliceLayers * 4, with: Float(0))
      gpu.run("sumSurface", particles, [position, deep, air, .b(fineSums), tank, .v(surface)], [fullness.0])
      gpu.run("findLevel", (fine.x, fine.y, layers), [.b(fineSums), deep, tank, .v(surface)], [level.0])
      gpu.finish()
    }
    // A torn sea is all edges, which would glitter.
    for _ in 0..<(1 + Int((2.4 * torn).rounded())) {
      gpu.run("softenLevel", (fine.x, fine.y, fine.z), [], [level.0, level.1])
      level = (level.1, level.0)
    }

    /// Sums something up for all cells and makes a texture of it.
    func gather(
      _ sum: String, _ count: Int, _ arguments: [Argument], over size: Extent, numbers: Int, into texture: String,
      _ textures: [MTLTexture], reading: [MTLTexture] = []
    ) {
      gpu.fill(sums, size.0 * size.1 * size.2 * numbers, with: Float(0))
      gpu.run(sum, count, arguments, reading)
      gpu.run(texture, size, [.b(sums), tank], textures)
    }
    gather(
      "sumMatter", particles, [position, deep, air, .b(sea.originA), .b(sea.originB), .b(sums), tank], over: whole,
      numbers: 8, into: "matterTexture", [matter.0, matter.1])
    gather(
      "sumMotion", particles, [position, .b(sea.velocity), deep, .b(sums), tank], over: whole, numbers: 4,
      into: "motionTexture", [motion])
    gather(
      "sumMist", sea.settings.spray.most, [.b(sea.spray), .b(sums), tank], over: half, numbers: 1, into: "mistTexture",
      [mist])
    gather(
      "sumVeil", particles, [position, deep, air, .b(sums), tank, .v(surface)], over: whole, numbers: 1,
      into: "veilTexture", [veil], reading: [fullness.0])
    gpu.run("findLight", half, [tank, .v(view), .v(look)], [level.0, mist, veil, light])

    let ground: Extent = (cells.x, cells.z, 1)
    gpu.run("findHeights", ground, [.b(sea.count), .b(heights), tank])
    gpu.run("findLiveliness", ground, [.b(heights), .b(sea.land), tank, .v(sea.cell)], [lively.0])
    let reach = Int32((64 / sea.cell).rounded())
    for _ in 0..<2 {
      gpu.run("blurLiveliness", ground, [.v(SIMD2<Int32>(1, 0)), .v(reach)], [lively.0, lively.1])
      gpu.run("blurLiveliness", ground, [.v(SIMD2<Int32>(0, 1)), .v(reach)], [lively.1, lively.0])
    }
    gpu.finish()
  }

  /// Writes both layers as `name.f16`: the front and then the back, each pixel in red, green, blue and cover, and how
  /// they move as `name.v16`, at a quarter of the size: in map units a second, east and up on the picture, weighed by
  /// how much of it shows, and that weight. All are numbers of 16 bits.
  func write(_ name: String) throws {
    let url = sea.workshop.file(name)
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    let colours = [front, back].flatMap { layer in layer.elements(of: SIMD4<Float>.self).map { SIMD4<Float16>($0) } }
    try colours.withUnsafeBytes { try Data($0).write(to: url.appendingPathExtension("f16")) }

    let (across, down, all) = (size.x / 4, size.y / 4, moves.elements(of: SIMD4<Float>.self))
    var motion: [SIMD4<Float16>] = []
    motion.reserveCapacity(across * down * 2)
    for layer in 0..<2 {
      for y in 0..<down {
        for x in 0..<across {
          var sum = SIMD4<Float>.zero
          for j in 0..<4 { for i in 0..<4 { sum += all[2 * ((y * 4 + j) * size.x + x * 4 + i) + layer] } }
          motion.append(SIMD4<Float16>(sum / 16))
        }
      }
    }
    try motion.withUnsafeBytes { try Data($0).write(to: url.appendingPathExtension("v16")) }
  }
}
