import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { PROBLEM_TYPES, type Problem } from '@vahi/contracts';
import type { Request, Response } from 'express';
import type { ZodError, ZodIssue } from 'zod';
import { DomainError } from '../errors/domain-error.js';

/**
 * Detected structurally rather than with `instanceof`, and deliberately so.
 *
 * `@vahi/contracts` is ESM and loads zod through `import`; this service is CJS
 * and loads it through `require`. Node resolves those to two separate module
 * instances, so a ZodError thrown by a schema from the contracts package is not
 * an `instanceof` the ZodError class visible here — and the validation failure
 * came back as a 500 with the raw issue list in the body, which is both the
 * wrong status and an information leak.
 *
 * Shape is the honest test across a package boundary. It also survives realms,
 * duplicate versions and bundler interop, none of which `instanceof` does.
 */
function isZodError(error: unknown): error is ZodError {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: string }).name === 'ZodError' &&
    Array.isArray((error as { issues?: unknown }).issues)
  );
}

/**
 * Every error leaves through here, as `application/problem+json` (TR-5.5).
 *
 * SEC-5.9 — the client gets a generic, stable shape and a correlation id. The
 * stack trace, the SQL, the constraint name and the fact that some other
 * tenant's row exists all stay in the logs. A 404 and a 403 are deliberately
 * indistinguishable for records the caller may not see: telling an attacker
 * "that invoice exists, but not for you" is itself a disclosure.
 */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger('Http');

  constructor(private readonly isProduction: boolean) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const traceId = (request as { traceId?: string }).traceId;

    const problem = this.toProblem(exception);

    if (problem.status >= 500) {
      this.logger.error(
        `${request.method} ${request.url} → ${problem.status} [${traceId}]`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    } else if (problem.status === 403 || problem.status === 401) {
      // SEC-2.6 — every denial is logged with enough to investigate, and nothing more.
      this.logger.warn(
        `${request.method} ${request.url} → ${problem.status} [${traceId}] ${problem.title}`,
      );
    }

    response
      .status(problem.status)
      .type('application/problem+json')
      .json({ ...problem, traceId, instance: request.url });
  }

  private toProblem(exception: unknown): Problem {
    if (isZodError(exception)) {
      const errors: Record<string, string[]> = {};
      for (const issue of exception.issues as ZodIssue[]) {
        const key = issue.path.join('.') || '_';
        (errors[key] ??= []).push(issue.message);
      }
      return {
        type: PROBLEM_TYPES.validation,
        title: 'That does not look right',
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        detail: 'Some fields need attention before this can be saved.',
        errors,
      };
    }

    if (exception instanceof DomainError) {
      return {
        type: exception.problemType,
        title: exception.title,
        status: exception.status,
        detail: exception.message,
        ...(exception.errors ? { errors: exception.errors } : {}),
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const detail =
        typeof body === 'string'
          ? body
          : ((body as { message?: string | string[] }).message ?? exception.message);

      return {
        type: PROBLEM_BY_STATUS[status] ?? PROBLEM_TYPES.internal,
        title: TITLE_BY_STATUS[status] ?? 'Request failed',
        status,
        detail: Array.isArray(detail) ? detail.join('; ') : detail,
      };
    }

    // A Prisma or driver error. Map the few that mean something to a caller,
    // and refuse to echo the rest.
    const code = (exception as { code?: string }).code;
    if (code === 'P2002') {
      return {
        type: PROBLEM_TYPES.conflict,
        title: 'That already exists',
        status: HttpStatus.CONFLICT,
        detail: 'A record with these details is already on file.',
      };
    }
    if (code === 'P2025') {
      return {
        type: PROBLEM_TYPES.notFound,
        title: 'Not found',
        status: HttpStatus.NOT_FOUND,
      };
    }

    const message = (exception as Error)?.message ?? '';
    if (message.includes('row-level security')) {
      // Never confirm that the row exists elsewhere.
      return { type: PROBLEM_TYPES.notFound, title: 'Not found', status: HttpStatus.NOT_FOUND };
    }
    if (message.includes('Period containing')) {
      return {
        type: PROBLEM_TYPES.periodLocked,
        title: 'That period is closed',
        status: HttpStatus.CONFLICT,
        detail: message,
      };
    }
    if (message.includes('Unbalanced voucher')) {
      return {
        type: PROBLEM_TYPES.unbalanced,
        title: 'The entry does not balance',
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        detail: 'Debits and credits must agree before this can be posted.',
      };
    }

    return {
      type: PROBLEM_TYPES.internal,
      title: 'Something went wrong at our end',
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      detail: this.isProduction
        ? 'The problem has been logged. Quote the trace id if you contact support.'
        : message,
    };
  }
}

const PROBLEM_BY_STATUS: Record<number, string> = {
  400: PROBLEM_TYPES.validation,
  401: PROBLEM_TYPES.unauthenticated,
  403: PROBLEM_TYPES.forbidden,
  404: PROBLEM_TYPES.notFound,
  409: PROBLEM_TYPES.conflict,
  422: PROBLEM_TYPES.validation,
  429: PROBLEM_TYPES.rateLimited,
  502: PROBLEM_TYPES.upstream,
  503: PROBLEM_TYPES.upstream,
};

const TITLE_BY_STATUS: Record<number, string> = {
  400: 'That request could not be read',
  401: 'Please sign in',
  403: 'You do not have access to that',
  404: 'Not found',
  409: 'That conflicts with something already saved',
  422: 'That does not look right',
  429: 'Too many requests',
  502: 'An upstream service is unavailable',
  503: 'Temporarily unavailable',
};
