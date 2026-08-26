import { z } from 'zod';

/**
 * Configuration is validated once, at boot, and never read from `process.env`
 * again. A missing key fails the process immediately rather than at 2am when
 * the first invoice tries to reach a portal.
 *
 * TR-2.2 — every external integration has a sandbox adapter, so a full local
 * run needs no cloud account at all. The driver switches below are how a
 * deployment chooses between the two without a code change.
 */

const base64Key = (bytes: number) =>
  z
    .string()
    .min(1, 'required')
    .refine((v) => {
      try {
        return Buffer.from(v, 'base64').length === bytes;
      } catch {
        return false;
      }
    }, `must be ${bytes} random bytes, base64-encoded`);

/**
 * A token lifetime, as `<number><unit>`. Typed this precisely because
 * jsonwebtoken's `expiresIn` accepts exactly this shape — a plain string
 * compiles at the call site and fails when a token is signed, which is a poor
 * place to discover a typo in an environment variable.
 */
export type TokenTtl = `${number}${'s' | 'm' | 'h' | 'd'}`;

const ttl = z
  .string()
  .regex(/^\d+[smhd]$/, 'must look like 15m, 24h or 30d')
  .transform((v) => v as TokenTtl);

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(3001),
  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
  API_PUBLIC_URL: z.string().url().default('http://localhost:3001'),

  /** Owner role. Runs DDL. The application must not use this at runtime. */
  DATABASE_URL: z.string().min(1),
  /** SEC-4.1 — non-owner, non-superuser, NOBYPASSRLS. This is what serves traffic. */
  APP_DATABASE_URL: z.string().min(1),
  READONLY_DATABASE_URL: z.string().min(1).optional(),

  MASTER_KEY_B64: base64Key(32),
  BLIND_INDEX_KEY_B64: base64Key(32),
  JWT_SECRET: z.string().min(32, 'needs at least 32 characters of entropy'),
  JWT_ACCESS_TTL: ttl.default('15m'),
  JWT_REFRESH_TTL: ttl.default('30d'),

  QUEUE_DRIVER: z.enum(['postgres', 'redis']).default('postgres'),
  CACHE_DRIVER: z.enum(['memory', 'redis']).default('memory'),
  STORAGE_DRIVER: z.enum(['filesystem', 's3']).default('filesystem'),
  KEYPROVIDER_DRIVER: z.enum(['local', 'aws-kms']).default('local'),
  MAILER_DRIVER: z.enum(['console', 'ses', 'smtp']).default('console'),
  SMS_DRIVER: z.enum(['console', 'msg91']).default('console'),
  GSP_DRIVER: z.enum(['sandbox', 'live']).default('sandbox'),
  IRP_DRIVER: z.enum(['sandbox', 'live']).default('sandbox'),
  BANK_DRIVER: z.enum(['sandbox', 'live']).default('sandbox'),

  STORAGE_ROOT: z.string().default('./storage'),
  REDIS_URL: z.string().optional(),

  /**
   * TR-3.1.5 — every module is disableable. Comma-separated module names listed
   * here do not register: their routes 404, their permissions vanish from role
   * editors, and nothing else notices.
   */
  DISABLED_MODULES: z.string().default(''),
});

export type Env = z.infer<typeof envSchema>;

