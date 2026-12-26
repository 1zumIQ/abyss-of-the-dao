import simd

// What the shaders are told. Each struct has the same fields in the same order as its namesake there.

struct Tank {
  var cells: SIMD3<Int32>
  var rows: Int32
  var sprays: Int32
  var time: Float
  var step: Float
  var gravity: Float
  var flip: Float
  var rest: Float
  var middle: Float
  var rim: Float
  var calming: Float
  var cling: Float
  var reach: Float
  var clears: Float
}

struct Air {
  var drops: Float
  var whirls: Float
  var blows: Float
  var body: Float
  var loss: Float
  var whirlFrom: Float
  var whirlTo: Float
  var blow: Float
  var renewal: Float
  var sheds: Float
  var rimSheds: Float
  var cell: Float
}

struct Level {
  var cells: SIMD3<Int32>
  var rows: Int32
  var coarser: SIMD3<Int32>
}

struct Surface {
  var cells: SIMD3<Int32>
  var finer: Int32
  var reach: Float
  var ball: Float
  var whole: Float
  var firstLayer: Int32
  var layers: Int32
}

struct View {
  var size: SIMD2<Int32>
  var samples: Int32
  var scale: Float
  var middle: SIMD2<Float>
  var cell: Float
  var time: Float
  var renewal: Float
  var shutter: Float
  var torn: Float
  var lump: Float
  var hides: Float
  var burstReach: Float
  var burst: SIMD2<Float>
  var burstEdge: Float
  var burstLeft: Float
  var ringFrom: Float
  var ringTo: Float
  var ringBeyond: Float
}

/// Three numbers in twelve bytes, as the shaders keep them in long lists.
struct Packed {
  var x: Float
  var y: Float
  var z: Float
  init(_ v: SIMD3<Float>) { (x, y, z) = (v.x, v.y, v.z) }
  var simd: SIMD3<Float> { SIMD3(x, y, z) }
}
struct PackedShort {
  var x: UInt16
  var y: UInt16
  var z: UInt16
}

struct Ball {
  var at: Packed
  var radius: Float
  var velocity: Packed
  var swells: Float
}

struct Spray {
  var at: Packed
  var fine: Float
  var velocity: Packed
  var life: Float
}
