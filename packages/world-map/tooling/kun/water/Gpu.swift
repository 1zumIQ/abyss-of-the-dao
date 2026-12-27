import Foundation
import Metal

struct Failure: Error, CustomStringConvertible {
  let description: String
  init(_ description: String) { self.description = description }
}

/// The graphics card and the programs on it.
final class Gpu {
  let device: MTLDevice
  let queue: MTLCommandQueue
  private let library: MTLLibrary
  private var kernels: [String: MTLComputePipelineState] = [:]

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

  func texture(_ size: SIMD2<Int>, _ format: MTLPixelFormat = .rgba16Float) -> MTLTexture {
    let shape = MTLTextureDescriptor.texture2DDescriptor(
      pixelFormat: format, width: size.x, height: size.y, mipmapped: false)
    shape.usage = format == .depth32Float ? [.renderTarget, .shaderRead] : [.renderTarget, .shaderRead, .shaderWrite]
    shape.storageMode = .private
    return device.makeTexture(descriptor: shape)!
  }

  /// A texture of plain numbers.
  func texture(of numbers: [Float], size: SIMD2<Int>) -> MTLTexture {
    let shape = MTLTextureDescriptor.texture2DDescriptor(
      pixelFormat: .r32Float, width: size.x, height: size.y, mipmapped: false)
    (shape.usage, shape.storageMode) = (.shaderRead, .shared)
    let made = device.makeTexture(descriptor: shape)!
    made.replace(
      region: MTLRegionMake2D(0, 0, size.x, size.y), mipmapLevel: 0, withBytes: numbers, bytesPerRow: size.x * 4)
    return made
  }

  func kernel(_ name: String) -> MTLComputePipelineState {
    if let made = kernels[name] { return made }
    guard let function = library.makeFunction(name: name) else { fatalError("There is no kernel \(name)") }
    let made = try! device.makeComputePipelineState(function: function)
    kernels[name] = made
    return made
  }

  /// A program that draws onto two pictures at once. `blends` lays what it draws over what is there.
  func drawing(_ vertex: String, _ fragment: String, blends: Bool) -> MTLRenderPipelineState {
    let shape = MTLRenderPipelineDescriptor()
    (shape.vertexFunction, shape.fragmentFunction) = (
      library.makeFunction(name: vertex), library.makeFunction(name: fragment)
    )
    shape.depthAttachmentPixelFormat = .depth32Float
    for index in 0..<2 {
      let target = shape.colorAttachments[index]!
      target.pixelFormat = .rgba16Float
      guard blends else { continue }
      target.isBlendingEnabled = true
      (target.sourceRGBBlendFactor, target.sourceAlphaBlendFactor) = (.one, .one)
      (target.destinationRGBBlendFactor, target.destinationAlphaBlendFactor) = (
        .oneMinusSourceAlpha, .oneMinusSourceAlpha
      )
    }
    return try! device.makeRenderPipelineState(descriptor: shape)
  }

  func depth(writes: Bool) -> MTLDepthStencilState {
    let shape = MTLDepthStencilDescriptor()
    (shape.depthCompareFunction, shape.isDepthWriteEnabled) = (.lessEqual, writes)
    return device.makeDepthStencilState(descriptor: shape)!
  }
}

extension MTLBuffer {
  func elements<Element>(of _: Element.Type = Element.self) -> UnsafeMutableBufferPointer<Element> {
    let count = length / MemoryLayout<Element>.stride
    return UnsafeMutableBufferPointer(start: contents().bindMemory(to: Element.self, capacity: count), count: count)
  }
}

extension MTLComputeCommandEncoder {
  func setBuffers(_ buffers: [MTLBuffer]) {
    for (index, buffer) in buffers.enumerated() { setBuffer(buffer, offset: 0, index: index) }
  }
  func setTextures(_ textures: [MTLTexture]) {
    for (index, texture) in textures.enumerated() { setTexture(texture, index: index) }
  }
  func give<Value>(_ value: Value, _ index: Int) {
    [value].withUnsafeBytes { setBytes($0.baseAddress!, length: $0.count, index: index) }
  }
  /// A short list. An empty one still needs a place.
  func give<Value>(all values: [Value], _ index: Int) {
    let room = max(16, values.count * MemoryLayout<Value>.stride)
    values.withUnsafeBytes { bytes in
      if bytes.isEmpty {
        setBytes([UInt8](repeating: 0, count: room), length: room, index: index)
      } else {
        setBytes(bytes.baseAddress!, length: bytes.count, index: index)
      }
    }
  }
  func run(_ kernel: MTLComputePipelineState, _ width: Int, _ height: Int) {
    setComputePipelineState(kernel)
    dispatchThreads(
      MTLSize(width: width, height: height, depth: 1),
      threadsPerThreadgroup: MTLSize(
        width: kernel.threadExecutionWidth,
        height: height > 7 ? min(8, kernel.maxTotalThreadsPerThreadgroup / kernel.threadExecutionWidth) : 1, depth: 1))
  }
}
extension MTLRenderCommandEncoder {
  func setVertexBuffers(_ buffers: [MTLBuffer]) {
    for (index, buffer) in buffers.enumerated() { setVertexBuffer(buffer, offset: 0, index: index) }
  }
  func give<Value>(_ value: Value, _ index: Int) {
    [value].withUnsafeBytes { setVertexBytes($0.baseAddress!, length: $0.count, index: index) }
  }
  func tell<Value>(_ value: Value, _ index: Int) {
    [value].withUnsafeBytes { setFragmentBytes($0.baseAddress!, length: $0.count, index: index) }
  }
}
