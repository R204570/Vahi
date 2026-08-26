// Product deep-dive · GST compliance · Integrations
function SiteProduct({ go }) {
  const [tab, setTab] = React.useState("billing");
  const modules = {
    billing: {
      title: "Billing",
      lead: "Raise a compliant tax invoice without leaving the keyboard. Vahi resolves HSN, tax rate and place of supply as you type the item.",
      rows: [["Voucher types", "Tax invoice, bill of supply, credit and debit notes, delivery challan, quotation, proforma."],
        ["Tax engine", "Intra vs inter-state split, RCM, TDS 194Q, TCS 206C, cess, and rounding as per Rule 46."],
        ["Series", "Per-branch numbering with financial-year reset and gap detection."],
        ["Delivery", "Email, WhatsApp and print in one action, with a payment link on the PDF."]]
    },
    purchases: {
      title: "Purchases",
      lead: "Vendor bills carry their GSTR-2B match state from the moment they are entered, so ITC exposure is visible before the return window closes.",
      rows: [["Bill entry", "Item or expense-ledger mode, landed-cost apportionment, and duplicate-bill detection on GSTIN + bill number."],
        ["2B matching", "Automatic match on GSTIN, bill number, date and taxable value with a tolerance you set."],
        ["ITC rules", "Hold, claim or reverse per bill, with Rule 42/43 apportionment for exempt turnover."],
        ["Payables", "Ageing by due date, part payments, and batch payment files for HDFC, ICICI and Axis."]]
    },
    books: {
      title: "Books",
      lead: "Every document posts a voucher. Nothing in Vahi exists outside the ledger, which is what makes an audit short.",
      rows: [["Masters", "Groups, ledgers, cost centres, and multi-GSTIN branches under one company."],
        ["Banking", "Statement import, feed-based reconciliation, rule learning, and cheque register."],
        ["Statements", "Party ledger with running balance, trial balance, day book, and a locked-period control."],
        ["Closing", "Year-end closing entries, opening balance carry-forward, and audit trail per Rule 11(g)."]]
    },
    stock: {
      title: "Inventory",
      lead: "Stock that ties to the ledger. Valuation flows into your P&L without a separate reconciliation.",
      rows: [["Tracking", "Batch, expiry, serial and godown-level stock with transfer vouchers."],
        ["Valuation", "FIFO or weighted average, applied consistently across periods."],
        ["Planning", "Reorder levels, lead-time buffers, and a purchase suggestion list."],
        ["Masters", "HSN-linked item masters with UQC codes accepted by the GST portal."]]
    }
  };
  const m = modules[tab];
  return (
    <>
      <Sec style={{borderTop: 0}}>
        <div style={{maxWidth: "36ch"}}>
          <div className="eyebrow">Product</div>
          <h1 className="h1" style={{marginTop: 12, fontSize: "clamp(30px,3.6vw,44px)"}}>Four modules, one set of entries.</h1>
        </div>
        <p className="lead">Billing, purchases, books and inventory are not integrations of each other. They are views of the same ledger, which is why your return, your balance sheet and your stock value never disagree.</p>
      </Sec>

      <Sec tone="paper" tight>
        <div style={{display: "flex", gap: 6, marginBottom: 26, flexWrap: "wrap"}}>
          {Object.entries(modules).map(([k, v]) => (
            <button key={k} className={"b" + (tab === k ? " p" : "")} onClick={() => setTab(k)}>{v.title}</button>
          ))}
        </div>
        <div className="split" style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 48, alignItems: "start"}}>
          <div>
            <h2 className="h2">{m.title}</h2>
            <p className="lead">{m.lead}</p>
            <div className="flist" style={{marginTop: 26}}>
              {m.rows.map(([k, v], i) => (
                <div key={i} style={{gridTemplateColumns: "120px 1fr", gap: 22}}>
                  <div className="k">{k}</div><div className="v">{v}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="shot">
            <div className="shot-bar"><i/><i/><i/><span>vahi.in / {tab}</span></div>
            <div style={{padding: 18, display: "grid", gap: 10}}>
              {[0, 1, 2, 3, 4, 5].map(i => (
                <div key={i} style={{display: "grid", gridTemplateColumns: "1fr 90px 70px", gap: 12, alignItems: "center", paddingBottom: 10, borderBottom: i < 5 ? "1px solid var(--rule)" : "0"}}>
                  <div style={{height: 8, background: "var(--paper-2)", borderRadius: 2, width: `${60 + (i * 7) % 38}%`}}/>
                  <div className="mono" style={{fontSize: 11, color: "var(--ink-3)", textAlign: "right"}}>{["18%", "18%", "28%", "18%", "12%", "5%"][i]}</div>
                  <div className="mono" style={{fontSize: 11.5, textAlign: "right", color: "var(--navy)"}}>{["₹3.2L", "₹1.8L", "₹94K", "₹72K", "₹46K", "₹18K"][i]}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Sec>

      <Sec>
        <SecHead eyebrow="Beyond the modules" title="The parts you only notice when they are missing" />
        <div className="g3">
          <Card title="Roles and approvals">Maker–checker on vouchers above a value you set, per-branch access, and a read-only role for your auditor.</Card>
          <Card title="Audit trail">Every edit keeps the prior version with user, timestamp and IP, as required for Rule 11(g) reporting.</Card>
          <Card title="Locked periods">Close a month and it stays closed. Back-dated entries need an explicit unlock with a reason.</Card>
          <Card title="Bulk operations">Import 5,000 invoices from Excel, revalue stock, or re-run 2B matching across a quarter in one job.</Card>
          <Card title="Document store">Attach the PO, LR and e-way bill to the voucher. Search finds documents by party, amount or GSTIN.</Card>
          <Card title="Offline-tolerant entry">Voucher entry keeps working on a dropped connection and syncs when the line returns.</Card>
        </div>
      </Sec>

      <CTA go={go} title="See it against your own data." sub="Bring a month of invoices and purchase bills. We will load them into a sandbox company before the call." primary="Start 14-day trial" />
    </>
  );
}

function SiteGst({ go }) {
  return (
    <>
      <Sec style={{borderTop: 0}}>
        <div className="split" style={{display: "grid", gridTemplateColumns: "1.15fr 1fr", gap: 52, alignItems: "start"}}>
          <div>
            <div className="eyebrow">GST compliance</div>
            <h1 className="h1" style={{marginTop: 12, fontSize: "clamp(30px,3.6vw,44px)"}}>Filing is a report, not a project.</h1>
            <p className="lead">GSTR-1 and 3B are generated from the vouchers you already posted, validated against the portal schema, and filed through our GSP connection. Nothing is re-keyed.</p>
            <div style={{display: "flex", gap: 10, marginTop: 26}}>
              <button className="b p" onClick={() => go("signup")}>Start free trial</button>
              <button className="b" onClick={() => go("contact")}>Talk to a compliance specialist</button>
            </div>
          </div>
          <div className="card flat">
            <div className="eyebrow" style={{marginBottom: 14}}>Return calendar — FY 2026-27</div>
            {[["GSTR-1", "11 Jun 2026", "Ready", "pos"], ["GSTR-3B", "20 Jun 2026", "In review", "warn"], ["GSTR-2B recon", "14 Jun 2026", "9 mismatches", "warn"], ["TDS 26Q", "31 Jul 2026", "Scheduled", ""], ["GSTR-9 annual", "31 Dec 2026", "Not started", ""]].map(([r, d, s, tone]) => (
              <div key={r} style={{display: "grid", gridTemplateColumns: "1fr auto auto", gap: 14, alignItems: "center", padding: "11px 0", borderBottom: "1px solid var(--rule)"}}>
                <div style={{fontWeight: 500, fontSize: 14}}>{r}</div>
                <div className="mono" style={{fontSize: 11.5, color: "var(--ink-3)"}}>{d}</div>
                <span className={"pill" + (tone ? " " + tone : "")}>{s}</span>
              </div>
            ))}
          </div>
        </div>
      </Sec>

      <Sec tone="paper">
        <SecHead eyebrow="Statutory coverage" title="What we file and validate" />
        <FList rows={[
          ["GSTR-1", "Outward supplies", "B2B, B2C large and small, exports with and without payment, credit and debit notes, HSN summary and document series — all built from vouchers."],
          ["GSTR-3B", "Summary return", "Auto-drafted with liability, ITC claimed, reversals under Rule 42/43, and a variance note against 2B before you commit."],
          ["GSTR-2A / 2B", "ITC reconciliation", "Downloaded per period and matched on GSTIN, document number, date and taxable value. Every mismatch names the bill and the vendor."],
          ["E-invoice (IRN)", "IRP registration", "IRN and signed QR fetched on save for turnover above the threshold, with cancellation inside the 24-hour window."],
          ["E-way bill", "Movement of goods", "Generated from the invoice with vehicle, transporter ID and distance, extendable when a consignment is delayed."],
          ["GSTR-9 / 9C", "Annual return", "Assembled from the year's filed returns with the reconciliation statement your auditor certifies."]
        ]} />
      </Sec>

      <Sec>
        <div className="g3">
          <Card kicker="Before filing" title="Validation that catches portal rejections">Schema checks on GSTIN format, HSN length by turnover slab, UQC codes and place-of-supply combinations run before submission.</Card>
          <Card kicker="After filing" title="Acknowledgements stored with the period">ARN, filed JSON and portal acknowledgement are attached to the return period and retrievable for six years.</Card>
          <Card kicker="Notices" title="A reply pack for departmental queries">Pull the vouchers, ledgers and returns behind any figure into a single PDF for a scrutiny notice under Section 61.</Card>
        </div>
      </Sec>

      <CTA go={go} title="File your next 3B from Vahi." sub="Connect your GSTIN, import the quarter, and see the return draft itself before you commit to anything." />
    </>
  );
}

function SiteIntegrations({ go }) {
  const groups = [
    ["Accounting & migration", ["Tally Prime (import + ongoing sync)", "Busy", "Zoho Books export", "Excel / CSV templates", "Marg ERP"]],
    ["Banking", ["HDFC Bank", "ICICI Bank", "Axis Bank", "State Bank of India", "Kotak Mahindra", "Account Aggregator (Sahamati)"]],
    ["Payments", ["Razorpay", "PayU", "UPI collect (NPCI)", "Cashfree", "Payment links on invoice PDFs"]],
    ["Government", ["GST portal via GSP", "NIC e-invoice IRP", "E-way bill system", "TRACES (TDS)", "MCA filing exports"]],
    ["Commerce & ops", ["Shopify", "Amazon Seller Central", "Flipkart", "WooCommerce", "Unicommerce"]],
    ["Platform", ["REST API with webhooks", "Zapier", "Google Sheets add-on", "Power BI / Metabase connector", "SFTP nightly drops"]]
  ];
  return (
    <>
      <Sec style={{borderTop: 0}}>
        <div style={{maxWidth: "44ch"}}>
          <div className="eyebrow">Integrations</div>
          <h1 className="h1" style={{marginTop: 12, fontSize: "clamp(30px,3.6vw,44px)"}}>Connected where the money actually moves.</h1>
        </div>
        <p className="lead">Vahi reads your bank, files with the portal, and keeps talking to the tools your team has not agreed to give up yet.</p>
      </Sec>

      <Sec tone="paper">
        <div className="g2">
          {groups.map(([g, items]) => (
            <div className="card" key={g} style={{background: "var(--white)"}}>
              <div className="eyebrow" style={{marginBottom: 14}}>{g}</div>
              <div style={{display: "grid", gap: 0}}>
                {items.map(it => (
                  <div key={it} style={{display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid var(--rule)", fontSize: 14}}>
                    <span>{it}</span><span style={{color: "var(--pos)", display: "flex"}}><SI.Check/></span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Sec>

      <Sec>
        <SecHead eyebrow="Coming from Tally" title="Migration takes one weekend, not one quarter"
          lead="We read your company file directly — masters, opening balances, closed vouchers and stock. You get a reconciliation report comparing trial balances on both sides before you switch off Tally." />
        <Band items={[["1 wknd", "Typical cutover"], ["100%", "Voucher history retained"], ["₹0", "Migration fee"], ["2", "Trial balances reconciled"]]} />
      </Sec>

      <CTA go={go} title="Send us a company file." sub="We will return a migration report inside two business days, with the differences itemised by ledger." primary="Start free trial" secondary="Talk to migration team" />
    </>
  );
}

Object.assign(window, { SiteProduct, SiteGst, SiteIntegrations });
