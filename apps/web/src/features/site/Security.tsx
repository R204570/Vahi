import { Link } from '../../ui/primitives/Link.tsx';
import { Button } from '../../ui/primitives/Button.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { SiteShell } from './SiteShell.tsx';
import styles from './Security.module.css';

/**
 * Security and data (PRD §6.1).
 *
 * The rule for this page: **every claim is one this build can survive being
 * asked about.** Controls that are designed but not yet wired are listed as
 * planned rather than implied, because a security page that overstates is worse
 * than one that is short — the buyer's due-diligence questionnaire will find it.
 */
const CONTROLS = [
  {
    group: 'Tenant isolation',
    items: [
      'PostgreSQL row-level security, FORCEd on every table holding customer data',
      'The application connects as a role that is neither owner nor superuser and carries NOBYPASSRLS — verified on every boot, refusing to start otherwise',
      'Tenant scope is set per transaction from the verified session, never from a request parameter',
      'A negative test suite attempts cross-tenant reads and writes on every table and asserts zero rows',
    ],
  },
  {
    group: 'The ledger',
    items: [
      'Unbalanced vouchers rejected by a deferred database constraint, not by application code',
      'UPDATE and DELETE revoked on journal lines — posted entries are append-only',
      'Posting into a filed period refused at the database level',
      'Gapless document numbering under a row lock, with nightly gap detection',
    ],
  },
  {
    group: 'Identity',
    items: [
      'Argon2id password hashing at m=64MiB, t=3, p=4',
      'Passwords checked against known-breached and trivially-guessable patterns',
      'TOTP second factor with single-use backup codes; the secret is encrypted at rest',
      'Refresh tokens rotate on use — replaying a spent token revokes the whole family',
      'Progressive lockout, and per-IP rate limiting on every authentication endpoint',
    ],
  },
  {
    group: 'Data protection',
    items: [
      'Envelope encryption: a per-tenant data key, wrapped by a master key that is never stored beside it',
      'TOTP secrets, phone numbers and PANs sealed with AES-256-GCM',
      'Exact-match lookup on encrypted fields through keyed blind indexes — never by decrypting a column in a scan',
      'Blind indexes are salted per tenant, so identical values in two tenants do not produce the same index',
    ],
  },
  {
    group: 'Accountability',
    items: [
      'Every mutation writes an audit record: actor, roles, entity, before, after, address, request id',
      'The trail is hash-chained — altering a record breaks the chain and verification detects it',
      'No role can edit or delete audit records, including Owner and including us: the grant does not exist',
      'Every authorisation denial is recorded with the reason it was refused',
    ],
  },
  {
    group: 'The API',
    items: [
      'Every endpoint declares the permission it requires; one that declares none is refused rather than served',
      'Idempotency keys on every mutation, so a retry after a timeout cannot post twice',
      'CSRF double-submit on cookie-authenticated mutations',
      'Strict Content-Security-Policy, an explicit CORS allow-list, and no third-party scripts',
      'Errors are generic to the caller: no SQL, no stack traces, and no confirmation that another tenant holds a matching record',
    ],
  },
] as const;

const PLANNED = [
  'SOC 2 Type II and ISO 27001 certification',
  'Customer-managed encryption keys (BYOK) for enterprise',
  'Quarterly key rotation, online and without downtime',
  'Independent penetration testing, with the report available under NDA',
] as const;

export function Security() {
  return (
    <SiteShell>
      <section className={styles.head}>
        <div className="site-wrap">
          <p className="site-eyebrow">Security &amp; data</p>
          <h1 className="site-h1">
            Rules the application <span className="site-serif">cannot break.</span>
          </h1>
          <p className="site-lead">
            Most of what follows is enforced beneath the application — in the
            database, by constraints and revoked grants — rather than by code we
            promise to write correctly. That distinction is the point.
          </p>

          <div className={styles.residency}>
            <Icons.compliance size={16} />
            <span>
              Data is resident in India. Primary in Mumbai (ap-south-1), disaster
              recovery in Hyderabad (ap-south-2). Nothing leaves the country.
            </span>
          </div>
        </div>
      </section>

      <section className="site-section" data-tone="paper">
        <div className="site-wrap">
          <div className={styles.groups}>
            {CONTROLS.map((control) => (
              <section key={control.group} className={styles.group}>
                <h2 className={styles.groupName}>{control.group}</h2>
                <ul>
                  {control.items.map((item) => (
                    <li key={item}>
                      <Icons.check size={13} />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section">
        <div className="site-wrap">
          <div className={styles.planned}>
            <div>
              <p className="site-eyebrow">Not yet — stated plainly</p>
              <h2 className="site-h2">What we have not done.</h2>
              <p className="site-lead" style={{ marginTop: 'var(--space-6)' }}>
                A security page that implies certifications it does not hold is a
                liability for both of us. These are on the roadmap and are not in
                place today.
              </p>
            </div>
            <ul className={styles.plannedList}>
              {PLANNED.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="site-section" data-tone="navy">
        <div className="site-wrap">
          <div className={styles.close}>
            <h2 className="site-h2">Send us your questionnaire.</h2>
            <p className="site-muted">
              We will answer it properly, including the questions where the answer
              is &ldquo;not yet&rdquo;.
            </p>
            <div className={styles.closeActions}>
              <a href="mailto:security@vahi.in">
                <Button variant="primary">security@vahi.in</Button>
              </a>
              <Link to="/sign-up">
                <Button>Start free</Button>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
