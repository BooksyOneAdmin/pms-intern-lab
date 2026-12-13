
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from "@nestjs/common"
import type { FastifyReply } from "fastify"
import { ZodError } from "zod"
import { DomainError } from "./domain-error"

@Catch()
export class DomainExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(DomainExceptionFilter.name)

  catch(exception: unknown, host: ArgumentsHost) {
    const reply = host.switchToHttp().getResponse<FastifyReply>()

    if (exception instanceof ZodError) {
      return reply.status(422).send({
        error: "validation_error",
        message: "Request failed validation",
        details: exception.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      })
    }

    if (exception instanceof DomainError) {
      if (
        exception.code === "invalid_signature" ||
        exception.code === "sold_out"
      ) {
        return reply.status(exception.status).send({
          error: exception.code,
        })
      }

      return reply.status(exception.status).send({
        error: exception.code,
        message: exception.message,
        details: exception.details,
      })
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus()
      const response = exception.getResponse()

      return reply.status(status).send(
        typeof response === "string"
          ? { error: "http_error", message: response }
          : { error: "http_error", ...(response as object) },
      )
    }

    const pg = exception as {
      code?: string
      message?: string
      constraint?: string
    }

    // PostgreSQL exclusion violations are booking conflicts.
    if (pg.code === "23P01") {
      return reply.status(409).send({
        error: "room_unavailable",
        message: "The room is no longer available for those dates",
      })
    }

    // Log the complete error, including nested Drizzle/PostgreSQL causes.
    this.logger.error("FULL DATABASE ERROR:")
    console.dir(exception, { depth: 10 })

    let cause = exception as any
    let depth = 0

    while (cause?.cause && depth < 5) {
      cause = cause.cause
      depth++

      this.logger.error(`NESTED ERROR LEVEL ${depth}:`)
      console.dir(cause, { depth: 5 })
    }

    return reply.status(500).send({
      error: "internal_error",
      message: "Unexpected server error",
    })
  }
}
