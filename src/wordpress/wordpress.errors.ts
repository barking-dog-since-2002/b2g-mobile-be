/** A non-2xx answer from WordPress. 5xx/408/429 are retried; other 4xx aren't. */
export class WordPressHttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`WordPress answered ${status} for ${url}`);
    this.name = 'WordPressHttpError';
  }
}

/** WordPress answered, but the body isn't the shape we expect. Never retried. */
export class WordPressPayloadError extends Error {
  constructor(
    readonly url: string,
    readonly issues: string,
  ) {
    super(`Unexpected WordPress payload from ${url}: ${issues}`);
    this.name = 'WordPressPayloadError';
  }
}
