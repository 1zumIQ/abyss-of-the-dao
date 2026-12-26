import Foundation
import Metal
import simd

/// The water around the Kun, moment after moment.
final class Sea {
  /// One direction of the flow, which the grid keeps on the faces between its cells.
  struct Faces {
    var flow: MTLBuffer
    var weight: MTLBuffer
    var before: MTLBuffer
    /// Where the water has told it.
    var known: MTLBuffer
    var texture: MTLTexture
  }

  let gpu: Gpu
  let settings: Settings
  let film: Leap.Film
  let workshop: Workshop
  private let kun: Kun

  let cells: SIMD3<Int>
  let cellCount: Int
  let cell: Float
  /// The level of the calm sea.
  let rest: Float
  private(set) var tank: Tank
  private let step: Float
  /// Pictures a second, and steps in one.
  let pace: Float

  /// Seconds after the press.
  var time: Float
  /// Rows from the ground up in which there may be water.
  var rows: Int
  var particleCount: Int

  // The particles: where they are, how fast they go, how much air they hold and where they came from.
  let position: MTLBuffer
  let velocity: MTLBuffer
  let air: MTLBuffer
  let originA: MTLBuffer
  let originB: MTLBuffer
  // The cells: how many particles are in each, how far the surface is, and whether it is deep in the water.
  let count: MTLBuffer
  let deep: MTLBuffer
  private let surface: MTLBuffer
  // What is solid: the coast, and that and the body together with how fast the latter goes.
  let land: MTLBuffer
  private let solid: MTLBuffer
  private let nearest: MTLBuffer
  private let bodyVelocity: MTLBuffer
  private let solidTexture: MTLTexture
  /// Balls of the trunk, then those that push the water, and the points of the fins.
  private(set) var balls: [Ball] = []
  private(set) var trunkCount = 0
  let finPoints: MTLBuffer
  private(set) var finCount = 0

  let spray: MTLBuffer
  /// How many drops have ever been shed. The oldest make room when there is none left.
  let shedSoFar: MTLBuffer
  private let highest: MTLBuffer

  private var faces: [Faces]
  private var spareKnown: MTLBuffer
  private let pressure: Pressure
  private let airs: Air
  private let wind: SIMD4<Float>

  init(_ gpu: Gpu, _ settings: Settings, _ leap: Leap, _ workshop: Workshop) throws {
    guard let film = leap.films[workshop.film] else { throw Failure("There is no film \(workshop.film)") }
    (self.gpu, self.settings, self.film, self.workshop) = (gpu, settings, film, workshop)
    kun = try Kun(leap)
    let walls = settings.tank
    cells = SIMD3(walls.cells[0], walls.cells[1], walls.cells[2])
    cellCount = cells.x * cells.y * cells.z
    cell = walls.cell
    pace = leap.framesASecond
    step = 1 / (pace * Float(settings.water.steps))
    time = settings.starts
    let wetRows = Int((walls.depth / cell).rounded())
    rest = Float(wetRows)
    rows = wetRows + 6
    particleCount = cells.x * cells.z * wetRows * 8
    tank = Tank(
      cells: SIMD3<Int32>(truncatingIfNeeded: cells), rows: Int32(rows), sprays: Int32(settings.spray.most), time: time,
      step: step, gravity: settings.water.gravity / cell,
      flip: settings.water.flip, rest: rest, middle: 0.5 * Float(cells.z) - walls.near / cell, rim: walls.rim,
      calming: walls.calming, cling: settings.body.cling, reach: settings.body.reach, clears: settings.body.clears)
    let foam = settings.foam
    airs = Air(
      drops: foam.drops, whirls: foam.whirls, blows: foam.blows, body: foam.body, loss: 1 / foam.lasts,
      whirlFrom: foam.whirl[0], whirlTo: foam.whirl[1], blow: foam.blow, renewal: foam.renewal,
      sheds: settings.spray.sheds, rimSheds: settings.spray.rimSheds, cell: cell)
    wind = SIMD4(settings.spray.wind[0], settings.spray.wind[1], settings.spray.wind[2], settings.spray.wind[3]) / cell

    let (particles, size, extent) = (particleCount, cellCount, (cells.x, cells.y, cells.z))
    position = gpu.buffer(particles, of: Packed.self)
    velocity = gpu.buffer(particles, of: Packed.self)
    air = gpu.buffer(particles, of: Float16.self)
    originA = gpu.buffer(particles, of: PackedShort.self)
    originB = gpu.buffer(particles, of: PackedShort.self)
    count = gpu.buffer(size, of: UInt32.self)
    deep = gpu.buffer(size, of: UInt8.self)
    surface = gpu.buffer(size, of: UInt32.self)
    land = gpu.buffer(size, of: Float.self)
    solid = gpu.buffer(size, of: Float.self)
    nearest = gpu.buffer(size, of: UInt32.self)
    bodyVelocity = gpu.buffer(size, of: Packed.self)
    solidTexture = gpu.texture(extent, .rgba32Float)
    finPoints = gpu.buffer(9000, of: Ball.self)
    spray = gpu.buffer(settings.spray.most, of: Spray.self)
    shedSoFar = gpu.buffer(1, of: UInt32.self)
    highest = gpu.buffer(1, of: UInt32.self)
    faces = (0..<3).map { _ in
      Faces(
        flow: gpu.buffer(size, of: Float.self), weight: gpu.buffer(size, of: Float.self),
        before: gpu.buffer(size, of: Float.self), known: gpu.buffer(size, of: UInt8.self),
        texture: gpu.texture(extent, .rg32Float))
    }
    spareKnown = gpu.buffer(size, of: UInt8.self)
    pressure = Pressure(gpu, cells: cells, turns: settings.water.turns, sweeps: settings.water.sweeps)

    try layLand()
    gpu.fill(bodyVelocity, size * 3, with: Float(0))
    gpu.fill(shedSoFar, 1, with: UInt32(0))
    gpu.run("noSpray", settings.spray.most, [.b(spray)])
    gpu.run("seed", particles, [.b(position), .b(velocity), .b(air), .b(originA), .b(originB), .b(land), .v(tank)])
    gpu.finish()
  }

