import Foundation
import Metal
import simd

/// A picture. For each pixel the colour of the water and how much it covers; and how many of the fine pixels it goes in
/// the time that a picture is shown, how much of it is before the Kun, and how much of it goes at all.
struct Print {
  let colours: MTLBuffer, told: MTLBuffer
}

/// Draws the sea of one moment as the map sees it: wave over wave, the farthest first.
final class Artist {
  private static let mostFans = 96, mostDrops = 1500

  let gpu: Gpu
  let film: Film
  /// How large its pictures are, and how many times finer they are drawn.
  let size: SIMD2<Int>
  let finer: Int
  /// Pixels of the picture to a map unit.
  let scale: Float
  /// The plain sea on which they lie.
  let ground = SIMD4<Float>(Leap.told.waterGround[0], Leap.told.waterGround[1], Leap.told.waterGround[2], 255) / 255

  /// The waves at the moment that is drawn, half a picture before it and half a picture after it: what the shaders are
  /// told of them, and their strands, not yet folded and folded.
  private let fans: [MTLBuffer], flats: [MTLBuffer], grids: [MTLBuffer]
  /// The beads of all claws, the triangles of a sheet, and the drops with the beads of which they consist.
  private let beads: MTLBuffer, faces: MTLBuffer, drops: MTLBuffer, pearls: MTLBuffer
  /// The picture so far, and one wave with its foam before that is laid over it.
  private let picture: MTLTexture, facts: MTLTexture
  private let sheet: MTLTexture, moves: MTLTexture, depth: MTLTexture
  private let foam: MTLTexture, foamFacts: MTLTexture, foamDepth: MTLTexture
  private let fine: MTLTexture, broad: MTLTexture, shade: MTLTexture, outline: MTLTexture, spare: MTLTexture
  /// How near the land of the map is, which hides what is behind it.
  private let coast: MTLTexture
  private let drawsSheet: MTLRenderPipelineState, drawsStroke: MTLRenderPipelineState
  private let drawsFoam: MTLRenderPipelineState, drawsBead: MTLRenderPipelineState
  private let solid: MTLDepthStencilState, laid: MTLDepthStencilState

  init(_ gpu: Gpu, film: Film, size: SIMD2<Int>, finer: Int) throws {
    (self.gpu, self.film, self.size, self.finer, scale) = (gpu, film, size, finer, Float(size.x) / film.ground.z)
    let large = size &* finer
    fans = (0..<3).map { _ in gpu.buffer(Self.mostFans, of: Fan.self) }
    flats = (0..<3).map { _ in gpu.buffer(Self.mostFans * Grid.points, of: SIMD4<Float>.self) }
    grids = (0..<3).map { _ in gpu.buffer(Self.mostFans * Grid.points, of: SIMD4<Float>.self) }
    beads = gpu.buffer(Self.mostFans * Grid.grains, of: Bead.self)
    drops = gpu.buffer(Self.mostDrops, of: Drop.self)
    pearls = gpu.buffer(Self.mostDrops * Grid.pearls, of: Bead.self)
    faces = gpu.buffer(Grid.corners, of: UInt32.self)
    let corners = (0..<Grid.across - 1).flatMap { i in
      (0..<Grid.along - 1).flatMap { j in
        let first = UInt32(i * Grid.along + j), below = first + UInt32(Grid.along)
        return [first, below, first + 1, first + 1, below, below + 1]
      }
    }
    _ = faces.elements(of: UInt32.self).update(fromContentsOf: corners)
    func canvas() -> MTLTexture { gpu.texture(large) }
    (picture, facts, sheet, moves, foam, foamFacts) = (canvas(), canvas(), canvas(), canvas(), canvas(), canvas())
    (fine, broad, shade, outline, spare) = (canvas(), canvas(), canvas(), canvas(), canvas())
    (depth, foamDepth) = (gpu.texture(large, .depth32Float), gpu.texture(large, .depth32Float))
    let land = try film.land()
    coast = gpu.texture(of: land.near, size: land.size)
    drawsSheet = gpu.drawing("sheet_vertex", "sheet_fragment", blends: false)
    drawsStroke = gpu.drawing("stroke_vertex", "stroke_fragment", blends: true)
    drawsFoam = gpu.drawing("sheet_vertex", "foam_sheet_fragment", blends: false)
    drawsBead = gpu.drawing("bead_vertex", "bead_fragment", blends: false)
    (solid, laid) = (gpu.depth(writes: true), gpu.depth(writes: false))
  }

