import { Injectable } from '@nestjs/common';
import type { PermissionId } from '@vahi/contracts';
import type { TenantClient } from '../db/tenant-db.service.js';
import { Registry, type RegistryEntry } from './registry.js';

/**
 * TR-3.2.1 — reports are a registry, not a switch statement.
 *
 * Adding one requires implementing this interface and a single registration
 * line: the tab appears, the permission gates it, and the exporters work,
 * without an edit to any existing file. MOD-3 verifies exactly that by adding a
 * synthetic report at runtime and checking it is both listed and gated.
 */

export interface ReportColumn {
  readonly key: string;
  readonly header: string;
  /** Right-aligned, tabular figures. Anything financial is numeric. */
  readonly numeric?: boolean;
  readonly width?: string;
}

export interface ReportParams {
  readonly companyId: string;
  /** Inclusive. Point-in-time reports use `to` only. */
  readonly from?: string;
  readonly to?: string;
  readonly financialYearId?: string;
  readonly [key: string]: string | undefined;
}

export interface ReportResult {
  readonly columns: readonly ReportColumn[];
  readonly rows: ReadonlyArray<Record<string, unknown>>;
  /** Rendered beneath the table — totals, and whether they agree. */
  readonly summary?: Record<string, unknown>;
  /** Shown when the report itself detects a problem with the books. */
  readonly warnings?: readonly string[];
}

export interface ReportDefinition extends RegistryEntry {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  /** Grouping in the reports index. */
  readonly group: 'Financial' | 'Statutory' | 'Operational';
  readonly permission: PermissionId;
  /** Which date inputs the report accepts, so the UI can offer the right ones. */
  readonly period: 'as-of' | 'range' | 'financial-year';
  readonly exporters: readonly ('csv' | 'xlsx' | 'pdf')[];

  run(tx: TenantClient, params: ReportParams): Promise<ReportResult>;
}

@Injectable()
export class ReportRegistry extends Registry<ReportDefinition> {
  constructor() {
    super('Report');
  }

  /** Reports the caller may actually open, grouped for the index. */
  visibleTo(permissions: readonly string[]): Record<string, ReportDefinition[]> {
    const groups: Record<string, ReportDefinition[]> = {};
    for (const report of this.all()) {
      if (!permissions.includes(report.permission)) continue;
      (groups[report.group] ??= []).push(report);
    }
    return groups;
  }
}
