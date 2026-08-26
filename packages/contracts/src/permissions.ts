import { z } from 'zod';

/**
 * The permission vocabulary. SEC-2.3 — every permission names a module, a
 * subject and an action verb; TR-5.10 — every endpoint declares one, and an
 * endpoint without a declaration fails CI.
 *
 * This file is the *vocabulary*. The registry that modules contribute to at
 * runtime lives in the authorization module; adding a permission there requires
 * no edit to any existing file (TR-3.2.1).
 */

export const ACTIONS = [
  'read',
  'create',
  'update',
  'delete',
  'post',
  'amend',
  'void',
  'approve',
  'export',
  'file',
  'manage',
  'unlock',
] as const;

export type Action = (typeof ACTIONS)[number];

export const actionSchema = z.enum(ACTIONS);

/** `subject:action`, e.g. `invoice:post`. */
export type PermissionId = `${string}:${Action}`;

export const permissionIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]*:[a-z]+$/, 'A permission looks like "invoice:post"');

export interface PermissionDefinition {
  readonly id: PermissionId;
  /** Owning module — used to hide permissions when a module is disabled (TR-3.1.5). */
  readonly module: string;
  readonly subject: string;
  readonly action: Action;
  readonly label: string;
  readonly description: string;
  /** Holding any of these implies holding this one. Keeps role editors small. */
  readonly impliedBy?: readonly PermissionId[];
  /** Narrowest scope this permission can be granted at. */
  readonly scope: 'org' | 'company' | 'branch' | 'voucher_type';
  /** Never grantable to a read-only principal (SEC-2.4). */
  readonly mutating: boolean;
}

/** The five system roles from database.md §4.1. */
export const SYSTEM_ROLES = ['owner', 'accountant', 'billing_operator', 'auditor', 'practice_partner'] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

export const roleKeySchema = z.string().regex(/^[a-z][a-z0-9_]*$/);

/**
 * The principal resolved for every request (SEC-2.1). Features receive this
 * read-only; nothing in it comes from a request parameter.
 */
export interface Principal {
  readonly userId: string;
  readonly organizationId: string;
  readonly companyId: string | null;
  readonly branchIds: readonly string[];
  readonly roles: readonly string[];
  readonly permissions: readonly PermissionId[];
  readonly entitlements: readonly string[];
  readonly isReadOnly: boolean;
  readonly sessionId: string;
  /** Set when a CA practice is acting on a client's books (SEC-2.8). */
  readonly actingAs?: {
    readonly practiceOrgId: string;
    readonly scope: 'read_only' | 'prepare' | 'file';
  };
}

export const PRACTICE_SCOPES = ['read_only', 'prepare', 'file'] as const;
export type PracticeScope = (typeof PRACTICE_SCOPES)[number];
