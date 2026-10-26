declare module '*.png' {
  const image: {
    src: string;
    width: number;
    height: number;
    blurDataURL?: string;
  };

  export default image;
}

declare module '*.png?inline' {
  const dataUrl: string | Uint8Array;

  export default dataUrl;
}

declare module '*.woff?inline' {
  const fontData: string | Uint8Array;

  export default fontData;
}
