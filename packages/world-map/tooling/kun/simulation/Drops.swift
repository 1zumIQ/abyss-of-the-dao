import Foundation
import simd

/// Records a fair share of the drops that the water sheds, each with its birth and its end. `drops.py` chooses those
/// that the map draws by itself, sharp at every zoom.
final class Drops {
  private struct Drop {
    var slot: Int
    var born: Float
    var gone: Float?
    var at: SIMD3<Float>
    var velocity: SIMD3<Float>
    var fine: Float
  }
  private var drops: [Drop] = []
  /// Those of them that are still in the air.
  private var flying: [Int] = []
  private var seen: UInt32 = 0
  private let share: UInt32

  init(share: Float) { self.share = UInt32(Double(share) * Double(UInt32.max)) }

  /// The same for the same number, and evenly spread.
  private static func scattered(_ number: UInt32) -> UInt32 {
    var hash = number &* 2_654_435_761
    hash ^= hash >> 15
    hash = hash &* 2_246_822_519
    hash ^= hash >> 13
    hash = hash &* 3_266_489_917
    return hash ^ (hash >> 16)
  }

  /// Looks after each step for drops that have come and drops that are gone.
  func follow(_ sea: Sea) {
    let spray = sea.spray.elements(of: Spray.self)
    let shed = sea.shedSoFar.elements(of: UInt32.self)[0]
    flying.removeAll { index in
      guard spray[drops[index].slot].life <= 0 else { return false }
      drops[index].gone = sea.time
      return true
    }
    for number in seen..<max(seen, shed) where Self.scattered(number) < share {
      let slot = Int(number) % spray.count
      let drop = spray[slot]
      guard drop.life > 0 else { continue }
      flying.append(drops.count)
      drops.append(
        Drop(slot: slot, born: sea.time, at: drop.at.simd, velocity: drop.velocity.simd, fine: drop.fine))
    }
    seen = shed
  }

  /// Nine numbers for each: birth, end, place and velocity in map units from where the Kun crosses the water (to the
  /// east, up and towards the viewer), and how fine it is.
  func write(_ sea: Sea) throws {
    let from = SIMD3(0.5 * Float(sea.cells.x), sea.rest, sea.tank.middle)
    let east = SIMD3(sea.film.middle.x, 0, 0)
    let rows = drops.flatMap { drop -> [Float] in
      let (at, way) = ((drop.at - from) * sea.cell + east, drop.velocity * sea.cell)
      return [drop.born, min(drop.gone ?? .infinity, sea.time), at.x, at.y, at.z, way.x, way.y, way.z, drop.fine]
    }
    try rows.withUnsafeBytes { Data($0) }.write(to: sea.workshop.file("drops.f32"))
    print("\(drops.count) drops recorded")
  }
}