  /// The coast is the same at every depth and leans back above the water.
  private func layLand() throws {
    let coast = try workshop.numbers("land.f32", count: cells.x * cells.z)
    let land = land.elements(of: Float.self)
    for z in 0..<cells.z {
      for y in 0..<cells.y {
        let up = max(0, Float(y) + 0.5 - rest)
        for x in 0..<cells.x {
          let distance = coast[x + cells.x * z] / cell
          land[x + cells.x * (y + cells.y * z)] = up > 0 ? (distance + up * 0.84) * 0.77 : distance
        }
      }
    }
  }

  /// From map units, counted from where the Kun crosses the water, to cells. The tank lies around the middle of the
  /// picture.
  private func inTank(_ p: SIMD3<Float>) -> SIMD3<Float> {
    SIMD3(
      (p.x - film.middle.x) / cell + 0.5 * Float(cells.x), p.y / cell + rest,
      (p.z - settings.tank.near) / cell + 0.5 * Float(cells.z))
  }

  /// Puts the body where it is at the end of this step, with the speed that brings it there.
  private func placeBody() {
    func ball(from: SIMD3<Float>, to: SIMD3<Float>, radius: (Float, Float)) -> Ball {
      let (a, b) = (inTank(from), inTank(to))
      return Ball(
        at: Packed(b), radius: radius.1 / cell, velocity: Packed((b - a) / step),
        swells: (radius.1 - radius.0) / cell / step)
    }
    let now = kun.shape(at: time, crossing: film.crossing, fins: settings.body.fins)
    let then = kun.shape(at: time + step, crossing: film.crossing, fins: settings.body.fins)
    balls = zip(now.trunk, then.trunk).map { ball(from: $0.at, to: $1.at, radius: ($0.radius, $1.radius)) }
    trunkCount = balls.count
    for push in settings.pushes where time >= push.from && time < push.from + push.lasts {
      func at(_ share: Float) -> SIMD3<Float> { SIMD3(push.at[0], push.at[1] + push.lift * share, 0) }
      func radius(_ share: Float) -> Float {
        mix(push.radius[0], push.radius[1], 1 - pow(1 - min(1, share), push.ease))
      }
      let (a, b) = ((time - push.from) / push.lasts, (time + step - push.from) / push.lasts)
      if radius(b) > cell { balls.append(ball(from: at(a), to: at(b), radius: (radius(a), radius(b)))) }
    }
    let points = finPoints.elements(of: Ball.self)
    finCount = 0
    let (low, high) = (SIMD3<Float>(repeating: -4), SIMD3<Float>(cells) + 4)
    for (from, to) in zip(now.fins, then.fins) {
      let (a, b) = (inTank(from), inTank(to))
      if any(b .< low) || any(b .> high) { continue }
      points[finCount] = Ball(
        at: Packed(b), radius: 1.15, velocity: Packed((b - a) / step * settings.body.finShare), swells: 0)
      finCount += 1
    }

    gpu.fill(nearest, cellCount, with: UInt32.max)
    // The cells around each ball that it may be nearest to.
    let felt: [(Ball, SIMD3<Int32>, Int)] = balls.compactMap { ball in
      let (at, reach) = (ball.at.simd, ball.radius + 4)
      guard at.y + reach > 0, at.y - reach < Float(cells.y) else { return nil }
      return (ball, SIMD3<Int32>(at - reach, rounding: .down), Int((2 * reach).rounded(.up)) + 1)
    }
    let fins: Extent = (81, 9, finCount)
    for (ball, first, side) in felt {
      gpu.run("ballDistance", (side, side, side), [.b(nearest), .v(ball), .v(first), .v(tank)])
    }
    gpu.run("pointsDistance", fins, [.b(nearest), .b(finPoints), .v(tank)])
    for (ball, first, side) in felt {
      gpu.run("ballVelocity", (side, side, side), [.b(nearest), .b(bodyVelocity), .v(ball), .v(first), .v(tank)])
    }
    gpu.run("pointsVelocity", fins, [.b(nearest), .b(bodyVelocity), .b(finPoints), .v(tank)])
    gpu.run("solidDistance", all, [.b(nearest), .b(land), .b(solid), .b(bodyVelocity), .v(tank)])
  }

