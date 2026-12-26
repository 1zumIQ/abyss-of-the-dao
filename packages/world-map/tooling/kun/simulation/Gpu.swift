import Foundation
import Metal

/// What a kernel is given, in the order in which it names its buffers.
enum Argument {
  case buffer(MTLBuffer, offset: Int)
  case bytes([UInt8])

  static func b(_ buffer: MTLBuffer, offset: Int = 0) -> Argument { .buffer(buffer, offset: offset) }
  static func v<Value>(_ value: Value) -> Argument {
    var bytes = [UInt8](repeating: 0, count: MemoryLayout<Value>.stride)
    withUnsafeBytes(of: value) { bytes.replaceSubrange(0..<$0.count, with: $0) }
    return .bytes(bytes)
  }
}

typealias Extent = (Int, Int, Int)

/// The graphics card, its kernels, and the work for it, which is handed over in pieces.
final class Gpu {
  let device: MTLDevice
  private let queue: MTLCommandQueue
  private let library: MTLLibrary
  private var pipelines: [String: MTLComputePipelineState] = [:]
  private var open: (buffer: MTLCommandBuffer, encoder: MTLComputeCommandEncoder)?

  /// Compiles these files as one.
  init(shaders: [URL]) throws {
    guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue() else {
      throw Failure("There is no graphics card")
    }
    let options = MTLCompileOptions()
    options.mathMode = .fast
    let source = try shaders.map { try String(contentsOf: $0, encoding: .utf8) }.joined(separator: "\n")
    (self.device, self.queue) = (device, queue)
    library = try device.makeLibrary(source: source, options: options)
  }

  func buffer<Element>(_ count: Int, of _: Element.Type) -> MTLBuffer {
    device.makeBuffer(length: max(16, count * MemoryLayout<Element>.stride), options: .storageModeShared)!
  }

  func texture(_ size: Extent, _ format: MTLPixelFormat) -> MTLTexture {
    let shape = MTLTextureDescriptor()
    shape.textureType = size.2 > 1 ? .type3D : .type2D
    shape.pixelFormat = format
    (shape.width, shape.height, shape.depth) = size
    shape.usage = [.shaderRead, .shaderWrite]
    shape.storageMode = .private
    return device.makeTexture(descriptor: shape)!
  }

  private func pipeline(_ kernel: String) -> MTLComputePipelineState {
    if let made = pipelines[kernel] { return made }
    guard let function = library.makeFunction(name: kernel) else { fatalError("There is no kernel \(kernel)") }
    let made = try! device.makeComputePipelineState(function: function)
    pipelines[kernel] = made
    return made
  }

  func run(_ kernel: String, _ size: Extent, _ arguments: [Argument], _ textures: [MTLTexture] = []) {
    guard size.0 > 0, size.1 > 0, size.2 > 0 else { return }
    if open == nil {
      let buffer = queue.makeCommandBuffer()!
      open = (buffer, buffer.makeComputeCommandEncoder()!)
    }
    let encoder = open!.encoder
    let pipeline = pipeline(kernel)
    encoder.setComputePipelineState(pipeline)
    for (index, argument) in arguments.enumerated() {
      switch argument {
      case .buffer(let buffer, let offset): encoder.setBuffer(buffer, offset: offset, index: index)
      case .bytes(let bytes): encoder.setBytes(bytes, length: bytes.count, index: index)
      }
    }
    for (index, texture) in textures.enumerated() { encoder.setTexture(texture, index: index) }
    let (width, most) = (pipeline.threadExecutionWidth, pipeline.maxTotalThreadsPerThreadgroup)
    let isList = size.1 == 1 && size.2 == 1
    encoder.dispatchThreads(
      MTLSize(width: size.0, height: size.1, depth: size.2),
      threadsPerThreadgroup: isList
        ? MTLSize(width: min(most, 256), height: 1, depth: 1)
        : MTLSize(width: width, height: max(1, min(8, most / width)), depth: 1))
  }
  func run(_ kernel: String, _ count: Int, _ arguments: [Argument], _ textures: [MTLTexture] = []) {
    run(kernel, (count, 1, 1), arguments, textures)
  }

  func fill(_ buffer: MTLBuffer, _ count: Int, with value: Float) { run("fillFloats", count, [.b(buffer), .v(value)]) }
  func fill(_ buffer: MTLBuffer, _ count: Int, with value: UInt32) { run("fillWords", count, [.b(buffer), .v(value)]) }

  /// Hands over what there is to do and waits until it is done.
  func finish() {
    guard let (buffer, encoder) = open else { return }
    open = nil
    encoder.endEncoding()
    buffer.commit()
    buffer.waitUntilCompleted()
    if let error = buffer.error { fatalError("The graphics card gave up: \(error)") }
  }
}

extension MTLBuffer {
  /// What the buffer holds, for the processor to read and write.
  func elements<Element>(of _: Element.Type = Element.self) -> UnsafeMutableBufferPointer<Element> {
    let count = length / MemoryLayout<Element>.stride
    return UnsafeMutableBufferPointer(start: contents().bindMemory(to: Element.self, capacity: count), count: count)
  }
}

struct Failure: Error, CustomStringConvertible {
  let description: String
  init(_ description: String) { self.description = description }
}
