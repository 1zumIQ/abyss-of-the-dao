// Unit tests load the Cloudflare provider leaves without the generated Workers
// runtime declarations, whose globals conflict with the DOM types jsdom tests
// use. tsconfig.cloudflare.json checks these leaves against worker-configuration.d.ts.

interface Hyperdrive {
  readonly connectionString: string;
}

interface Queue<Body = unknown> {
  send(message: Body, options?: { delaySeconds?: number }): Promise<void>;
}

interface WorkflowInstance {
  readonly id: string;
  status(): Promise<{
    status:
      | 'queued'
      | 'running'
      | 'paused'
      | 'errored'
      | 'terminated'
      | 'complete'
      | 'waiting'
      | 'waitingForPause'
      | 'rollingBack'
      | 'unknown';
  }>;
}

interface Workflow<Params = unknown> {
  create(options?: { id?: string; params?: Params }): Promise<WorkflowInstance>;
  get(id: string): Promise<WorkflowInstance>;
}

interface KVNamespace {
  get(key: string, type: 'text'): Promise<string | null>;
  put(key: string, value: string, options?: { metadata?: unknown }): Promise<void>;
  list(options?: { prefix?: string; cursor?: string }): Promise<
    | { keys: { name: string; metadata?: unknown }[]; list_complete: true }
    | { keys: { name: string; metadata?: unknown }[]; list_complete: false; cursor: string }
  >;
  delete(key: string): Promise<void>;
}

interface ImageTransformationResult {
  response(): Response;
  contentType(): string;
  image(): ReadableStream<Uint8Array>;
}

interface ImageTransformer {
  transform(transform: Readonly<Record<string, unknown>>): ImageTransformer;
  output(options: Readonly<Record<string, unknown>>): Promise<ImageTransformationResult>;
}

interface ImagesBinding {
  info(stream: ReadableStream<Uint8Array>): Promise<
    | { format: 'image/svg+xml' }
    | { format: string; fileSize: number; width: number; height: number }
  >;
  input(stream: ReadableStream<Uint8Array>): ImageTransformer;
}

declare module 'cloudflare:workers' {
  export const env: Readonly<{
    WORKSHOP_PUBLIC_OBJECTS: R2Bucket;
    WORKSHOP_PRIVATE_OBJECTS: R2Bucket;
    WORKSHOP_DATABASE: Hyperdrive;
    WORKSHOP_ASSET_EXPIRY_QUEUE?: Queue;
    WORKSHOP_ASSET_GC_QUEUE?: Queue;
    WORKSHOP_PUBLICATION_CLEANUP_QUEUE?: Queue;
    WORKSHOP_SCRIPT_REVIEW_REPORT_CLEANUP_QUEUE?: Queue;
    WORKSHOP_REGISTRY_METADATA_QUEUE?: Queue;
    IMAGES: ImagesBinding;
    WORKSHOP_VALIDATION_WORKFLOW: Workflow;
    WORKSHOP_PUBLICATION_WORKFLOW: Workflow;
    WORKSHOP_WIKI_GENERATION_WORKFLOW: Workflow;
    WIKI_DATASETS?: KVNamespace;
    WIKI_PUBLICATION_WORKFLOW: Workflow;
    // worker-configuration.d.ts types the Agent namespace for the Workers build.
    WORKSHOP_SCRIPT_REVIEW_AGENT: unknown;
    WORKSHOP_SCRIPT_REVIEW_WORKFLOW: Workflow;
    WORKSHOP_ACCESS_FLAGS?: {
      getBooleanDetails(
        flagKey: string,
        defaultValue: boolean,
        context?: Readonly<Record<string, string | number | boolean>>,
      ): Promise<{ value: boolean; errorCode?: string }>;
    };
  }>;
  export function waitUntil(promise: Promise<unknown>): void;
}
