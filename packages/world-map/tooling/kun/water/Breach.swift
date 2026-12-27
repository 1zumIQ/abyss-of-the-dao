import simd

/// The sea of the leap.
func breach() -> Sea {
  var sea = Sea()
  // The bowl of the ring, behind the Kun and before it. Its water runs round before it turns up into the waves.
  sea.waves.append(
    Wave(
      [[-880, 30], [-430, 150], [130, 150], [620, 60]], [[-860, -120], [-430, -70], [100, -70], [560, -90]], north: 200,
      rolls: 0, life: [1.9, 2.9, 4.2, 5.3], order: -900, seed: 31
    ) {
      $0.lieFlat(); ($0.light, $0.ridge, $0.swells, $0.fades) = (-0.08, 0.4, 26, 0.2)
    })
  sea.waves.append(
    Wave(
      [[600, 40], [380, -60], [60, -80], [-260, 40]], [[640, -160], [380, -270], [20, -280], [-330, -130]], north: -330,
      rolls: 180, life: [1.85, 2.7, 4.2, 5.3], near: true, order: 4, seed: 34
    ) {
      $0.lieFlat(); ($0.light, $0.ridge, $0.swells, $0.fades) = (-0.06, 0.6, 26, 0.2)
    })
  sea.waves.append(
    Wave(
      [[-900, -40], [-600, -190], [-160, -230], [330, -190]],
      [[-900, -230], [-600, -420], [-120, -480], [480, -400]],
      north: -640, rolls: 0, life: [1.9, 2.8, 4.3, 5.5], near: true, order: 6, seed: 33
    ) {
      $0.lieFlat(); ($0.light, $0.ridge, $0.swells, $0.fades) = (-0.08, 0.5, 30, 0.22)
    })
  sea.waves.append(
    Wave(
      [[720, -10], [600, -180], [300, -290], [-60, -290]], [[840, -120], [680, -330], [300, -460], [-160, -450]],
      north: -800, rolls: 180, life: [2.0, 2.9, 4.3, 5.5], near: true, order: 8, seed: 32
    ) {
      $0.lieFlat(); ($0.light, $0.ridge, $0.swells, $0.fades) = (-0.08, 0.6, 30, 0.3)
    })
  // Long swells on it, each with its own light back.
  sea.waves.append(
    Wave(
      [[-900, -130], [-690, -290], [-380, -350], [-60, -330]],
      [[-880, -230], [-640, -400], [-320, -450], [60, -410]],
      north: -900, rolls: 0, life: [2.2, 3.1, 4.5, 5.8], near: true, order: 66, seed: 35
    ) {
      $0.lieFlat(); ($0.light, $0.swells, $0.fades) = (-0.02, 18, 0.3)
    })
  sea.waves.append(
    Wave(
      [[-160, -290], [160, -340], [440, -280], [700, -150]],
      [[-100, -370], [200, -420], [500, -370], [720, -230]],
      north: -620, rolls: 0, life: [2.3, 3.2, 4.5, 5.8], near: true, order: 64, seed: 36
    ) {
      $0.lieFlat(); ($0.light, $0.swells, $0.fades) = (-0.06, 18, 0.45)
    })
  sea.waves.append(
    Wave(
      [[-60, -100], [160, -160], [360, -120], [530, 20]], [[-10, -210], [200, -270], [450, -220], [600, -60]],
      north: -260, rolls: 0, life: [2.2, 3.0, 4.1, 5.2], near: true, order: 10, seed: 37
    ) {
      $0.lieFlat(); ($0.swells, $0.fades) = (14, 0.25)
    })

  // Behind the Kun, to its left: one that rises along its belly, and two before it.
  sea.waves.append(
    Wave(
      [[70, 110], [-95, 180], [-235, 305], [-338, 425]],
      [[-660, -90], [-590, 80], [-500, 235], [-432, 350]],
      north: 20,
      rolls: 180, life: [1.95, 3.05, 3.7, 5.0], order: -260, seed: 5
    ) {
      ($0.radius, $0.claw, $0.claws, $0.gathered, $0.hue) = (52, 70, 13, 0.85, 0.4)
      ($0.light, $0.ridge, $0.merges) = (0.04, 0.7, [0.25, 0.3])
    })
  sea.waves.append(
    Wave(
      [[-430, -110], [-510, 70], [-548, 215], [-598, 302]],
      [[-890, -60], [-805, 50], [-718, 125], [-665, 212]],
      north: -40, rolls: 180, life: [2.1, 3.1, 3.85, 5.1], order: -200, seed: 6
    ) {
      ($0.radius, $0.claw, $0.claws, $0.gathered, $0.merges) = (50, 74, 14, 0.8, [0.45, 0])
    })
  sea.waves.append(
    Wave(
      [[-560, -130], [-680, -50], [-735, 45], [-800, 95]],
      [[-900, -120], [-880, -50], [-850, 0], [-840, 45]],
      north: -120, rolls: 180, life: [2.25, 3.2, 3.95, 5.1], order: -190, seed: 16
    ) {
      ($0.radius, $0.claw, $0.claws, $0.hue, $0.merges) = (28, 44, 9, -0.4, [0.5, 0.1])
    })
  // To its right: tall ones, each before the last.
  sea.waves.append(
    Wave(
      [[-90, -40], [95, 40], [105, 320], [222, 612]],
      [[260, -70], [430, 110], [420, 330], [362, 505]],
      north: -60,
      rolls: 0, life: [1.85, 3.0, 3.75, 5.1], order: -150, seed: 1
    ) {
      ($0.radius, $0.claw, $0.claws, $0.gathered, $0.hue, $0.drops) = (58, 78, 14, 0.8, 0.5, 26)
      $0.merges = [0.15, 0.35]
    })
  sea.waves.append(
    Wave(
      [[-90, -70], [190, -40], [318, 180], [372, 395]],
      [[150, -190], [470, -90], [505, 110], [440, 325]],
      north: -120, rolls: 0, life: [2.0, 3.1, 3.85, 5.15], order: -100, seed: 2
    ) {
      ($0.radius, $0.claw, $0.claws, $0.gathered, $0.drops) = (54, 74, 14, 0.75, 20)
      $0.merges = [0.3, 0.4]
    })
  sea.waves.append(
    Wave(
      [[40, -190], [320, -172], [466, 0], [512, 146]],
      [[140, -270], [440, -258], [580, -96], [568, 92]],
      north: -420,
      rolls: 0, life: [2.15, 3.2, 3.95, 5.2], near: true, order: 9, seed: 3
    ) {
      ($0.radius, $0.claw, $0.claws, $0.gathered, $0.hue) = (46, 70, 13, 0.8, 0)
      $0.merges = [0.30, 0.25]
    })

  // Before it: one that covers where its far fin comes out of the sea, and one that leans over its tail.
  // The water that clings to its flank and climbs up it in a tongue.
  sea.waves.append(
    Wave(
      [[-90, -30], [66, 60], [92, 250], [-24, 480]],
      [[60, -170], [250, 10], [250, 250], [70, 500]],
      north: -150, rolls: 180, life: [2.00, 3.05, 3.6, 4.7], near: true, order: 3, seed: 41
    ) {
      ($0.over, $0.radius, $0.foam, $0.claws, $0.claw, $0.drops) = (24, 26, 0.86, 9, 52, 0)
      ($0.gathered, $0.light, $0.merges) = (0.30, 0.04, [0, 0.5])
    })
  sea.waves.append(
    Wave(
      [[-40, -80], [100, 50], [205, 138], [306, 204]], [[470, -150], [462, -20], [440, 80], [386, 140]], north: -150,
      rolls: 0, life: [1.80, 2.50, 2.65, 3.45], near: true, order: 5, seed: 17
    ) {
      ($0.radius, $0.claw, $0.claws, $0.hue, $0.drops) = (38, 56, 10, -0.2, 10)
    })
  // The sea heaps up at its foot, or it would hang there like a curtain.
  sea.waves.append(
    Wave(
      [[650, 0], [530, -140], [270, -184], [-90, -146]],
      [[664, -20], [608, -256], [280, -306], [-104, -164]],
      north: -300, rolls: 180, life: [1.70, 2.20, 3.0, 4.2], near: true, order: 5.5, seed: 38
    ) {
      $0.lieFlat(); ($0.light, $0.swells, $0.fades) = (-0.03, 16, 0.25)
    })
  sea.waves.append(
    Wave(
      [[-430, 30], [-250, 185], [-110, 188], [20, 140]],
      [[-470, -150], [-260, -90], [-80, -100], [80, -50]],
      north: -230,
      rolls: 180, life: [2.25, 3.05, 3.7, 4.9], near: true, order: 12, seed: 15
    ) {
      ($0.over, $0.radius, $0.claws, $0.claw, $0.gathered, $0.hue) = (110, 26, 8, 44, 1, 0.3)
      $0.merges = [0.1, 0.4]
    })
  // The great hook, and the bands that run into it from the left.
  sea.waves.append(
    Wave(
      [[-560, -110], [-520, -150], [-470, -140], [-425, -98]],
      [[-660, -190], [-560, -235], [-480, -220], [-400, -140]], north: -380, rolls: 180, life: [2.3, 3.1, 3.7, 4.8],
      near: true, order: 25, seed: 18
    ) {
      ($0.over, $0.radius, $0.claws, $0.claw, $0.drops) = (120, 20, 6, 34, 4)
    })
  sea.waves.append(
    Wave(
      [[-900, -70], [-640, -165], [-430, -150], [-315, -20]],
      [[-900, -170], [-660, -262], [-390, -262], [-250, -40]],
      north: -430, rolls: 170, life: [2.2, 3.1, 3.9, 5.2],
      near: true, order: 30, seed: 12
    ) {
      ($0.over, $0.radius, $0.foam, $0.claws, $0.claw, $0.gathered, $0.hue) = (40, 30, 0.90, 5, 40, 0.8, 0.4)
    })
  sea.waves.append(
    Wave(
      [[520, -235], [170, -175], [-30, 0], [-140, 104]],
      [[360, -340], [20, -280], [-165, -110], [-232, 20]],
      north: -420, rolls: 180, life: [2.1, 3.15, 3.9, 5.3], near: true, order: 40, seed: 4
    ) {
      ($0.radius, $0.claw, $0.claws, $0.gathered, $0.drops) = (66, 84, 14, 0.8, 24)
    })
  // The low ones in front.
  sea.waves.append(
    Wave(
      [[760, -190], [460, -290], [120, -330], [-140, -230]], [[620, -400], [280, -440], [20, -420], [-150, -310]],
      north: -560, rolls: 180, life: [2.3, 3.2, 4.1, 5.6], near: true, order: 60, seed: 19
    ) {
      ($0.over, $0.radius, $0.foam, $0.claws, $0.claw, $0.light) = (70, 28, 0.88, 5, 38, -0.02)
    })
  sea.waves.append(
    Wave(
      [[-900, -210], [-700, -300], [-500, -330], [-330, -275]],
      [[-840, -350], [-650, -430], [-460, -430], [-290, -340]], north: -680, rolls: 180, life: [2.35, 3.2, 4.2, 5.6],
      near: true, order: 70, seed: 14
    ) {
      ($0.over, $0.radius, $0.foam, $0.claws, $0.claw) = (40, 20, 0.90, 3, 30)
    })
  sea.waves.append(
    Wave(
      [[300, -330], [60, -330], [-130, -300], [-262, -262]],
      [[220, -440], [-20, -450], [-200, -410], [-330, -330]],
      north: -640, rolls: 180, life: [2.3, 3.25, 4.1, 5.5], near: true, order: 80, seed: 10
    ) {
      ($0.over, $0.radius, $0.claws, $0.claw, $0.hue) = (140, 38, 9, 52, 0.4)
    })

  // It breaks through a small crown of its own, which opens before the great ring rises behind it.
  let first = Crown(
    middle: [-112, -16], radius: 262, begins: 0.30, life: [1.26, 1.92, 2.08, 2.85], scale: 0.52, thrown: 90)
  sea.waves += first.low(high: 235, seed: 200)
  // And its flukes tear a last piece of the sea up with them.
  let last = Crown(
    middle: [130, -30], radius: 165, begins: 0.55, life: [3.95, 4.5, 4.64, 5.35], scale: 0.42, thrown: 60)
  sea.waves += last.low(high: 165, seed: 240, order: 100)

  sea.throwDrops()

  // What the small crown leaves behind, and when all has fallen, what runs away over the sea.
  sea.swells += swells(
    round: [-110, -30], from: 300, to: 760, pieces: 8, life: [1.75, 2.2, 2.4, 3.3], light: -0.02, order: -890, seed: 280
  )
  for (ring, begins) in [Float(4.0), 4.5, 5.05].enumerated() {
    sea.swells += swells(
      round: [0, -170], from: 470 - 60 * Float(ring), to: 1130 - 170 * Float(ring), pieces: 7,
      life: [begins, begins + 0.7, begins + 1.0, begins + 2.3],
      light: -0.01 - 0.02 * Float(ring), order: -880 + Float(ring * 10), seed: Float(300 + ring * 60))
  }
  sea.wakes = [
    // Thin lines run out from the ring into the dark sea.
    Wake(
      middle: [-20, -300], reach: [600, 940, 680, 1140], life: [2.2, 3.2, 4.9], many: 0.10, order: -842, seed: 90),
    Wake(middle: [0, -190], reach: [120, 640, 300, 1050], life: [3.6, 4.9, 7.2], many: 0.13, order: -840, seed: 91),
  ]
  sea.rings = [
    Sea.Circle(middle: [-140, 0], at: 1.22, strong: 0.8, fast: 420),
    Sea.Circle(middle: [-120, -20], at: 1.62, strong: 1.0, fast: 560),
    Sea.Circle(middle: [-40, -160], at: 2.7, strong: 1.0, fast: 620),
    Sea.Circle(middle: [0, -200], at: 4.3, strong: 1.0, fast: 640),
    Sea.Circle(middle: [0, -160], at: 5.0, strong: 0.8, fast: 560),
  ]
  sea.crowns = [first, last]
  sea.darks = [
    Sea.Depth(middle: [-90, -90], life: [1.22, 2.1, 4.6], reach: [330, 900], strong: 0.85),
    Sea.Depth(middle: [-20, -240], life: [3.4, 4.6, 7.0], reach: [640, 1050], strong: 0.75),
  ]
  sea.mists = [
    Sea.Mist(
      middle: [-560, 90], wide: [520, 210], life: [2.2, 3.1, 5.4], strong: 0.55, light: 0.50, drifts: [-34, 14],
      before: -950),
    Sea.Mist(
      middle: [430, 150], wide: [560, 250], life: [2.2, 3.1, 5.4], strong: 0.60, light: 0.50, drifts: [34, 16],
      before: -950),
    Sea.Mist(
      middle: [-660, -30], wide: [420, 150], life: [2.5, 3.4, 5.7], strong: 0.45, light: 0.56, drifts: [-34, 10],
      before: -265),
    Sea.Mist(
      middle: [600, 20], wide: [440, 160], life: [2.5, 3.4, 5.7], strong: 0.45, light: 0.56, drifts: [34, 10],
      before: -155),
  ]
  return sea
}
