// Pricing · For CAs & accountants
function SitePricing({ go }) {
  const [cycle, setCycle] = React.useState("yearly");
  const y = cycle === "yearly";
  const plans = [
    { nm: "Starter", pr: y ? "₹499" : "₹649", note: "1 GSTIN · 2 users", cta: "Start trial", feats: ["Unlimited invoices & purchase bills", "GSTR-1 and 3B filing", "E-invoice IRN + e-way bill", "Party ledgers and statements", "Bank statement import", "Email support"] },
    { nm: "Growth", pr: y ? "₹1,299" : "₹1,599", note: "3 GSTINs · 8 users", hi: true, cta: "Start trial", feats: ["Everything in Starter", "GSTR-2A/2B reconciliation", "Inventory with batch & godown", "Bank feeds with rule matching", "Approvals and locked periods", "Tally & Excel migration", "Priority support, 4-hour SLA"] },
    { nm: "Business", pr: y ? "₹2,999" : "₹3,699", note: "10 GSTINs · 25 users", cta: "Start trial", feats: ["Everything in Growth", "Multi-branch and cost centres", "Depreciation & fixed assets", "Schedule III financials", "REST API and webhooks", "Named onboarding manager"] },
    { nm: "Enterprise", pr: "Custom", note: "Unlimited GSTINs", cta: "Contact sales", feats: ["Everything in Business", "Single sign-on (SAML / OIDC)", "Private deployment region", "Custom approval workflows", "Audit support and data escrow", "99.99% uptime agreement"] }
  ];
  const rows = [
    ["Invoices per month", "Unlimited", "Unlimited", "Unlimited", "Unlimited"],
    ["GSTINs included", "1", "3", "10", "Unlimited"],
    ["Users", "2", "8", "25", "Unlimited"],
    ["GSTR-1 / 3B filing", "✓", "✓", "✓", "✓"],
    ["GSTR-2A / 2B reconciliation", "—", "✓", "✓", "✓"],
    ["Inventory & batch tracking", "—", "✓", "✓", "✓"],
    ["Depreciation schedule", "—", "—", "✓", "✓"],
    ["Approvals & audit trail", "—", "✓", "✓", "✓"],
    ["API access", "—", "—", "✓", "✓"],
    ["SSO / SAML", "—", "—", "—", "✓"],
    ["Support", "Email", "4-hr SLA", "Manager", "Dedicated"]
  ];
  return (
    <>
      <Sec style={{borderTop: 0}}>
        <div style={{display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 20}}>
          <div style={{maxWidth: "40ch"}}>
            <div className="eyebrow">Pricing</div>
            <h1 className="h1" style={{marginTop: 12, fontSize: "clamp(30px,3.4vw,42px)"}}>Priced per company, not per invoice.</h1>
            <p className="lead">Filing is included on every plan. Volume never changes your bill.</p>
          </div>
          <div>
            <div style={{display: "flex", gap: 6}}>
              <button className={"b" + (y ? " p" : "")} onClick={() => setCycle("yearly")}>Yearly · save 20%</button>
              <button className={"b" + (!y ? " p" : "")} onClick={() => setCycle("monthly")}>Monthly</button>
            </div>
            <div className="mono" style={{fontSize: 10.5, color: "var(--ink-3)", marginTop: 8, textAlign: "right"}}>Prices exclusive of 18% GST</div>
          </div>
        </div>
      </Sec>

      <Sec tight style={{borderTop: 0, paddingTop: 0}}>
        <div className="plans">
          {plans.map(p => (
            <div className={"plan" + (p.hi ? " hi" : "")} key={p.nm}>
              <div>
                <div className="nm">{p.nm}</div>
                {p.hi && <span className="pill" style={{marginTop: 6}}>Most chosen</span>}
              </div>
              <div>
                <div className="pr">{p.pr}{p.pr !== "Custom" && <small> /mo</small>}</div>
                <div className="mono" style={{fontSize: 10.5, color: "var(--ink-3)", marginTop: 4}}>{p.note}</div>
              </div>
              <button className={"b" + (p.hi ? " p" : "") + " w"} onClick={() => go(p.cta === "Contact sales" ? "contact" : "signup")}>{p.cta}</button>
              <ul>{p.feats.map(f => <li key={f}><i>—</i><span>{f}</span></li>)}</ul>
            </div>
          ))}
        </div>
      </Sec>

      <Sec tone="paper">
        <SecHead eyebrow="Compare" title="Line by line" />
        <table className="cmp">
          <thead><tr><th>Capability</th><th className="c">Starter</th><th className="c">Growth</th><th className="c">Business</th><th className="c">Enterprise</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r[0]}>
                <td>{r[0]}</td>
                {r.slice(1).map((c, i) => <td className="c" key={i} style={{color: c === "—" ? "var(--ink-4)" : "var(--ink)"}}>{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </Sec>

      <Sec>
        <SecHead eyebrow="Questions we get" title="Before you pick a plan" />
        <div className="g2">
          {[["Is filing really included?", "Yes. GSTR-1, 3B and e-invoicing are part of the subscription on every plan, including Starter. There is no per-return or per-IRN charge."],
            ["What happens after the trial?", "The trial runs 14 days with full Growth features. If you do not subscribe, your data stays read-only for 90 days so you can export it."],
            ["Can I add a GSTIN mid-year?", "Yes, at a pro-rated ₹399 per additional GSTIN per month on Starter and Growth. Business and Enterprise include headroom."],
            ["Do you charge for my CA's access?", "No. An auditor role with read-only access to all books is free on every plan and does not count against your user limit."],
            ["Is there an on-premise option?", "Enterprise supports a private deployment in an Indian region with your own encryption keys. Talk to sales for the specifics."],
            ["How does cancellation work?", "Monthly plans stop at the end of the cycle. Yearly plans are refunded pro-rata for unused full months, minus any migration work delivered."]
          ].map(([q, a]) => (
            <div key={q} style={{paddingBottom: 20, borderBottom: "1px solid var(--rule)"}}>
              <h3 className="h3" style={{marginBottom: 8}}>{q}</h3>
              <p style={{margin: 0, color: "var(--ink-2)", fontSize: 14}}>{a}</p>
            </div>
          ))}
        </div>
      </Sec>

      <CTA go={go} title="Start on Growth for 14 days." sub="No card, no call required. Downgrade or cancel before the trial ends and nothing is charged." />
    </>
  );
}

function SiteCas({ go }) {
  return (
    <>
      <Sec style={{borderTop: 0}}>
        <div className="split" style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 52, alignItems: "center"}}>
          <div>
            <div className="eyebrow">For CAs &amp; accountants</div>
            <h1 className="h1" style={{marginTop: 12, fontSize: "clamp(30px,3.6vw,44px)"}}>Every client, one console.</h1>
            <p className="lead">Vahi's practice console lists all client companies with filing status, pending reconciliations and open queries — and the vouchers behind any figure are one click away.</p>
            <div style={{display: "flex", gap: 10, marginTop: 26}}>
              <button className="b p" onClick={() => go("signup")}>Create a practice account</button>
              <button className="b" onClick={() => go("contact")}>Partner programme</button>
            </div>
            <div className="mono" style={{fontSize: 11, color: "var(--ink-3)", marginTop: 14}}>Free for practices · You pay nothing, clients hold their own subscriptions</div>
          </div>
          <div className="shot">
            <div className="shot-bar"><i/><i/><i/><span>vahi.in / practice / clients</span></div>
            <table className="mini-tbl">
              <thead><tr><th>Client</th><th>GSTIN</th><th>3B status</th><th style={{textAlign: "right"}}>2B gaps</th></tr></thead>
              <tbody>
                {[["Aarya Trading Co.", "27AABCV…1Z9", "Filed", "0"],
                  ["Surya Polymers", "27AAFCS…1ZL", "In review", "3"],
                  ["Meghraj Steel", "24AAACM…1ZP", "Draft", "9"],
                  ["Kshitij Hardware", "29AAGCK…1Z2", "Filed", "0"],
                  ["Hari Om Industries", "29HARIO…1Z9", "Data pending", "—"],
                  ["Brahmos Auto Parts", "07BRAHM…1ZS", "Filed", "1"]].map(r => (
                  <tr key={r[0]}>
                    <td style={{color: "var(--ink)"}}>{r[0]}</td>
                    <td className="mono" style={{fontSize: 11}}>{r[1]}</td>
                    <td><span className="mono" style={{fontSize: 10.5, color: r[2] === "Filed" ? "var(--pos)" : r[2] === "Data pending" ? "var(--neg)" : "var(--warn)"}}>{r[2]}</span></td>
                    <td className="n">{r[3]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Sec>

      <Sec tone="paper">
        <SecHead eyebrow="Practice workflow" title="Built around the return calendar" />
        <div className="g3">
          <Card kicker="Week 1" title="Chase data, not clients">Missing-document requests go out per client with a checklist. Status updates as they upload — no follow-up email threads.</Card>
          <Card kicker="Week 2" title="Reconcile in bulk">Run 2B matching across the whole client book in one job. The queue shows only mismatches that need judgment.</Card>
          <Card kicker="Week 3" title="Review and file">Draft returns with a variance note per client, an approval step for the partner, and filing through the GSP in one action.</Card>
        </div>
        <div style={{marginTop: 26}}>
          <FList rows={[
            ["Access", "Auditor role, free on every client plan", "Read-only across books, ledgers and documents. Never counts against the client's user limit."],
            ["Queries", "Query register per client", "Raise a question against a voucher; the client answers in place and the thread stays attached to the entry."],
            ["Working papers", "Export a working-paper pack", "Trial balance, ledger scrutiny, GST reconciliation and fixed-asset schedule in one ZIP, refreshed on demand."],
            ["Billing", "Practice-branded client billing", "Bill your own fees from Vahi and keep your practice books in the same system your clients use."]
          ]} />
        </div>
      </Sec>

      <Sec>
        <div className="split" style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 48, alignItems: "center"}}>
          <div>
            <SecHead eyebrow="Partner programme" title="Referral share and a listing that sends work back"
              lead="Registered partners get 20% recurring revenue share on client subscriptions, early access to release candidates, and a listing in our advisor directory for businesses looking for help with migration." />
            <Badges items={["ICAI-friendly terms", "No lock-in", "Client data portability"]} />
          </div>
          <Band items={[["340", "Practices onboarded"], ["20%", "Recurring share"], ["4 hr", "Partner support SLA"], ["Free", "Practice licence"]]} />
        </div>
      </Sec>

      <CTA go={go} title="Bring your first three clients across." sub="We handle migration for them at no charge, and you keep the working papers you already produced." primary="Create practice account" secondary="Talk to partnerships" />
    </>
  );
}

Object.assign(window, { SitePricing, SiteCas });