  /// A thing that is laid over all before it.
  private enum Layer {
    case wave(Int)
    case mist([Puff])
    /// The beads of the drops on one side of the Kun.
    case spray(Range<Int>)
  }

  /// Paper for a picture.
  func paper() -> Print {
    let pixels = size.x * size.y
    return Print(colours: gpu.buffer(pixels, of: SIMD4<Float>.self), told: gpu.buffer(pixels, of: SIMD4<Float>.self))
  }

  func draw(_ sea: Sea, at time: Float, on print: Print) {
    let scene = Scene(
      size: SIMD2<Float>(size &* finer), middle: [film.ground.x, film.ground.y], scale: scale * Float(finer),
      time: time, pace: film.pace, ground: film.ground)
    let waves = Array(sea.fans(at: time).prefix(Self.mostFans))
    for (slot, away) in [Float(0), -0.5, 0.5].enumerated() {
      let then = sea.fans(at: time + away / film.pace, thatAre: time).prefix(Self.mostFans)
      _ = fans[slot].elements(of: Fan.self).update(fromContentsOf: then)
    }
    // The drops behind the Kun come first.
    let sides = [false, true].map { near in
      sea.splashes.filter { $0.near == near }.compactMap { $0.drop(at: time) }.prefix(Self.mostDrops / 2)
    }
    _ = drops.elements(of: Drop.self).update(fromContentsOf: sides.joined())
    shape(waves.count, sides[0].count + sides[1].count, scene)

    let work = gpu.queue.makeCommandBuffer()!
    drawSurface(work, sea, scene)
    var layers = waves.indices.map { (order: waves[$0].looks.w, layer: Layer.wave($0)) }
    layers += Dictionary(grouping: sea.puffs(at: time), by: \.before).map { ($0.key, .mist($0.value.map(\.puff))) }
    let (far, near) = (sides[0].count * Grid.pearls, sides[1].count * Grid.pearls)
    layers += [(900, .spray(0..<far)), (3000, .spray(far..<far + near))]
    for (order, layer) in layers.sorted(by: { $0.order < $1.order }) {
      switch layer {
      case .wave(let index):
        if let part = bounds(of: index, scene) { paint(work, index, waves[index], scene, part) }
      case .mist(let puffs): drawMist(work, puffs, scene)
      case .spray(let range):
        if let part = bounds(of: pearls, range, scene) { paint(work, drops: range, order: order, scene, part) }
      }
    }
    compute(work) { encoder in
      encoder.setTextures([picture, facts])
      encoder.setBuffers([print.colours, print.told])
      encoder.give(SIMD2<UInt32>(UInt32(size.x), UInt32(size.y)), 2)
      encoder.give(UInt32(finer), 3)
      encoder.run(gpu.kernel("show"), size.x, size.y)
    }
    finish(work)
  }

  /// Lays out the strands of all waves, their claws, and the drops.
  private func shape(_ waves: Int, _ flying: Int, _ scene: Scene) {
    let work = gpu.queue.makeCommandBuffer()!
    compute(work) { encoder in
      if waves > 0 {
        for slot in grids.indices {
          encoder.setBuffers([flats[slot], fans[slot]])
          encoder.run(gpu.kernel("strands"), Grid.across, waves)
          encoder.setBuffers([flats[slot], grids[slot], fans[slot]])
          encoder.run(gpu.kernel("folds"), Grid.points, waves)
        }
        encoder.setBuffers([beads] + grids + fans)
        encoder.give(scene, 7)
        encoder.run(gpu.kernel("beads"), Grid.claws + Grid.heads, waves)
      }
      if flying > 0 {
        encoder.setBuffers([pearls, drops])
        encoder.give(scene, 2)
        encoder.run(gpu.kernel("drops"), flying * Grid.pearls, 1)
      }
    }
    finish(work)
  }

