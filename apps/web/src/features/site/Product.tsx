import { Link } from '../../ui/primitives/Link.tsx';
import { useState } from 'react';
import { Button } from '../../ui/primitives/Button.tsx';
import { SiteShell } from './SiteShell.tsx';
import styles from './Product.module.css';

/**
 * Product deep-dive (PRD §6.1), as tabbed modules.
 *
 * Each tab describes something the build actually does. Where a module is not
 * built yet it is not listed — a product page that describes software which does
 * not exist is the fastest way to lose the buyer at the demo.
 */
const MODULES = [
  {
    id: 'billing',
    name: 'Billing',
    lead: 'Raise a tax invoice that posts to a real double-entry ledger.',
    points: [
      ['Gapless numbering', 'Allocated under a row lock inside the posting transaction, so a failed save returns the number rather than leaving a hole.'],
      ['Tax computed, not typed', 'Place of supply decides CGST/SGST against IGST, line by line, as you type.'],
      ['Round-off that balances', 'The difference goes to a round-off account, so the journal still agrees to the paisa.'],
      ['Prints as a tax invoice', 'Supplier GSTIN, HSN per line, place of supply and the amount in words, as Rule 46 asks.'],
    ],
  },
  {
    id: 'books',
    name: 'Books',
    lead: 'One ledger. No separate reporting store to reconcile against it.',
    points: [
      ['Every party is a ledger account', 'So a customer statement is a ledger query, not a subsystem that can disagree with the books.'],
      ['Posted is final', 'Update and delete are revoked on journal lines at the database level.'],
      ['Statements from the same ledger', 'Trial balance, profit and loss, balance sheet and receivables ageing, each with a CSV download.'],
      ['Fixed assets and depreciation', 'Companies Act depreciation posts to your books. Income-tax depreciation is worked out beside it and never mixed in.'],
      ['Schedule III chart of accounts', 'Seeded on day one, grouped so the balance sheet comes out in the statutory shape.'],
    ],
  },
  {
    id: 'compliance',
    name: 'GST',
    lead: 'Your returns, worked out from your books. You file them on the GST portal.',
    points: [
      ['Effective-dated rates', 'A rate change is data with a date, not a code release. The database makes overlapping periods impossible.'],
      ['GSTIN validated on entry', 'Check digit verified before the party is saved, because a mistyped GSTIN becomes a mismatched return two weeks later.'],
      ['Input credit and reverse charge', 'Credit on a purchase is booked as an asset. Reverse charge books both the liability and the claim.'],
      ['GSTR-1 and GSTR-3B, box by box', 'Prepared from posted bills for the month or quarter, with a CSV for each table. Close the period once you file, and nothing can be posted into it.'],
      ['Not here yet', 'Filing from inside Vahi, e-invoicing, e-way bills and GSTR-2B matching are planned and not available today.'],
    ],
  },
  {
    id: 'platform',
    name: 'Platform',
    lead: 'The parts you only notice when they are missing.',
    points: [
      ['Tenant isolation in the database', 'Row-level security, forced, with the app connecting as a role that cannot bypass it. An unscoped query returns nothing.'],
      ['A hash-chained audit trail', 'Every change linked to the one before. The application has no permission to edit it.'],
      ['Safe retries', 'Every mutation takes an idempotency key, so a timeout and a retry cannot produce two invoices.'],
      ['Encrypted where it matters', 'Two-factor secrets, sign-up phone numbers and the PANs of your customers and suppliers are encrypted before they are stored.'],
    ],
  },
] as const;

export function Product() {
  const [active, setActive] = useState<(typeof MODULES)[number]['id']>('billing');
  const current = MODULES.find((m) => m.id === active)!;

  return (
    <SiteShell>
      <section className={styles.head}>
        <div className="site-wrap" data-enter>
          <p className="site-eyebrow">Product</p>
          <h1 className="site-h1">
            The discipline of a ledger, <span className="site-serif">without the ceremony.</span>
          </h1>
          <p className="site-lead">
            Vahi is one system. Sales, purchases and payments all write to the same
            ledger, and the reports read from it. There is nothing in between to
            reconcile.
          </p>
        </div>
      </section>

      <section className="site-section" data-tone="paper">
        <div className="site-wrap">
          <div className={styles.tabs} role="tablist" aria-label="Modules">
            {MODULES.map((module) => (
              <button
                key={module.id}
                role="tab"
                aria-selected={module.id === active}
                data-on={module.id === active}
                onClick={() => setActive(module.id)}
              >
                {module.name}
              </button>
            ))}
          </div>

          <div className={styles.panel} role="tabpanel">
            <h2 className="site-h2">{current.lead}</h2>
            <dl className={styles.points}>
              {current.points.map(([term, detail]) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd>{detail}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <section className="site-section">
        <div className="site-wrap">
          <div className={styles.close}>
            <h2 className="site-h2">See it with your own numbers.</h2>
            <p className="site-lead">
              Add your GSTIN and raise one invoice. That is usually enough to tell
              whether this is right for you.
            </p>
            <Link to="/sign-up">
              <Button variant="primary">Start free</Button>
            </Link>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
