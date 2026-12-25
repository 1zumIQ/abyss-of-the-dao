/** TypeScript's DOM library knows the types of WebGPU, but not yet these constants. */
declare global {
  const GPUShaderStage: Readonly<Record<'VERTEX' | 'FRAGMENT' | 'COMPUTE', number>>;
  const GPUBufferUsage: Readonly<Record<'COPY_SRC' | 'COPY_DST' | 'VERTEX' | 'UNIFORM' | 'STORAGE' | 'INDIRECT', number>>;
  const GPUTextureUsage: Readonly<Record<'COPY_DST' | 'TEXTURE_BINDING' | 'RENDER_ATTACHMENT' | 'STORAGE_BINDING', number>>;
}
export {};
