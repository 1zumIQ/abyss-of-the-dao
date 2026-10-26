// Native checking loses DOM's byte type when merging the generated Worker Body getter.
interface Request {
  readonly body: ReadableStream<Uint8Array<ArrayBuffer>> | null;
}

interface Response {
  readonly body: ReadableStream<Uint8Array<ArrayBuffer>> | null;
}
