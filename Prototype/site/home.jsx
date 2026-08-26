// Home landing
function SiteHome({ go }) {
  return (
    <>
      <section className="sec" style={{borderTop: 0, paddingBottom: 60}}>
        <div className="wrap">
          <div className="split" style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 56, alignItems: "center"}}>
            <div>
              <span className="pill">GST Suvidha Provider partner</span>
              <h1 className="h1" style={{marginTop: 18}}>The ledger your<br/>CA signs off on.</h1>
              <p className="lead">Vahi runs billing, purchases, GST returns and books in one place — with the double-entry discipline of a Tally file and the speed of software built this decade.</p>
              <div style={{display: "flex", gap: 10, marginTop: 28}}>
                <button className="b p lg" onClick={() => go("signup")}>Start 14-day trial <SI.Arrow/></button>
                <button className="b lg" onClick={() => go("contact")}>Book a demo</button>
              </div>
              <div className="mono" style={{fontSize: 11, color: "var(--ink-3)", marginTop: 16}}>No card required · Import your Tally data in one step</div>
            </div>
            <div className="shot">
              <div className="shot-bar"><i/><i/><i/><span>vahi.in / books / invoices</span></div>
              <div className="hero-kpis" style={{padding: "14px 16px", borderBottom: "1px solid var(--rule)", display: "flex", flexWrap: "wrap", gap: 26}}>
                {[["Receivable", "₹12.4L"], ["Payable", "₹8.2L"], ["GST payable", "₹1.86L"], ["Cash", "₹19.3L"]].map(([l, v]) => (
                  <div key={l}>
                    <div className="mono" style={{fontSize: 9.5, letterSpacing: ".09em", textTransform: "uppercase", color: "var(--ink-3)"}}>{l}</div>
                    <div className="mono" style={{fontSize: 17, color: "var(--navy)", marginTop: 3}}>{v}</div>
                  </div>
                ))}
              </div>
              <table className="mini-tbl">
                <thead><tr><th>Invoice</th><th>Client</th><th>Status</th><th style={{textAlign: "right"}}>Amount</th></tr></thead>
                <tbody>
                  {[["INV-2451", "Surya Polymers", "Overdue 12d", "₹3,27,440"],
                    ["INV-2450", "Meghraj Steel", "Sent", "₹3,12,400"],
                    ["INV-2449", "Brahmos Auto", "Paid", "₹2,64,880"],
                    ["INV-2448", "Northwind Logistics", "Paid", "₹2,21,150"],
                    ["INV-2447", "Kshitij Hardware", "Draft", "₹46,280"]].map(r => (
                    <tr key={r[0]}>
                      <td className="mono" style={{color: "var(--ink)"}}>{r[0]}</td>
                      <td>{r[1]}</td>
                      <td><span className="mono" style={{fontSize: 10.5, color: r[2].startsWith("Overdue") ? "var(--neg)" : r[2] === "Paid" ? "var(--pos)" : "var(--ink-3)"}}>{r[2]}</span></td>
                      <td className="n">{r[3]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <Sec tight tone="paper">
        <div className="eyebrow" style={{marginBottom: 18}}>Trusted by 4,200+ businesses and their accountants</div>
        <Logos names={["Surya Polymers", "Meghraj Steel", "Kshitij Hardware", "Brahmos Auto", "Northwind Logistics", "Saraswati Chem"]} />
      </Sec>

      <Sec>
        <SecHead eyebrow="Why teams switch" title="One ledger, from quotation to annual return"
          lead="Most Indian businesses run billing in one tool, GST in another and books in a third. Vahi keeps all three on the same set of entries, so the return you file matches the invoice you raised." />
        <div className="g3">
          <Card kicker="Billing" title="Invoice in under 20 seconds">Keyboard-first entry with HSN lookup, place-of-supply logic and automatic CGST/SGST/IGST split. E-invoice IRN and e-way bill generated on save.</Card>
          <Card kicker="Books" title="Real double entry, not a spreadsheet">Every voucher posts to a ledger. Party statements, trial balance, P&amp;L and balance sheet stay live — no month-end rebuild.</Card>
          <Card kicker="Compliance" title="GSTR-1, 3B and 2B reconciled">Returns build themselves from your vouchers. 2A/2B matching flags the ITC at risk before you file, not after.</Card>
        </div>
      </Sec>

      <Sec tone="paper">
        <div className="split" style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 56, alignItems: "center"}}>
          <div>
            <SecHead eyebrow="Built for the way you already work" title="Dense screens, because your day is dense"
              lead="No dashboards full of decoration. Vahi shows the numbers at the density of a ledger page, with keyboard shortcuts for every voucher type — the muscle memory of Tally, without the install." />
            <div className="badges" style={{marginTop: 4}}>
              {["Tally import", "Excel import", "Keyboard-first", "Multi-GSTIN", "Multi-branch"].map(t => <span className="badge" key={t}>{t}</span>)}
            </div>
          </div>
          <Band items={[["20 s", "Average invoice entry"], ["₹0", "Return filing add-on"], ["11", "Statutory reports"], ["99.97%", "Uptime, trailing 12 mo"]]} />
        </div>
      </Sec>

      <Sec>
        <SecHead eyebrow="Coverage" title="What Vahi replaces" />
        <FList rows={[
          ["Sales", "Invoices, credit notes, quotations", "Recurring bills, part payments, TDS and TCS handling, multi-currency export invoices with LUT tracking."],
          ["Purchases", "Bills, debit notes, RCM", "Vendor bill entry with 2B match state on every row, ITC hold rules, and payment scheduling by due date."],
          ["Books", "Ledgers, journals, banking", "Bank feeds and statement import with rule-based reconciliation, cash books, and per-party statements a CA can audit."],
          ["Stock", "Inventory and HSN masters", "Batch and godown tracking, reorder alerts, landed cost, and stock valuation on FIFO or weighted average."],
          ["Returns", "GSTR-1, 3B, 2A/2B, e-invoice", "Prepared from your vouchers, validated against portal schemas, filed through our GSP connection."],
          ["Reports", "P&L, balance sheet, depreciation", "Schedule III formats, comparative periods, and a depreciation schedule under both Companies Act and Income Tax Act."]
        ]} />
      </Sec>

      <Sec tone="paper">
        <div className="split" style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 48}}>
          <div className="card" style={{background: "var(--white)"}}>
            <div className="eyebrow">Client since 2024</div>
            <p style={{fontSize: 19, lineHeight: 1.5, color: "var(--ink)", margin: "14px 0 18px", letterSpacing: "-.01em"}}>
              We moved eleven GSTINs onto Vahi over one weekend. The first 3B after the move needed no manual adjustment, which had never happened before.
            </p>
            <div className="mono" style={{fontSize: 11, color: "var(--ink-3)"}}>R. KULKARNI · FINANCE CONTROLLER, AARYA TRADING CO.</div>
          </div>
          <div className="card" style={{background: "var(--white)"}}>
            <div className="eyebrow">Practice, 340 clients</div>
            <p style={{fontSize: 19, lineHeight: 1.5, color: "var(--ink)", margin: "14px 0 18px", letterSpacing: "-.01em"}}>
              The client console is the part that matters to us. One list, filing status per GSTIN, and the vouchers behind every figure are one click away.
            </p>
            <div className="mono" style={{fontSize: 11, color: "var(--ink-3)"}}>CA S. IYER · IYER &amp; ASSOCIATES, BENGALURU</div>
          </div>
        </div>
      </Sec>

      <CTA go={go} title="Move your books this month."
        sub="Import from Tally or Excel, verify your GSTIN, and raise your first compliant invoice the same day. Migration help is included on every plan." />
    </>
  );
}
window.SiteHome = SiteHome;
