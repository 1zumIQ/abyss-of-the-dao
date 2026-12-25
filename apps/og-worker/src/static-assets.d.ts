/** The files the Worker bundles as bytes, by the `Data` rule of `wrangler.jsonc`. */
declare module '*.woff' {
  const bytes: ArrayBuffer;
  export default bytes;
}
declare module '*.png' {
  const bytes: ArrayBuffer;
  export default bytes;
}
