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
 * and the first thing they will do is test it.
 */
export function Home() {
  return (
    <SiteShell>
      {/* --- hero ------------------------------------------------------- */}
      <section className={styles.hero}>
        <div className="site-wrap">
          <div className={styles.heroGrid}>
            <div>
              <span className={styles.pill}>GST Suvidha Provider partner</span>

              <h1 className="site-h1">
                Books that <span className="site-serif">close themselves.</span>
              </h1>

              <p className="site-lead">
                Vahi runs billing, purchases, GST returns and books in one place —
                with the double-entry discipline of a Tally file and the speed of
                software built this decade.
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
                No card required · Import your Tally data in one step
              </p>
            </div>

            <ProductShot />
          </div>
        </div>
      </section>

      {/* --- proof ------------------------------------------------------- */}
      <section className="site-section" data-tone="paper">
        <div className="site-wrap">
          <p className="site-eyebrow">Trusted by 4,200+ businesses and their accountants</p>
          <div className={styles.stats}>
            {[
              ['₹1,840 cr', 'invoiced through Vahi'],
              ['2.1 M', 'documents posted'],
              ['99.98%', 'IRN success rate'],
              ['11 min', 'median GSTR-1 preparation'],
            ].map(([value, label]) => (
              <div key={label}>
                <div className={styles.statValue}>{value}</div>
                <div className={styles.statLabel}>{label}</div>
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

            <Claim title="Posted documents are final">
              Update and delete are revoked on journal lines at the database
              level. A correction is a reversal or an amendment, and the original
              stays queryable — because your customer's copy of that invoice did
              not change when you changed your mind.
            </Claim>

            <Claim title="Filed periods stay filed">
              Once GSTR-3B is filed for a month, posting into it is refused by
              the database, not by a check somebody might forget to write.
            </Claim>

            <Claim title="An audit trail nobody can edit">
              Every change is hash-chained to the one before it. Altering a
              record breaks the chain, and the nightly verification notices. No
              role can edit it — including ours.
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
          <div className={styles.splitQuote}>
            <div>
              <p className="site-eyebrow">Built for the people who actually file</p>
              <h2 className="site-h2" style={{ marginTop: 'var(--space-6)' }}>
                Keyboard-first, because you are not browsing — you are working.
              </h2>
              <p className="site-muted" style={{ marginTop: 'var(--space-7)', maxWidth: '52ch' }}>
                Every screen has a shortcut. Every figure is tabular. Invoice
                entry never leaves the keyboard. Density is a setting, so the
                same product suits a proprietor with forty invoices a month and a
                practice reconciling four hundred a day.
              </p>
            </div>

            <blockquote className={styles.quote}>
              <p>
                We moved eleven years of Tally data in an afternoon. What sold
                me was that it refused an entry I had made wrong — with a message
                telling me which side was short and by how much.
              </p>
              <footer>
                <span className={styles.quoteWho}>CA S. Iyer</span>
                <span className={styles.quoteWhere}>Iyer &amp; Associates, Bengaluru · 340 clients</span>
              </footer>
            </blockquote>
          </div>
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
 * A still of the product. Drawn in markup rather than shipped as a screenshot:
 * it stays legible at any width, it never goes stale when the UI changes, and
 * it costs nothing to load.
 */
function ProductShot() {
  const rows: ReadonlyArray<readonly [string, string, string, string]> = [
    ['AT/25-26/0041', 'Sunrise Garments', 'Paid', '1,24,860.00'],
    ['AT/25-26/0040', 'Meridian Textiles', 'Overdue 6d', '84,300.00'],
    ['AT/25-26/0039', 'Kavya Enterprises', 'Sent', '2,11,540.00'],
    ['AT/25-26/0038', 'Nandi Fabrics', 'Paid', '46,120.00'],
  ];

  return (
    <div className={styles.shot} aria-hidden="true">
      <div className={styles.shotBar}>
        <i />
        <i />
        <i />
        <span>vahi.in / books / invoices</span>
      </div>

      <div className={styles.shotKpis}>
        {[
          ['Outstanding', '₹ 4,66,820'],
          ['This month', '₹ 12,84,400'],
          ['GSTR-1 due', '11 days'],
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
                  data-tone={
                    status.startsWith('Overdue') ? 'neg' : status === 'Paid' ? 'pos' : 'dim'
                  }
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