  private func drawSurface(_ work: MTLCommandBuffer, _ sea: Sea, _ scene: Scene) {
    let rings = sea.rings(at: scene.time), darks = sea.darks(at: scene.time)
    compute(work) { encoder in
      encoder.setTextures([picture, facts, coast])
      encoder.give(scene, 0)
      encoder.give(all: rings, 1)
      encoder.give(Int32(rings.count), 2)
      encoder.give(all: darks, 3)
      encoder.give(Int32(darks.count), 4)
      encoder.run(gpu.kernel("surface"), picture.width, picture.height)
    }
  }

  private func drawMist(_ work: MTLCommandBuffer, _ puffs: [Puff], _ scene: Scene) {
    compute(work) { encoder in
      encoder.setTextures([picture, coast])
      encoder.give(scene, 0)
      encoder.give(all: puffs, 1)
      encoder.give(Int32(puffs.count), 2)
      encoder.run(gpu.kernel("mist"), picture.width, picture.height)
    }
  }

  /// Paints a wave: its body, stroke upon stroke, and its foam.
  private func paint(_ work: MTLCommandBuffer, _ index: Int, _ fan: Fan, _ scene: Scene, _ part: MTLScissorRect) {
    draw(work, [sheet, moves], depth, part) { encoder in
      encoder.setVertexBuffers(grids + fans)
      encoder.give(scene, 6)
      encoder.tell(fan, 0)
      encoder.tell(scene, 1)
      encoder.setRenderPipelineState(drawsSheet)
      encoder.setDepthStencilState(solid)
      drawFaces(encoder, of: index)
      encoder.setRenderPipelineState(drawsStroke)
      encoder.setDepthStencilState(laid)
      encoder.give(UInt32(index), 8)
      for (brush, many) in BRUSHES {
        encoder.give(brush, 7)
        encoder.tell(brush, 0)
        // A wall is as wide as three waves.
        encoder.drawPrimitives(
          type: .triangleStrip, vertexStart: 0, vertexCount: Grid.stroke,
          instanceCount: fan.ring.z > 1.5 ? many * 3 : many)
      }
    }
    draw(work, [foam, foamFacts], foamDepth, part) { encoder in
      encoder.setVertexBuffers(grids + fans)
      encoder.give(scene, 6)
      encoder.tell(fan, 0)
      encoder.tell(scene, 1)
      encoder.setDepthStencilState(solid)
      encoder.setRenderPipelineState(drawsFoam)
      drawFaces(encoder, of: index)
      drawBeads(encoder, beads, index * Grid.grains..<(index + 1) * Grid.grains, scene)
    }
    lay(work, fan, scene, part)
  }

  /// Paints drops, which are foam without a sheet.
  private func paint(_ work: MTLCommandBuffer, drops: Range<Int>, order: Float, _ scene: Scene, _ part: MTLScissorRect)
  {
    draw(work, [sheet, moves], depth, part) { _ in }
    draw(work, [foam, foamFacts], foamDepth, part) { encoder in
      encoder.setDepthStencilState(solid)
      drawBeads(encoder, pearls, drops, scene)
    }
    lay(work, .nothing(order: order), scene, part)
  }

  private func drawFaces(_ encoder: MTLRenderCommandEncoder, of index: Int) {
    encoder.drawIndexedPrimitives(
      type: .triangle, indexCount: Grid.corners, indexType: .uint32, indexBuffer: faces, indexBufferOffset: 0,
      instanceCount: 1,
      baseVertex: 0, baseInstance: index)
  }

