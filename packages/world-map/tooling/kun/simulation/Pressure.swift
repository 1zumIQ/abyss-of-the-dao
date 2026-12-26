import Metal
import simd

/// Finds the pressure that keeps the water from being squeezed together: conjugate gradients, whose guess is one sweep
/// down through coarser and coarser grids and up again.
final class Pressure {
  /// The equations of one grid, what is asked of them, what they give and what is left over.
  struct Grid {
    var cells: SIMD3<Int>
    var links: [MTLBuffer]
    var x: MTLBuffer
    var excess: MTLBuffer
    var left: MTLBuffer
  }
  /// Where the numbers of the search lie in their buffer, the first five as in `Gradient` of the shaders.
  private enum Sum: Int { case left = 0, bend, stepSize, turnSize, nextLeft, ended, asked }

  let grids: [Grid]
  let pressure: MTLBuffer
  /// What flows into each cell too much.
  let excess: MTLBuffer
  /// The rows of the tank that are in use.
  var rows = 0

  private let gpu: Gpu
  private let turns: Int
  private let sweeps: Int
  private let direction: MTLBuffer
  private let effect: MTLBuffer
  private let lines: MTLBuffer
  private let groups: MTLBuffer
  private let sums: MTLBuffer

  init(_ gpu: Gpu, cells: SIMD3<Int>, turns: Int, sweeps: Int) {
    (self.gpu, self.turns, self.sweeps) = (gpu, turns, sweeps)
    var grids: [Grid] = []
    var size = cells
    while true {
      let count = size.x * size.y * size.z
      grids.append(
        Grid(
          cells: size, links: (0..<4).map { _ in gpu.buffer(count, of: Float16.self) },
          x: gpu.buffer(count, of: Float.self), excess: gpu.buffer(count, of: Float.self),
          left: gpu.buffer(count, of: Float.self)))
      if size.max() <= 8 { break }
      size = SIMD3((size.x + 1) / 2, (size.y + 1) / 2, (size.z + 1) / 2)
    }
    self.grids = grids
    let count = cells.x * cells.y * cells.z
    (pressure, excess) = (gpu.buffer(count, of: Float.self), gpu.buffer(count, of: Float.self))
    (direction, effect) = (gpu.buffer(count, of: Float.self), gpu.buffer(count, of: Float.self))
    (lines, groups) = (gpu.buffer(cells.y * cells.z, of: Float.self), gpu.buffer(65536, of: Float.self))
    sums = gpu.buffer(8, of: Float.self)
    gpu.fill(pressure, count, with: Float(0))
  }

  /// How much of the imbalance the last search has left.
  var imbalance: Float {
    let s = sums.elements(of: Float.self)
    return (s[Sum.ended.rawValue] / max(s[Sum.asked.rawValue], 1e-20)).squareRoot()
  }

  private func level(_ index: Int) -> Level {
    let cells = grids[index].cells
    let coarser = index + 1 < grids.count ? grids[index + 1].cells : SIMD3(1, 1, 1)
    let used = min(cells.y, (rows + (1 << index) - 1) >> index)
    return Level(
      cells: SIMD3<Int32>(truncatingIfNeeded: cells), rows: Int32(used),
      coarser: SIMD3<Int32>(truncatingIfNeeded: coarser))
  }
  private func size(_ index: Int) -> Extent { (grids[index].cells.x, Int(level(index).rows), grids[index].cells.z) }

  private func equations(_ index: Int) -> [Argument] { grids[index].links.map { .b($0) } }

  private func relax(_ index: Int, _ colours: [Int32]) {
    let (grid, size) = (grids[index], size(index))
    for colour in colours {
      gpu.run(
        "relax", ((size.0 + 1) / 2, size.1, size.2),
        [.b(grid.x), .b(grid.excess)] + equations(index) + [.v(level(index)), .v(colour)])
    }
  }

  /// One way down through the grids and up again: a guess at what would mend what is left over.
  private func guess() {
    let last = grids.count - 1
    gpu.run("clearLevel", size(0), [.b(grids[0].x), .v(level(0))])
    for index in 0..<last {
      let (grid, coarser) = (grids[index], grids[index + 1])
      for _ in 0..<sweeps { relax(index, [0, 1]) }
      gpu.run(
        "residual", size(index),
        [.b(grid.x), .b(grid.excess)] + equations(index) + [.b(grid.left), .v(level(index))])
      gpu.run("handDown", size(index + 1), [.b(grid.left), .b(coarser.excess), .b(coarser.x), .v(level(index))])
    }
    for _ in 0..<10 { relax(last, [0, 1]) }
    for _ in 0..<10 { relax(last, [1, 0]) }
    for index in (0..<last).reversed() {
      let (grid, coarser) = (grids[index], grids[index + 1])
      gpu.run("handUp", size(index), [.b(grid.x), .b(coarser.x), .b(grid.links[3]), .v(level(index))])
      for _ in 0..<sweeps { relax(index, [1, 0]) }
    }
  }

  private func multiply(_ a: MTLBuffer, _ b: MTLBuffer, into sum: Sum) {
    let used = level(0)
    let (rows, layers) = (Int(used.rows), grids[0].cells.z)
    let (count, groupCount) = (rows * layers, (rows * layers + 255) / 256)
    gpu.run("multiplyLines", (rows, layers, 1), [.b(a), .b(b), .b(lines), .v(used)])
    gpu.run("sumGroups", groupCount, [.b(lines), .b(groups), .v(Int32(count))])
    gpu.run("sumAll", 1, [.b(groups), .b(sums, offset: sum.rawValue * 4), .v(Int32(groupCount))])
  }

  func solve() {
    for index in 0..<(grids.count - 1) {
      gpu.run("coarsen", size(index + 1), equations(index) + equations(index + 1) + [.v(level(index))])
    }
    let (grid, level, size) = (grids[0], level(0), size(0))
    // The pressure of the last step is a good beginning.
    gpu.run("residual", size, [.b(pressure), .b(excess)] + equations(0) + [.b(grid.excess), .v(level)])
    guess()
    gpu.run("copyFloats", grid.cells.x * grid.cells.y * grid.cells.z, [.b(grid.x), .b(direction)])
    multiply(grid.excess, grid.x, into: .left)
    for _ in 0..<turns {
      gpu.run("applyEquations", size, [.b(direction), .b(effect)] + equations(0) + [.v(level)])
      multiply(direction, effect, into: .bend)
      gpu.run("findStep", 1, [.b(sums)])
      gpu.run("takeStep", size, [.b(pressure), .b(grid.excess), .b(direction), .b(effect), .b(sums), .v(level)])
      guess()
      multiply(grid.excess, grid.x, into: .nextLeft)
      gpu.run("findTurn", 1, [.b(sums)])
      gpu.run("takeTurn", size, [.b(direction), .b(grid.x), .b(sums), .v(level)])
    }
    multiply(grid.excess, grid.excess, into: .ended)
    multiply(excess, excess, into: .asked)
  }
}