export interface AppConfig {
  readonly env: Env['NODE_ENV'];
  readonly isProduction: boolean;
  readonly port: number;
  readonly webOrigin: string;
  readonly publicUrl: string;
  readonly db: {
    readonly ownerUrl: string;
    readonly appUrl: string;
    readonly readonlyUrl: string | undefined;
  };
  readonly crypto: {
    readonly masterKey: Buffer;
    readonly blindIndexKey: Buffer;
    readonly jwtSecret: string;
    readonly accessTtl: TokenTtl;
    readonly refreshTtl: TokenTtl;
  };
  readonly drivers: {
    readonly queue: Env['QUEUE_DRIVER'];
    readonly cache: Env['CACHE_DRIVER'];
    readonly storage: Env['STORAGE_DRIVER'];
    readonly keyProvider: Env['KEYPROVIDER_DRIVER'];
    readonly mailer: Env['MAILER_DRIVER'];
    readonly sms: Env['SMS_DRIVER'];
    readonly gsp: Env['GSP_DRIVER'];
    readonly irp: Env['IRP_DRIVER'];
    readonly bank: Env['BANK_DRIVER'];
  };
  readonly storageRoot: string;
  readonly redisUrl: string | undefined;
  readonly disabledModules: ReadonlySet<string>;
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);

  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(
      `Configuration is invalid, so the process will not start:\n${detail}\n\n` +
        `Copy .env.example to .env and fill the blanks. To generate a key:\n` +
        `  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`,
    );
  }

  const e = parsed.data;

  if (e.NODE_ENV === 'production') {
    if (e.DATABASE_URL === e.APP_DATABASE_URL) {
      throw new Error(
        'SEC-4.1: APP_DATABASE_URL must be a separate, non-owner role. ' +
          'Sharing the migration role in production means row-level security can be bypassed.',
      );
    }
    /**
     * The initial migration creates `vahi_app` and `vahi_readonly` with fixed
     * development passwords, and that migration is in a public repository — so
     * those passwords are public knowledge. Fine locally; a production
     * deployment that still uses them has a database anyone can open.
     *
     * `ALTER ROLE vahi_app PASSWORD '…'` after migrating, then point
     * APP_DATABASE_URL at the new one.
     */
    const PUBLISHED_DEV_PASSWORDS = ['vahi_app_dev_pw', 'vahi_readonly_dev_pw', 'CHANGE_ME'];
    for (const [key, url] of [
      ['APP_DATABASE_URL', e.APP_DATABASE_URL],
      ['READONLY_DATABASE_URL', e.READONLY_DATABASE_URL ?? ''],
      ['DATABASE_URL', e.DATABASE_URL],
    ] as const) {
      if (PUBLISHED_DEV_PASSWORDS.some((pw) => url.includes(pw))) {
        throw new Error(
          `${key} still uses a development password that is published in the ` +
            `repository's initial migration. Change the role's password before ` +
            `serving production traffic.`,
        );
      }
    }

    for (const [key, value] of [
      ['QUEUE_DRIVER', e.QUEUE_DRIVER],
      ['GSP_DRIVER', e.GSP_DRIVER],
      ['IRP_DRIVER', e.IRP_DRIVER],
    ] as const) {
      if (value === 'sandbox') {
        throw new Error(`${key} is still on the sandbox adapter in production.`);
      }
    }
  }

  return {
    env: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    port: e.API_PORT,
    webOrigin: e.WEB_ORIGIN,
    publicUrl: e.API_PUBLIC_URL,
    db: {
      ownerUrl: e.DATABASE_URL,
      appUrl: e.APP_DATABASE_URL,
      readonlyUrl: e.READONLY_DATABASE_URL,
    },
    crypto: {
      masterKey: Buffer.from(e.MASTER_KEY_B64, 'base64'),
      blindIndexKey: Buffer.from(e.BLIND_INDEX_KEY_B64, 'base64'),
      jwtSecret: e.JWT_SECRET,
      accessTtl: e.JWT_ACCESS_TTL,
      refreshTtl: e.JWT_REFRESH_TTL,
    },
    drivers: {
      queue: e.QUEUE_DRIVER,
      cache: e.CACHE_DRIVER,
      storage: e.STORAGE_DRIVER,
      keyProvider: e.KEYPROVIDER_DRIVER,
      mailer: e.MAILER_DRIVER,
      sms: e.SMS_DRIVER,
      gsp: e.GSP_DRIVER,
      irp: e.IRP_DRIVER,
      bank: e.BANK_DRIVER,
    },
    storageRoot: e.STORAGE_ROOT,
    redisUrl: e.REDIS_URL,
    disabledModules: new Set(
      e.DISABLED_MODULES.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