  private func drawBeads(_ encoder: MTLRenderCommandEncoder, _ beads: MTLBuffer, _ range: Range<Int>, _ scene: Scene) {
    encoder.setRenderPipelineState(drawsBead)
    encoder.setVertexBuffer(beads, offset: range.lowerBound * MemoryLayout<Bead>.stride, index: 0)
    encoder.give(scene, 1)
    encoder.tell(scene, 0)
    encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: range.count)
  }

  /// Lays what was painted of a wave over the picture.
  private func lay(_ work: MTLCommandBuffer, _ fan: Fan, _ scene: Scene, _ part: MTLScissorRect) {
    let corner = SIMD2<UInt32>(UInt32(part.x), UInt32(part.y))
    let middle = (fan.outer.0 + fan.outer.3 + fan.inner.0 + fan.inner.3) / 4
    compute(work) { encoder in
      func soften(_ from: MTLTexture, _ to: MTLTexture, _ sigma: Float) {
        for (way, source, goal) in [(SIMD2<Float>(1, 0), from, spare), (SIMD2<Float>(0, 1), spare, to)] {
          encoder.setTextures([source, goal])
          encoder.give(way, 0)
          encoder.give(sigma * scene.scale, 1)
          encoder.give(corner, 2)
          encoder.run(gpu.kernel("soften"), part.width, part.height)
        }
      }
      encoder.setTextures([sheet, foam, outline])
      encoder.give(corner, 0)
      encoder.run(gpu.kernel("outline"), part.width, part.height)
      soften(foam, fine, 1.7)
      soften(foam, broad, 4.6)
      soften(outline, shade, 11)
      encoder.setTextures([picture, facts, sheet, moves, foam, foamFacts, fine, broad, shade, depth, coast])
      encoder.give(fan, 0)
      encoder.give(scene, 1)
      encoder.give(corner, 2)
      encoder.give(Float(fan.looks.w >= 1000 ? 1 : 0), 3)
      encoder.give(TILT * middle.z - RISE * middle.y, 4)
      encoder.run(gpu.kernel("lay"), part.width, part.height)
    }
  }

  /// The part of the picture on which a wave lies, with some room around it.
  private func bounds(of index: Int, _ scene: Scene) -> MTLScissorRect? {
    let points = grids[0].elements(of: SIMD4<Float>.self)
    var (low, high) = (SIMD2<Float>(repeating: .infinity), SIMD2<Float>(repeating: -.infinity))
    for point in stride(from: index * Grid.points, to: (index + 1) * Grid.points, by: 3) {
      let at = SIMD2(points[point].x, TILT * points[point].y + RISE * points[point].z)
      let pixel = scene.size / 2 + (at - scene.middle) * SIMD2(1, -1) * scene.scale
      (low, high) = (simd_min(low, pixel), simd_max(high, pixel))
    }
    return bounds(of: beads, index * Grid.grains..<(index + 1) * Grid.grains, scene, low, high)
  }

  private func bounds(
    of beads: MTLBuffer, _ range: Range<Int>, _ scene: Scene, _ least: SIMD2<Float> = .init(repeating: .infinity),
    _ most: SIMD2<Float> = .init(repeating: -.infinity)
  ) -> MTLScissorRect? {
    var (low, high) = (least, most)
    let own = beads.elements(of: Bead.self)
    for bead in range where own[bead].place.z > 0 {
      let at = SIMD2(own[bead].place.x, own[bead].place.y), radius = SIMD2(repeating: own[bead].place.z)
      (low, high) = (simd_min(low, at - radius), simd_max(high, at + radius))
    }
    let room = SIMD2<Float>(repeating: 34 * scene.scale)
    (low, high) = (simd_max(low - room, SIMD2()), simd_min(high + room, scene.size))
    guard high.x - low.x > 2, high.y - low.y > 2 else { return nil }
    let (x, y) = (Int(low.x), Int(low.y))
    return MTLScissorRect(x: x, y: y, width: Int(high.x) - x, height: Int(high.y) - y)
  }

  /// Draws onto two empty pictures at once.
  private func draw(
    _ work: MTLCommandBuffer, _ colours: [MTLTexture], _ depth: MTLTexture, _ part: MTLScissorRect,
    _ use: (MTLRenderCommandEncoder) -> Void
  ) {
    let pass = MTLRenderPassDescriptor()
    for (index, texture) in colours.enumerated() {
      let target = pass.colorAttachments[index]!
      (target.texture, target.loadAction, target.storeAction) = (texture, .clear, .store)
      target.clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
    }
    let near = pass.depthAttachment!
    (near.texture, near.loadAction, near.clearDepth, near.storeAction) = (depth, .clear, 1, .store)
    let encoder = work.makeRenderCommandEncoder(descriptor: pass)!
    encoder.setScissorRect(part)
    use(encoder)
    encoder.endEncoding()
  }

  private func compute(_ work: MTLCommandBuffer, _ use: (MTLComputeCommandEncoder) -> Void) {
    let encoder = work.makeComputeCommandEncoder()!
    use(encoder)
    encoder.endEncoding()
  }

  private func finish(_ work: MTLCommandBuffer) {
    work.commit()
    work.waitUntilCompleted()
    if let error = work.error { fatalError("The graphics card gave up: \(error)") }
  }
}
