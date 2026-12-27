import simd

/// The sea of the dive.
func dive() -> Sea {
  let middle: SIMD2<Float> = [-50, 220]
  var sea = Sea()
  let crown = Crown(middle: middle, radius: 720, begins: 0.44, life: [9.66, 10.95, 11.35, 12.55], cradled: [16, -10])
  // The far side, seen from within: one high wall, out of whose rim tongues of unlike length break away.
  sea.waves.append(crown.wall(208, 84, high: (250, 510), out: 120, twist: 11, late: 0, order: -700, seed: 60))
  sea.waves.append(crown.wall(-32, 97, high: (230, 480), out: 110, twist: -11, late: 0.05, order: -690, seed: 61))
  sea.waves.append(
    crown.tongue(
      [[-30, 440], [-105, 680], [-225, 910], [-430, 1056]], [[-330, 440], [-330, 660], [-350, 850], [-420, 950]],
      north: 1010, rolls: 180, late: 0.04, order: -480, seed: 4
    ) {
      ($0.radius, $0.claw, $0.claws, $0.gathered, $0.hue, $0.over) = (84, 108, 15, 0.8, 0.3, 140)
      $0.merges = [0.42, 0.35]
    })
  sea.waves.append(
    crown.tongue(
      [[-70, 430], [-125, 620], [-112, 850], [-30, 1010]], [[110, 440], [60, 620], [40, 790], [52, 930]],
      north: 1010, rolls: 0, late: 0.08, order: -470, seed: 3
    ) {
      ($0.radius, $0.claw, $0.gathered, $0.hue) = (72, 96, 0.85, 0.5)
      $0.merges = [0.48, 0.40]
    })
  sea.waves.append(
    crown.tongue(
      [[-430, 430], [-480, 690], [-650, 890], [-880, 936]], [[-660, 470], [-630, 660], [-700, 780], [-800, 830]],
      north: 860, rolls: 180, late: 0, order: -460, seed: 1
    ) {
      ($0.radius, $0.claw, $0.claws, $0.over, $0.gathered, $0.drops) = (190, 118, 16, 98, 0.30, 34)
      $0.merges = [0.35, 0.10]
    })
  sea.waves.append(
    crown.tongue(
      [[200, 430], [180, 610], [220, 790], [318, 872]], [[400, 430], [385, 590], [380, 710], [404, 790]],
      north: 960, rolls: 0, late: 0.12, order: -450, seed: 5
    ) {
      ($0.radius, $0.claw, $0.claws, $0.gathered) = (46, 92, 13, 0.7)
      $0.merges = [0.62, 0.50]
    })
  sea.waves.append(
    crown.tongue(
      [[370, 410], [400, 570], [500, 690], [630, 740]], [[570, 400], [550, 520], [580, 610], [650, 676]],
      north: 840, rolls: 0, late: 0.07, order: -430, seed: 6
    ) {
      ($0.radius, $0.claw, $0.claws, $0.gathered, $0.over) = (58, 96, 14, 0.65, 120)
      $0.merges = [0.52, 0.40]
    })
  sea.waves.append(
    crown.tongue(
      [[590, 330], [640, 420], [700, 470], [785, 500]], [[690, 250], [715, 340], [760, 400], [815, 445]],
      north: 600, rolls: -4, late: 0.10, order: -400, seed: 7
    ) {
      ($0.radius, $0.claw, $0.gathered, $0.over) = (40, 84, 0.8, 120)
      $0.merges = [0.35, 0.20]
    })
  sea.waves.append(
    crown.tongue(
      [[470, 60], [610, 130], [676, 240], [742, 322]], [[620, -20], [700, 60], [726, 160], [780, 262]],
      north: 260, rolls: -6, late: 0.12, order: -300, seed: 21
    ) {
      ($0.radius, $0.claw, $0.gathered) = (38, 78, 0.75)
    })
  sea.waves.append(
    crown.tongue(
      [[-450, 370], [-590, 520], [-680, 680], [-790, 742]], [[-690, 330], [-740, 460], [-800, 570], [-866, 636]],
      north: 560, rolls: 184, late: 0.06, order: -350, seed: 8
    ) {
      ($0.radius, $0.claw, $0.claws, $0.foam, $0.over, $0.drops) = (74, 104, 18, 0.56, 120, 30)
      $0.merges = [0.30, 0.05]
    })
  // Its near side, seen from without. It is lowest before the Kun, and its water runs round before it turns up.
  sea.waves.append(crown.wall(192, 264, high: (240, 320), out: 130, twist: -34, late: 0.02, order: 20, seed: 62))
  sea.waves.append(
    crown.wall(248, 318, high: (350, 300), out: 110, twist: -30, late: 0.06, order: 24, seed: 63) { $0.claws = 22 })
  sea.waves.append(
    crown.wall(-10, -60, high: (380, 310), out: 150, twist: 26, late: 0.04, order: 22, seed: 64) { $0.claws = 18 })
  sea.waves.append(
    crown.tongue(
      [[60, -40], [-230, 60], [-390, 240], [-540, 352]], [[220, -290], [-330, -236], [-600, 40], [-740, 262]],
      north: -160, rolls: 186, late: 0.03, near: true, order: 30, seed: 10
    ) {
      ($0.radius, $0.claw, $0.claws, $0.foam, $0.over, $0.drops) = (92, 112, 20, 0.70, 125, 30)
    })
  sea.waves.append(
    crown.tongue(
      [[-40, 0], [320, -24], [560, 40], [748, 142]], [[-120, -280], [310, -236], [540, -80], [690, 40]], north: -260,
      rolls: -8, late: 0.06, near: true, order: 28, seed: 11
    ) {
      ($0.radius, $0.claw, $0.claws, $0.over, $0.drops) = (60, 96, 15, 120, 24)
    })
  sea.waves.append(
    crown.tongue(
      [[520, -110], [390, -40], [210, 14], [26, 10]], [[110, -286], [130, -200], [112, -100], [36, -46]], north: -560,
      rolls: 190, late: 0.08, near: true, order: 40, seed: 18
    ) {
      ($0.radius, $0.claw, $0.claws, $0.gathered) = (56, 92, 14, 0.9)
    })
  // Low swells at its foot.
  func low(_ late: Float) -> (inout Wave) -> Void {
    {
      $0.life = [9.9 + late, 11.0 + late, 11.5 + late, 12.9 + late]
      $0.lieFlat()
      ($0.light, $0.swells, $0.fades, $0.origin, $0.begins) = (-0.03, 16, 0.3, middle, 0.3)
    }
  }
  sea.waves.append(
    Wave(
      [[-790, 90], [-660, -110], [-380, -236], [20, -262]], [[-830, 0], [-660, -200], [-330, -320], [110, -330]],
      north: -560, rolls: 0, near: true, order: 660, seed: 12, low(0)))
  sea.waves.append(
    Wave(
      [[720, 90], [590, -90], [330, -216], [-50, -262]], [[770, 10], [600, -170], [310, -300], [-100, -330]],
      north: -560, rolls: 180, near: true, order: 662, seed: 13, low(0.05)))
  sea.waves.append(
    Wave(
      [[-560, -190], [-330, -290], [-40, -330], [300, -290]],
      [[-520, -260], [-280, -350], [10, -384], [360, -330]], north: -640, rolls: 0, near: true, order: 664, seed: 20,
      low(0.1)))
  // Where it goes in, a small one opens first.
  let first = Crown(
    middle: [22, -6], radius: 330, begins: 0.34, life: [9.50, 9.98, 10.12, 10.9], scale: 0.5, thrown: 60)
  sea.waves += first.low(high: 190, seed: 200)

  // When the crown has broken, the sea shoots up where the Kun went down. Its water comes racing over the sea, sweeps
  // up through one trunk and breaks away from it in hooks, the highest one last. It is drawn a good deal larger than it
  // is.
  func drawn(_ points: [Seen]) -> [Seen] { points.map { SIMD2(-14, 24) + ($0 - SIMD2(300, -380)) * 0.56 } }
  func rises(
    _ outer: [Seen], _ inner: [Seen], rolls: Float, late: Float, order: Float, seed: Float,
    _ change: (inout Wave) -> Void = { _ in }
  ) -> Wave {
    var wave = Wave(
      drawn(outer), drawn(inner), north: 40 - order, rolls: rolls,
      life: [11.95 + late, 12.9 + late, 13.2 + late * 0.8, 14.4 + late * 0.4], order: order, seed: seed)
    (wave.gathers, wave.thrown, wave.bulge, wave.fades, wave.drops) = (20, 130, 30, 0.16, 18)
    change(&wave)
    return wave
  }
  sea.waves.append(
    rises(
      [[600, -350], [500, 240], [452, 800], [400, 1110]], [[-440, -330], [10, 80], [170, 660], [186, 980]], rolls: 180,
      late: 0.22, order: 100, seed: 50
    ) {
      ($0.radius, $0.claw, $0.claws, $0.hue, $0.drops, $0.beak) = (112, 140, 15, 0.2, 34, 0.45)
      // The highest takes the longest to rise, and comes out from behind the others when it has its form.
      ($0.life.x, $0.life.y, $0.life.z) = (12.24, 13.36, 13.44)
    })
  sea.waves.append(
    rises(
      [[-600, -330], [40, 40], [330, 560], [600, 850]], [[330, -340], [450, 190], [540, 500], [650, 700]], rolls: 0,
      late: 0.14, order: 106, seed: 51
    ) {
      ($0.radius, $0.claw, $0.claws, $0.hue, $0.drops) = (86, 122, 13, -0.2, 26)
    })
  sea.waves.append(
    rises(
      [[500, -340], [260, 10], [110, 350], [-46, 540]], [[-170, -330], [-60, -10], [-24, 230], [-52, 404]], rolls: 180,
      late: 0.07, order: 112, seed: 52
    ) {
      ($0.radius, $0.claw, $0.claws, $0.drops) = (72, 108, 13, 24)
    })
  sea.waves.append(
    rises(
      [[60, -350], [350, -150], [510, 110], [640, 236]], [[760, -330], [630, -120], [596, 20], [644, 112]], rolls: 0,
      late: 0.0, order: 118, seed: 53
    ) {
      ($0.radius, $0.claw, $0.hue) = (54, 90, 0.3)
    })
  // Low waves run together at its foot.
  sea.waves.append(
    rises(
      [[260, -350], [-60, -300], [-280, -230], [-420, -170]],
      [[-60, -400], [-330, -370], [-430, -320], [-470, -250]], rolls: 180, late: -0.02, order: 130, seed: 55
    ) {
      ($0.radius, $0.claw, $0.claws, $0.drops) = (30, 60, 8, 8)
    })
  sea.waves.append(
    rises(
      [[330, -350], [560, -320], [700, -240], [800, -150]], [[520, -410], [700, -380], [800, -320], [850, -230]],
      rolls: 0, late: 0.04, order: 134, seed: 56
    ) {
      ($0.radius, $0.claw, $0.claws, $0.hue, $0.drops) = (30, 60, 8, 0.3, 8)
    })
  sea.waves.append(
    rises(
      [[1120, -270], [760, -430], [390, -440], [180, -336]], [[980, -420], [600, -540], [280, -540], [90, -430]],
      rolls: 180, late: 0.02, order: 150, seed: 57
    ) {
      ($0.over, $0.radius, $0.claw, $0.claws, $0.drops) = (120, 34, 62, 8, 6)
    })
  sea.waves.append(
    rises(
      [[-900, -250], [-600, -410], [-340, -450], [-180, -370]],
      [[-820, -390], [-520, -530], [-270, -540], [-120, -450]], rolls: 0, late: 0.06, order: 146, seed: 58
    ) {
      ($0.over, $0.radius, $0.claw, $0.claws, $0.hue, $0.drops) = (110, 30, 56, 7, 0.3, 6)
    })
  for (index, line) in [
    (
      [[-1010, -170], [-620, -330], [-140, -410], [330, -420]],
      [[-990, -290], [-600, -480], [-120, -580], [340, -590]], 0
    ),
    (
      [[1230, -170], [860, -330], [470, -410], [60, -430]], [[1210, -290], [850, -480], [450, -580], [20, -600]], 180
    ),
  ].enumerated() as EnumeratedSequence<[([Seen], [Seen], Float)]> {
    sea.waves.append(
      rises(line.0, line.1, rolls: line.2, late: -0.05, order: 96 + Float(index), seed: 59 + Float(index)) {
        $0.lieFlat(); ($0.light, $0.swells, $0.fades) = (-0.04, 16, 0.3)
      })
  }

  sea.throwDrops()

  // Where the crown sinks, swells run on, and later those of the column.
  for (ring, begins) in [Float(11.75), 12.3].enumerated() {
    sea.swells += swells(
      round: middle, from: 830 - 90 * Float(ring), to: 1330 - 190 * Float(ring), pieces: 8,
      life: [begins, begins + 0.6, begins + 0.9, begins + 2.3],
      light: -0.01 - 0.02 * Float(ring), order: -880 + Float(ring * 10), seed: Float(300 + ring * 60))
  }
  for (ring, begins) in [Float(13.6), 14.15, 14.75].enumerated() {
    sea.swells += swells(
      round: [-12, 20], from: 360 - 40 * Float(ring), to: 1010 - 170 * Float(ring), pieces: 7,
      life: [begins, begins + 0.6, begins + 0.8, begins + 2.0],
      light: -0.02 - 0.02 * Float(ring), order: -830 + Float(ring * 10), seed: Float(700 + ring * 60))
  }
  sea.wakes = [
    Wake(middle: middle, reach: [500, 900, 620, 1250], life: [11.7, 12.6, 14.6], many: 0.11, order: -845, seed: 92),
    Wake(middle: [-12, 20], reach: [60, 560, 220, 950], life: [13.3, 14.4, 16.7], many: 0.12, order: -780, seed: 93),
  ]
  sea.rings = [
    Sea.Circle(middle: [0, 0], at: 9.58, strong: 0.9, fast: 560),
    Sea.Circle(middle: [-40, 100], at: 10.2, strong: 0.9, fast: 720),
    Sea.Circle(middle: [-40, 160], at: 11.6, strong: 1.0, fast: 900),
    Sea.Circle(middle: [-10, 40], at: 12.6, strong: 0.9, fast: 700),
    Sea.Circle(middle: [-10, 40], at: 14.0, strong: 1.0, fast: 720),
  ]
  sea.crowns = [crown, first]
  sea.darks = [
    Sea.Depth(middle: [-20, 90], life: [9.48, 10.4, 12.9], reach: [430, 1080], strong: 0.85),
    Sea.Depth(middle: [-20, 40], life: [12.0, 13.4, 16.6], reach: [600, 980], strong: 0.75),
  ]
  sea.mists = [
    Sea.Mist(
      middle: [-640, 420], wide: [560, 300], life: [10.0, 11.0, 13.2], strong: 0.50, light: 0.50, drifts: [-30, 16],
      before: -950),
    Sea.Mist(
      middle: [520, 380], wide: [520, 280], life: [10.0, 11.0, 13.2], strong: 0.50, light: 0.50, drifts: [30, 16],
      before: -950),
    Sea.Mist(
      middle: [-20, 150], wide: [560, 220], life: [12.1, 13.0, 15.2], strong: 0.55, light: 0.52, drifts: [0, 18],
      before: 90),
  ]
  return sea
}
