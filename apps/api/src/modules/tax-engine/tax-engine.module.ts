import { Module } from '@nestjs/common';

/**
 * tax-engine — pure computation, no providers, no state.
 *
 * It exists as a module so the boundary is declared and CI can enforce it
 * (Architecture §5 rule 3: this module depends on nothing).
 */
@Module({})
export class TaxEngineModule {}
