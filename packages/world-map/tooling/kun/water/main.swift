import Foundation
import simd

let USAGE = """
  water bake FILM [FROM TO]     draws the pictures of a film and writes them down as its sheets
  water look FILM SECONDS ...   draws these moments, so many seconds after the press, to look at them

  FILM is breach or dive. Everything goes to .daoyuan/world-map/kun/FILM.
  """
/// The water on a sheet of the film. It is drawn twice as fine.
let (SIZE, FINER) = (SIMD2(2080, 1504), 2)

func run(_ task: String, _ name: String, _ words: ArraySlice<String>) throws {
  let begun = Date(), film = try Leap.told.film(name), sea = name == "breach" ? breach() : dive()
  let shaders = ["common", "strands", "sheets", "foam", "surface", "finish", "pack"]
  let sources = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
  let gpu = try Gpu(shaders: shaders.map { sources.appending(path: "shaders/\($0).metal") })
  let artist = try Artist(gpu, film: film, size: SIZE, finer: FINER)
  if task == "bake" {
    let folder = try film.folder("sheets"), ends = words.compactMap { Int($0) }, packer = Packer(artist, of: sea)
    for picture in ends.count == 2 ? ends[0]..<ends[1] : 0..<film.frames {
      try autoreleasepool {
        try packer.sheet(picture).write(to: folder.appending(path: String(format: "%04d", picture)))
      }
    }
  } else {
    let folder = try film.folder("looks"), paper = artist.paper()
    for seconds in words.compactMap({ Float($0) }) {
      artist.draw(sea, at: seconds, on: paper)
      let file = folder.appending(path: String(format: "%.2f.png", seconds))
      try write(file, paper, of: SIZE, on: artist.ground)
      print(file.path)
    }
  }
  print("done in \(Int(Date().timeIntervalSince(begun))) seconds")
}

setvbuf(stdout, nil, _IOLBF, 0)
let words = CommandLine.arguments.dropFirst()
guard words.count >= 2, let task = words.first, ["bake", "look"].contains(task) else {
  print(USAGE)
  exit(64)
}
do {
  try run(task, words[words.startIndex + 1], words.dropFirst(2))
} catch {
  print(error)
  exit(1)
}
