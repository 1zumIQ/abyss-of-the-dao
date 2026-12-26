import Foundation

let USAGE = """
  sea bake FILM [CHANGES ...]                 works out a film and paints it, picture after picture
  sea keep FILM SECONDS ... [CHANGES ...]     works it out up to the last of these moments and keeps them, 0.9 GB each
  sea paint FILM SECONDS ... [CHANGES ...]    paints kept moments, in a second or two each

  FILM is breach or dive, SECONDS count from the press, and CHANGES are laid over the settings of the film, such as
  '{"look": {"mist": 0.1}}'. Everything goes to .daoyuan/world-map/kun/FILM.
  """

/// Works out one picture after the other and says now and then how it goes.
func run(_ sea: Sea, pictures: Int, eachStep: () -> Void = {}, each: (Int) throws -> Void) rethrows {
  let begun = Date()
  for picture in 1...pictures {
    for _ in 0..<sea.settings.water.steps {
      sea.advance()
      eachStep()
    }
    try each(picture)
    if picture % 15 == 0 || picture == pictures {
      print(String(format: "%5.2f s, picture %d of %d: ", sea.time, picture, pictures) + sea.report)
    }
  }
  print("done in \(Int(Date().timeIntervalSince(begun))) seconds")
}

func bake(_ sea: Sea) throws {
  let painter = try Painter(sea)
  let drops = Drops(share: sea.settings.spray.recorded)
  let ahead = Int(((sea.film.begins - sea.settings.starts) * sea.pace).rounded())
  try run(sea, pictures: ahead + sea.film.frames, eachStep: { drops.follow(sea) }) { picture in
    painter.paint()
    try painter.write(String(format: "pictures/%04d", picture))
  }
  try drops.write(sea)
}

func keep(_ sea: Sea, _ moments: [Float]) throws {
  let last = Int(((moments.max()! - sea.settings.starts) * sea.pace).rounded())
  try run(sea, pictures: last) { _ in
    if let moment = moments.first(where: { abs($0 - sea.time) < 0.5 / sea.pace }) { try sea.keep(moment) }
  }
}

func paint(_ sea: Sea, _ moments: [Float]) throws {
  let painter = try Painter(sea)
  for moment in moments {
    try sea.restore(moment)
    painter.paint()
    let name = String(format: "previews/%05.2f", moment)
    try painter.write(name)
    let picture = sea.workshop.file(name + ".png")
    try painter.preview(picture)
    print(picture.path)
  }
}

setvbuf(stdout, nil, _IOLBF, 0)
let words = CommandLine.arguments.dropFirst()
let moments = words.dropFirst(2).compactMap { Float($0) }
guard words.count >= 2, let task = words.first,
  task == "bake" || (["keep", "paint"].contains(task) && !moments.isEmpty)
else {
  print(USAGE)
  exit(64)
}
do {
  let workshop = Workshop(film: words[words.startIndex + 1])
  let settings = try Settings.read(film: workshop.film, changes: words.dropFirst(2).filter { $0.hasPrefix("{") })
  let leap = try JSONDecoder().decode(Leap.self, from: Data(contentsOf: Workshop.made.appending(path: "leap.json")))
  let shaders = ["tank", "liquid", "pressure", "spray", "matter", "picture"]
  let gpu = try Gpu(shaders: shaders.map { Workshop.sources.appending(path: "shaders/\($0).metal") })
  let sea = try Sea(gpu, settings, leap, workshop)
  switch task {
  case "bake": try bake(sea)
  case "keep": try keep(sea, moments)
  default: try paint(sea, moments)
  }
} catch {
  print(error)
  exit(1)
}
