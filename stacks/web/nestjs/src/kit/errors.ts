// A kit API error: HTTP status and { error: code, message, ...extra } (contract/kit-api.md).
export class KitError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 400, public readonly extra: Record<string, unknown> = {}) {
    super(message);
  }
}
