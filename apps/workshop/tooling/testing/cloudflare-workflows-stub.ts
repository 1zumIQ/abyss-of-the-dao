/** Runtime-compatible test replacement for `cloudflare:workflows`. */
export class NonRetryableError extends Error {
  constructor(message: string, name = 'NonRetryableError', options?: ErrorOptions) {
    super(message, options);
    this.name = name;
  }
}
