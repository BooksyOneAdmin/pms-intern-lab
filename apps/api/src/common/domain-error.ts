export class DomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number = 409,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = "DomainError"
  }
}
