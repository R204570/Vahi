import { HttpStatus } from '@nestjs/common';
import { PROBLEM_TYPES } from '@vahi/contracts';

/**
 * Errors the domain raises on purpose, carrying enough for the HTTP layer to
 * produce an honest problem document without the domain importing HTTP.
 *
 * The messages are written for the person who hit them. "Invoice AT/26-27/0041
 * is already posted; create a credit note to reverse it" tells an accountant
 * what to do next. "Conflict" does not.
 */
export class DomainError extends Error {
  constructor(
    message: string,
    readonly title: string,
    readonly status: number,
    readonly problemType: string,
    readonly errors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFoundError extends DomainError {
  constructor(what: string) {
    super(`${what} could not be found.`, 'Not found', HttpStatus.NOT_FOUND, PROBLEM_TYPES.notFound);
  }
}

export class ForbiddenError extends DomainError {
  constructor(detail = 'You do not have permission to do that.') {
    super(detail, 'You do not have access to that', HttpStatus.FORBIDDEN, PROBLEM_TYPES.forbidden);
  }
}

export class UnauthenticatedError extends DomainError {
  constructor(detail = 'Please sign in to continue.') {
    super(detail, 'Please sign in', HttpStatus.UNAUTHORIZED, PROBLEM_TYPES.unauthenticated);
  }
}

export class ConflictError extends DomainError {
  constructor(detail: string) {
    super(detail, 'That conflicts with something already saved', HttpStatus.CONFLICT, PROBLEM_TYPES.conflict);
  }
}

export class ValidationError extends DomainError {
  constructor(detail: string, errors?: Record<string, string[]>) {
    super(detail, 'That does not look right', HttpStatus.UNPROCESSABLE_ENTITY, PROBLEM_TYPES.validation, errors);
  }
}

export class PeriodLockedError extends DomainError {
  constructor(date: string, reason: string) {
    super(
      `The period containing ${date} is closed (${reason}). ` +
        `To post here, an authorised user must reopen it — which is recorded.`,
      'That period is closed',
      HttpStatus.CONFLICT,
      PROBLEM_TYPES.periodLocked,
    );
  }
}

export class UnbalancedVoucherError extends DomainError {
  constructor(difference: string) {
    super(
      `Debits and credits differ by ${difference}. A voucher must balance before it can be posted.`,
      'The entry does not balance',
      HttpStatus.UNPROCESSABLE_ENTITY,
      PROBLEM_TYPES.unbalanced,
    );
  }
}

export class ImmutableDocumentError extends DomainError {
  constructor(number: string) {
    super(
      `${number} is posted and cannot be edited. Raise a credit note to reverse it, ` +
        `or amend it — either way the original stays on record.`,
      'This document is final',
      HttpStatus.CONFLICT,
      PROBLEM_TYPES.immutable,
    );
  }
}

export class ApprovalRequiredError extends DomainError {
  constructor(threshold: string) {
    super(
      `This document is above the approval threshold of ${threshold} and needs a second person to approve it.`,
      'Approval needed',
      HttpStatus.CONFLICT,
      PROBLEM_TYPES.approvalRequired,
    );
  }
}

export class EntitlementError extends DomainError {
  constructor(detail: string) {
    super(detail, 'Your plan does not include that', HttpStatus.PAYMENT_REQUIRED, PROBLEM_TYPES.entitlement);
  }
}
