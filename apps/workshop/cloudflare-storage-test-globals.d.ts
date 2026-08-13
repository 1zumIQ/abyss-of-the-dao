interface R2HTTPMetadata {
  contentType?: string;
  contentDisposition?: string;
  cacheControl?: string;
}

interface R2Object {
  key: string;
  version: string;
  size: number;
  etag: string;
  httpEtag: string;
  uploaded: Date;
  checksums: {
    readonly sha256?: ArrayBuffer;
  };
  httpMetadata?: R2HTTPMetadata;
  customMetadata?: Record<string, string>;
  storageClass: string;
}

interface R2ObjectBody extends R2Object {
  body: ReadableStream<Uint8Array>;
}

interface R2Bucket {
  head(key: string): Promise<R2Object | null>;
  get(key: string): Promise<R2ObjectBody | null>;
  put(
    key: string,
    value:
      | string
      | ArrayBuffer
      | ArrayBufferView
      | ReadableStream
      | Blob
      | null,
    options?: {
      onlyIf?: {
        etagDoesNotMatch?: string;
        etagMatches?: string;
      };
      httpMetadata?: R2HTTPMetadata;
      sha256?: string;
    },
  ): Promise<R2Object | null>;
  delete(key: string): Promise<void>;
}
