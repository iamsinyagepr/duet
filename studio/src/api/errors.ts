/**
 * An error the server explained.
 *
 * The message is written for a person and shown verbatim, the same rule the
 * tiptap clients follow: a server that has bothered to say "that email is
 * already registered" should not have it replaced with "Something went wrong".
 *
 * In its own module because both the real client and the mock one throw it, and
 * a shared `instanceof` cannot survive the two importing each other.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Whether re-authenticating is the fix. */
  get isUnauthenticated() {
    return this.status === 401;
  }
}
