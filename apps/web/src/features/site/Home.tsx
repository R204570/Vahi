import { Link } from '../../ui/primitives/Link.tsx';
import { Button } from '../../ui/primitives/Button.tsx';
import { SiteShell } from './SiteShell.tsx';
import styles from './Home.module.css';

/**
 * The landing page.
 *
 * The claims below are the ones this build can actually stand behind — gapless
 * numbering under a row lock, a database that refuses an unbalanced voucher, a
 * hash-chained audit trail. Marketing copy for an accounting product has to be
 * true in a way that most marketing copy does not: the buyer is an accountant,
 * and the first thing they will do is test it. No customer counts, partner
 * badges or testimonials until there are real ones to quote.
 */
export function Home() {
  return (
    <SiteShell>
      {/* --- hero ------------------------------------------------------- */}
      <section className={styles.hero}>
        <div className="site-wrap">
          <div className={styles.heroGrid}>
            <div data-enter>
              <span className={styles.pill}>Made for Indian GST</span>

              <h1 className="site-h1">
                Books that <span className="site-serif">close themselves.</span>
              </h1>

              <p className="site-lead">
                Vahi keeps your invoices, purchase bills, payments and books in one
                place. Every document posts to a double-entry ledger as you save it.
              </p>

              <div className={styles.heroActions}>
                <Link to="/sign-up">
                  <Button variant="primary">Start free</Button>
                </Link>
                <Link to="/product">
                  <Button variant="default">See how it works</Button>
                </Link>
              </div>

              <p className={styles.heroNote}>
                No card required
              </p>
            </div>

            <ProductShot />
          </div>
        </div>
      </section>

      {/* --- what it does today ------------------------------------------ */}
      <section className="site-section" data-tone="paper">
        <div className="site-wrap">
          <p className="site-eyebrow">What you can do today</p>
          <div className={styles.stats}>
            {[
              ['Sales', 'GST invoices, with CGST, SGST and IGST worked out for you'],
              ['Purchases', 'Supplier bills, with the input credit booked'],
              ['Payments', 'Money in and out, matched to the bills it settles'],
              ['Assets', 'What you own, with its depreciation for your books and for income tax'],
              ['Reports', 'Trial balance, profit and loss, balance sheet, ageing'],
            ].map(([value, label]) => (
              <div key={value}>
                <h2 className={styles.statValue}>{value}</h2>
                <p className={styles.statLabel}>{label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --- the argument ------------------------------------------------ */}
      <section className="site-section">
        <div className="site-wrap">
          <p className="site-eyebrow">Why it holds up</p>
          <h2 className="site-h2">
            Most accounting software trusts its own code. This one does not.
          </h2>
          <p className="site-lead" style={{ marginTop: 'var(--space-7)' }}>
            The rules that matter are enforced by the database, below the
            application, where a bug in a feature cannot reach them.
          </p>

          <div className={styles.cards}>
            <Claim title="Gapless numbering, by construction">
              Rule 46 wants consecutive numbers within a financial year. A
              sequence cannot deliver that — it does not roll back, so a failed
              save leaves a hole. Vahi allocates under a row lock inside the
              posting transaction, so a failure returns the number.
            </Claim>

            <Claim title="The ledger cannot go out of balance">
              Not "should not". A deferred constraint rejects any voucher whose
              debits and credits disagree, at commit, whatever the application
              believes it wrote.
            </Claim>

            <Claim title="Posted entries are final">
              Update and delete are revoked on journal lines at the database
              level. Your customer's copy of an invoice does not change, so
              neither does the entry behind it.
            </Claim>

            <Claim title="GSTINs are checked before they are saved">
              The check digit is verified as you add a customer or supplier, so a
              mistyped number is caught at your desk and not in a mismatched
              return.
            </Claim>

            <Claim title="An audit trail the app cannot rewrite">
              Every change is hash-chained to the one before it, so altering a
              record breaks the chain. The application itself has no permission to
              edit or delete one.
            </Claim>

            <Claim title="One tenant cannot see another">
              Row-level security is enforced by PostgreSQL and the application
              connects as a role that cannot bypass it. An unscoped query returns
              nothing rather than everything.
            </Claim>
          </div>
        </div>
      </section>

      {/* --- for accountants --------------------------------------------- */}
      <section className="site-section" data-tone="navy">
        <div className="site-wrap">
          <p className="site-eyebrow">Built for the people who do the entry</p>
          <h2 className="site-h2" style={{ marginTop: 'var(--space-6)' }}>
            You are not browsing. You are working.
          </h2>
          <p className="site-muted" style={{ marginTop: 'var(--space-7)', maxWidth: '62ch' }}>
            Pick items with the arrow keys and press Enter on the last line to add
            another. Figures line up in columns, so a wrong one stands out. On a
            phone the same lists become cards you can tap.
          </p>
        </div>
      </section>

      {/* --- close ------------------------------------------------------- */}
      <section className="site-section">
        <div className="site-wrap">
          <div className={styles.close}>
            <h2 className="site-h2">Start with one invoice.</h2>
            <p className="site-lead">
              Create an account, add your GSTIN, and raise a tax invoice that
              posts to a real double-entry ledger. It takes about five minutes.
            </p>
            <div className={styles.heroActions}>
              <Link to="/sign-up">
                <Button variant="primary">Start free</Button>
              </Link>
              <Link to="/pricing">
                <Button>See pricing</Button>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}

function Claim({ title, children }: { readonly title: string; readonly children: React.ReactNode }) {
  return (
    <article className={styles.claim}>
      <h3>{title}</h3>
      <p>{children}</p>
    </article>
  );
}

/**
 * A still of the product, labelled as sample data. Drawn in markup rather than
 * shipped as a screenshot: it stays legible at any width and costs nothing to
 * load. It shows only figures the dashboard and the invoice list really have.
 */
function ProductShot() {
  const rows: ReadonlyArray<readonly [string, string, string, string]> = [
    ['AT/25-26/0041', 'Sunrise Garments', 'Posted', '1,24,860.00'],
    ['AT/25-26/0040', 'Meridian Textiles', 'Posted', '84,300.00'],
    ['AT/25-26/0039', 'Kavya Enterprises', 'Posted', '2,11,540.00'],
    ['AT/25-26/0038', 'Nandi Fabrics', 'Posted', '46,120.00'],
  ];

  return (
    <div className={styles.shot} aria-hidden="true">
      <div className={styles.shotBar}>
        <i />
        <i />
        <i />
        <span>Invoices · sample data</span>
      </div>

      <div className={styles.shotKpis}>
        {[
          ['Sales this year', '₹ 4,66,820'],
          ['Tax collected', '₹ 22,229'],
          ['Documents posted', '4'],
        ].map(([label, value]) => (
          <div key={label}>
            <div className={styles.shotKpiLabel}>{label}</div>
            <div className={styles.shotKpiValue}>{value}</div>
          </div>
        ))}
      </div>

      <table className={styles.shotTable}>
        <tbody>
          {rows.map(([number, party, status, amount]) => (
            <tr key={number}>
              <td className={styles.shotMono}>{number}</td>
              <td>{party}</td>
              <td>
                <span
                  className={styles.shotStatus}
                  data-tone="pos"
                >
                  {status}
                </span>
              </td>
              <td className={styles.shotAmount}>{amount}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
