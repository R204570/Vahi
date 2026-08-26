import { type ArgumentMetadata, Injectable, type PipeTransform } from '@nestjs/common';
import type { ZodSchema } from 'zod';

/**
 * TR-5.1/5.2 — every request body is validated against a Zod schema, and the
 * same schema generates the OpenAPI document. SEC-5.1 — unknown properties are
 * *stripped*, not ignored: a field we do not know about must not survive into a
 * repository call by accident.
 *
 * Zod's default object behaviour already strips unknown keys, which is the
 * behaviour we want; this pipe exists to apply it at the boundary consistently
 * and to let the ProblemFilter turn a ZodError into a field-level problem.
 */
@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodSchema) {}

  transform(value: unknown, _metadata: ArgumentMetadata): unknown {
    // Throwing the ZodError unchanged lets ProblemFilter build `errors` per field.
    return this.schema.parse(value);
  }
}

/** `@Body(zodBody(createInvoiceSchema)) input: CreateInvoiceInput` */
export function zodBody(schema: ZodSchema): ZodValidationPipe {
  return new ZodValidationPipe(schema);
}
