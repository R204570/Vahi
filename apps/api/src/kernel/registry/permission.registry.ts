import { Injectable } from '@nestjs/common';
import type { Action, PermissionDefinition, PermissionId } from '@vahi/contracts';
import { Registry } from './registry.js';

/**
 * A permission is a registry entry whose id is narrower than a plain string —
 * it is always `subject:action`. Restating `id` here rather than extending both
 * interfaces keeps that narrowing, which is what makes `expand()` return
 * PermissionIds instead of strings.
 */
export interface PermissionEntry extends Omit<PermissionDefinition, 'id'> {
  readonly id: PermissionId;
  readonly module: string;
}

/**
 * The permission catalogue, assembled at boot from every enabled module.
 *
 * TR-3.1.5 — when a module is disabled its permissions vanish from role
 * editors, because they were never a hard-coded list in the first place.
 * SEC-2.2 — the policy engine composes abilities from this, so there is exactly
 * one place that knows what a permission means.
 */
@Injectable()
export class PermissionRegistry extends Registry<PermissionEntry> {
  constructor() {
    super('Permission');
  }

  /**
   * Expands a granted set to everything it implies. Granting `invoice:manage`
   * should not require also granting read, create and post by hand — that is
   * how role editors end up with checkboxes nobody understands.
   */
  expand(granted: readonly PermissionId[]): Set<PermissionId> {
    const result = new Set<PermissionId>(granted);
    let changed = true;

    while (changed) {
      changed = false;
      for (const permission of this.all()) {
        if (result.has(permission.id)) continue;
        if (permission.impliedBy?.some((id) => result.has(id))) {
          result.add(permission.id);
          changed = true;
        }
      }
    }
    return result;
  }

  /** SEC-2.4 — a read-only principal can never hold a mutating permission. */
  filterForReadOnly(granted: ReadonlySet<PermissionId>): Set<PermissionId> {
    const result = new Set<PermissionId>();
    for (const id of granted) {
      const definition = this.get(id);
      if (!definition || !definition.mutating) result.add(id);
    }
    return result;
  }

  forModule(module: string): readonly PermissionEntry[] {
    return this.byModule(module);
  }

  /** Grouped for the role editor UI. */
  grouped(): Record<string, PermissionEntry[]> {
    const groups: Record<string, PermissionEntry[]> = {};
    for (const permission of this.all()) {
      (groups[permission.subject] ??= []).push(permission);
    }
    return groups;
  }
}

/** Declaration helper, so a module's permission list reads as a table. */
export function definePermission(
  module: string,
  subject: string,
  action: Action,
  label: string,
  description: string,
  options: {
    scope?: PermissionDefinition['scope'];
    impliedBy?: readonly PermissionId[];
    mutating?: boolean;
  } = {},
): PermissionEntry {
  const id = `${subject}:${action}` as PermissionId;
  return {
    id,
    module,
    subject,
    action,
    label,
    description,
    scope: options.scope ?? 'company',
    impliedBy: options.impliedBy,
    // Anything that is not a read or an export changes something.
    mutating: options.mutating ?? (action !== 'read' && action !== 'export'),
  };
}