  private var all: Extent { (cells.x, cells.y, cells.z) }
  /// Only so far up is there any water.
  private var used: Extent { (cells.x, min(cells.y, rows + 4), cells.z) }

  /// Takes the flow so many cells beyond the water.
  private func extendFlow(by times: Int) {
    for axis in 0..<3 {
      for _ in 0..<times {
        gpu.run("extend", used, [.b(faces[axis].flow), .b(faces[axis].known), .b(spareKnown), .v(tank)])
        swap(&faces[axis].known, &spareKnown)
      }
    }
  }

  func advance() {
    tank.time = time
    tank.rows = Int32(rows)
    let falls = settings.falls
    tank.gravity = mix(settings.water.gravity, falls.gravity, smoothstep(falls.from, falls.to, time)) / cell
    placeBody()

    // What the particles tell the grid.
    for face in faces { for sum in [face.flow, face.weight] { gpu.fill(sum, cellCount, with: Float(0)) } }
    gpu.fill(count, cellCount, with: UInt32(0))
    gpu.run(
      "toGrid", particleCount,
      [.b(position), .b(velocity)] + faces.map { .b($0.flow) } + faces.map { .b($0.weight) } + [.b(count), .v(tank)])
    for face in faces { gpu.run("average", used, [.b(face.flow), .b(face.weight), .b(face.known), .v(tank)]) }
    gpu.run("findDeep", all, [.b(count), .b(surface), .b(deep), .v(tank)])
    gpu.run("findSurface", particleCount, [.b(position), .b(surface), .b(deep), .v(tank)])
    extendFlow(by: 2)
    for face in faces { gpu.run("copyFloats", cellCount, [.b(face.flow), .b(face.before)]) }

    // It falls, and the pressure and what is solid hold it.
    let flow = faces.map { Argument.b($0.flow) }
    gpu.run("fall", used, [flow[1], .v(tank)])
    gpu.run(
      "balance", all,
      flow + [.b(surface), .b(solid), .b(bodyVelocity), .b(count)] + pressure.grids[0].links.map { .b($0) }
        + [.b(pressure.excess), .v(tank)])
    pressure.rows = rows
    pressure.solve()
    gpu.run(
      "pushFlow", used,
      flow + faces.map { .b($0.known) }
        + [.b(pressure.pressure), .b(surface), .b(solid), .b(bodyVelocity), .v(tank)])
    extendFlow(by: 5)

    // And the grid tells the particles.
    for face in faces { gpu.run("flowTexture", all, [.b(face.flow), .b(face.before), .v(tank)], [face.texture]) }
    gpu.run("solidTexture", all, [.b(solid), .b(bodyVelocity), .v(tank)], [solidTexture])
    let textures = faces.map(\.texture) + [solidTexture]
    gpu.fill(highest, 1, with: UInt32(0))
    gpu.run(
      "shed", particleCount,
      [.b(position), .b(velocity), .b(count), .b(air), .b(deep), .b(spray), .b(shedSoFar), .v(tank), .v(airs)])
    gpu.run(
      "advance", particleCount,
      [.b(position), .b(velocity), .b(air), .b(originA), .b(originB), .b(count), .b(deep), .v(tank), .v(airs)], textures
    )
    gpu.run("fly", settings.spray.most, [.b(spray), .b(surface), .v(tank), .v(wind)], textures)
    gpu.run("highest", particleCount, [.b(position), .b(highest)])
    gpu.finish()
    time += step
    let top = Int(highest.elements(of: UInt32.self)[0])
    rows = min(cells.y, max(Int(rest), top) + 6)
  }

  /// How far the last step was from keeping the water together, and how much spray there has been.
  var report: String {
    let shed = shedSoFar.elements(of: UInt32.self)[0]
    return String(format: "%d rows, imbalance left %.0e, %d drops shed", rows, pressure.imbalance, shed)
  }

  /// Takes up a kept moment.
  func resume(time: Float, rows: Int, particles: Int, balls: [Ball], trunk: Int, fins: Int) {
    (self.time, self.rows, particleCount) = (time, rows, particles)
    (self.balls, trunkCount, finCount) = (balls, trunk, fins)
    tank.time = time
    tank.rows = Int32(rows)
  }
}
