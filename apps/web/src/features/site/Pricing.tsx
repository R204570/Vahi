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
 */
interface Plan {
  readonly id: string;
  readonly name: string;
  /** null means "priced by conversation" — the practice tier. */
  readonly monthly: number | null;
  readonly yearly: number | null;
  readonly line: string;
  readonly highlight?: boolean;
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
    features: ['Invoices and credit notes', 'Purchase bills and ITC', 'GSTR-1 and 3B preparation', 'Bank import'],
  },
  {
    id: 'business',
    name: 'Business',
    monthly: 1499,
    yearly: 14990,
    line: 'A growing firm with someone on the books.',
    highlight: true,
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
        <div className="site-wrap">
          <p className="site-eyebrow">Pricing</p>
          <h1 className="site-h1">Priced per company, not per invoice.</h1>
          <p className="site-lead">
            Billing software that charges by document penalises you for growing.
            Every plan below has a document allowance you will not think about
            after the first month.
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
              <article key={plan.id} className={styles.plan} data-highlight={plan.highlight || undefined}>
                {plan.highlight && <span className={styles.badge}>Most chosen</span>}

                <h2 className={styles.planName}>{plan.name}</h2>
                <p className={styles.planLine}>{plan.line}</p>

                <div className={styles.price}>
                  {plan.monthly === null ? (
                    <span className={styles.custom}>Talk to us</span>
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
                <p className={styles.tax}>Plus 18% GST</p>

                <Link to="/sign-up">
                  <Button variant={plan.highlight ? 'primary' : 'default'} fullWidth>
                    {plan.monthly === null ? 'Book a call' : 'Start free'}
                  </Button>
                </Link>

                <ul className={styles.limits}>
                  {plan.limits.map((limit) => (
                    <li key={limit}>{limit}</li>
                  ))}
                </ul>

                <ul className={styles.features}>
                  {plan.features.map((feature) => (
                    <li key={feature}>
                      <Icons.check size={13} />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section">
        <div className="site-wrap">
          <h2 className="site-h2">Questions people actually ask</h2>
          <div className={styles.faq}>
            <Faq q="What happens if I go over the document allowance?">
              Nothing breaks. You keep invoicing and we tell you, and if it keeps
              happening we will suggest the next plan. Blocking someone from
              raising an invoice because of a billing threshold would be an
              indefensible way to treat a customer.
            </Faq>
            <Faq q="Can I import from Tally?">
              Yes — a `.900` or `.tsf` backup, in one step, on every plan
              including the free trial. Migration is not an upsell.
            </Faq>
            <Faq q="Do auditor seats count towards the user limit?">
              No. A read-only auditor is free on every plan. Charging for the
              person who checks your books is a bad incentive.
            </Faq>
            <Faq q="What happens to my data if I leave?">
              You export it — documents, ledgers and the audit trail — in a form
              another system can read. It is your ledger. We hold a copy.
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
