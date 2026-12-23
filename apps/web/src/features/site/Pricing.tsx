import { Link } from '../../ui/primitives/Link.tsx';
import { useState } from 'react';
import { Button } from '../../ui/primitives/Button.tsx';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { SiteShell } from './SiteShell.tsx';
import styles from './Pricing.module.css';

/**
 * Pricing (PRD §6.1).
 *
 * Prices shown inclusive of nothing and exclusive of GST, stated plainly —
 * an Indian buyer expects to know which, and burying it is how a quote gets
 * disputed later. Yearly is billed yearly rather than "monthly, billed
 * annually", because the second phrasing is how you lose an accountant's trust
 * on the first screen.
 *
 * Billing is not built, and neither is much of what the higher plans describe.
 * So the page says it is a plan, and anything not in `BUILT` is marked as
 * coming. Add a feature to that set when it ships, not before.
 */
const BUILT: ReadonlySet<string> = new Set([
  'GST invoices',
  'Purchase bills and input credit',
  'GSTR-1 and 3B preparation',
  'Fixed assets and depreciation',
]);

interface Plan {
  readonly id: string;
  readonly name: string;
  /** null means the price is not decided — the practice tier. */
  readonly monthly: number | null;
  readonly yearly: number | null;
  readonly line: string;
  readonly limits: readonly string[];
  readonly features: readonly string[];
}

const PLANS: readonly Plan[] = [
  {
    id: 'solo',
    name: 'Solo',
    monthly: 499,
    yearly: 4990,
    line: 'A proprietor doing their own billing.',
    limits: ['1 company', '1 GSTIN', '2 users', '500 documents a month'],
    features: ['GST invoices', 'Purchase bills and input credit', 'GSTR-1 and 3B preparation', 'Bank import'],
  },
  {
    id: 'business',
    name: 'Business',
    monthly: 1499,
    yearly: 14990,
    line: 'A growing firm with someone on the books.',
    limits: ['3 companies', '3 GSTINs', '10 users', 'Unlimited documents'],
    features: [
      'Everything in Solo',
      'E-invoicing and e-way bills',
      'GSTR-2B reconciliation',
      'Inventory and batches',
      'Role-based access',
    ],
  },
  {
    id: 'scale',
    name: 'Scale',
    monthly: 3999,
    yearly: 39990,
    line: 'Multi-branch, multi-state, with a finance team.',
    limits: ['10 companies', 'Unlimited GSTINs', '50 users', 'Unlimited documents'],
    features: [
      'Everything in Business',
      'Maker–checker approvals',
      'Fixed assets and depreciation',
      'Cost centres and branches',
      'API access and webhooks',
    ],
  },
  {
    id: 'practice',
    name: 'Practice',
    monthly: null,
    yearly: null,
    line: 'CAs filing for many clients.',
    limits: ['Unlimited client companies', 'Per-client billing', 'Partner programme'],
    features: [
      'Practice console',
      'Bulk return preparation',
      'Client-granted access, revocable',
      'Auditor seats that do not count',
    ],
  },
];

export function Pricing() {
  const [yearly, setYearly] = useState(true);

  return (
    <SiteShell>
      <section className={styles.head}>
        <div className="site-wrap" data-enter>
          <p className="site-eyebrow">Planned pricing</p>
          <h1 className="site-h1">Priced per company, not per invoice.</h1>
          <p className="site-lead">
            These are the plans we intend to offer. Billing is not switched on, so
            nothing is charged today, and every account gets everything built so
            far. Features marked &ldquo;coming&rdquo; are not available yet.
          </p>

          <div className={styles.toggle} role="group" aria-label="Billing period">
            <button data-on={!yearly} onClick={() => setYearly(false)} aria-pressed={!yearly}>
              Monthly
            </button>
            <button data-on={yearly} onClick={() => setYearly(true)} aria-pressed={yearly}>
              Yearly
              <span className={styles.save}>2 months free</span>
            </button>
          </div>
        </div>
      </section>

      <section className="site-section" data-tone="paper">
        <div className="site-wrap">
          <div className={styles.plans}>
            {PLANS.map((plan) => (
              <article key={plan.id} className={styles.plan}>
                <h2 className={styles.planName}>{plan.name}</h2>
                <p className={styles.planLine}>{plan.line}</p>

                <div className={styles.price}>
                  {plan.monthly === null ? (
                    <span className={styles.custom}>Not priced yet</span>
                  ) : (
                    <>
                      <span className={styles.currency}>₹</span>
                      <span className={styles.amount}>
                        {((yearly ? plan.yearly : plan.monthly) ?? 0).toLocaleString('en-IN')}
                      </span>
                      <span className={styles.period}>{yearly ? '/year' : '/month'}</span>
                    </>
                  )}
                </div>
                <p className={styles.tax}>{plan.monthly === null ? 'Planned' : 'Planned · plus 18% GST'}</p>

                <Link to="/sign-up">
                  <Button fullWidth>Start free</Button>
                </Link>

                <ul className={styles.limits}>
                  {plan.limits.map((limit) => (
                    <li key={limit}>{limit}</li>
                  ))}
                </ul>

                <ul className={styles.features}>
                  {plan.features.map((feature) =>
                    feature.startsWith('Everything in') ? (
                      <li key={feature}>{feature}, plus</li>
                    ) : BUILT.has(feature) ? (
                      <li key={feature}>
                        <Icons.check size={13} />
                        <span>{feature}</span>
                      </li>
                    ) : (
                      <li key={feature} data-coming>
                        <span>{feature}</span>
                        <span className={styles.coming}>Coming</span>
                      </li>
                    ),
                  )}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section">
        <div className="site-wrap">
          <h2 className="site-h2">Straight answers</h2>
          <div className={styles.faq}>
            <Faq q="What does Vahi cost today?">
              Nothing. There is no billing in Vahi yet, so no card is asked for
              and no plan has to be chosen.
            </Faq>
            <Faq q="Can I import from Tally?">
              Not yet. For now, customers, suppliers and items are added by hand.
            </Faq>
            <Faq q="Can my accountant have their own login?">
              Not yet. Each account has one user today. Your accountant can work
              from the reports, which download as CSV.
            </Faq>
            <Faq q="Can I get my data out?">
              Every report downloads as CSV and every invoice prints from your
              browser. A single export of everything is not built yet.
            </Faq>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}

function Faq({ q, children }: { readonly q: string; readonly children: React.ReactNode }) {
  return (
    <details className={styles.faqItem}>
      <summary>{q}</summary>
      <p>{children}</p>
    </details>
  );
}
