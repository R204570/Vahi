import { z } from 'zod';
import { emailSchema, indianPhoneSchema } from './identifiers.js';
import { ENTITY_TYPES } from './ledger.js';

/**
 * Authentication and onboarding contracts. Used by the API controllers and by
 * the browser forms — one schema, so the two cannot disagree about what a valid
 * password is.
 */

/**
 * SEC-1.2 — length beats composition rules. We check the breach corpus
 * server-side rather than demanding a symbol the user will write on a note.
 */
export const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters — length matters more than symbols')
  .max(256)
  .refine((p) => p.trim().length === p.length || p.trim().length >= 12, 'Password cannot be only spaces');

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  fullName: z.string().trim().min(2).max(120),
  phone: indianPhoneSchema.optional(),
  organizationName: z.string().trim().min(2).max(200),
  organizationKind: z.enum(['business', 'practice']).default('business'),
  acceptedTerms: z.literal(true, {
    errorMap: () => ({ message: 'Please accept the terms to continue' }),
  }),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password'),
  /** Present on the second leg when the account has TOTP enabled. */
  totp: z.string().regex(/^\d{6}$/).optional(),
  backupCode: z.string().trim().min(8).max(32).optional(),
  trustDevice: z.boolean().default(false),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const LOGIN_OUTCOMES = ['authenticated', 'mfa_required', 'locked'] as const;
export type LoginOutcome = (typeof LOGIN_OUTCOMES)[number];

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  mfaEnabled: boolean;
  locale: string;
}

export interface CompanySummary {
  id: string;
  legalName: string;
  tradeName: string | null;
  entityType: (typeof ENTITY_TYPES)[number];
  primaryGstin: string | null;
  stateCode: string | null;
  booksBeginOn: string;
  branding: Record<string, unknown>;
}

export interface AuthContext {
  user: SessionUser;
  organizationId: string;
  organizationName: string;
  companies: CompanySummary[];
  activeCompanyId: string | null;
  roles: string[];
  permissions: string[];
  isReadOnly: boolean;
}

export const mfaEnrolStartSchema = z.object({});
export const mfaEnrolConfirmSchema = z.object({
  totp: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator'),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: 'Choose a password you have not used here before',
    path: ['newPassword'],
  });

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z
  .object({
    token: z.string().min(20, 'That reset link looks incomplete'),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'Both passwords need to match',
    path: ['confirmPassword'],
  });

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const switchCompanySchema = z.object({
  companyId: z.string().uuid(),
});

/** Onboarding wizard — six steps (PRD §6.3). Each step validates on its own. */
export const onboardingCompanySchema = z.object({
  legalName: z.string().trim().min(2).max(200),
  tradeName: z.string().trim().max(200).optional(),
  entityType: z.enum(ENTITY_TYPES),
  industry: z.string().trim().max(120).optional(),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/)
    .optional(),
  booksBeginOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timezone: z.string().default('Asia/Kolkata'),
});
export type OnboardingCompanyInput = z.infer<typeof onboardingCompanySchema>;
