// Clients (receivables) + Vendors (payables) + party detail
function PartyBook({ ctx, role }) {
  const D = window.VAHI_DATA;
  const c = ctx.currency;
  const sym = symbol(c);
  const fx = c === "INR" ? 1 : 1 / 83;
  const isClient = role === "client";
  const rows = D.parties.filter(p => p.type === (isClient ? "Customer" : "Supplier"));
  const [tab, setTab] = React.useState("all");
  const filtered = rows.filter(p => tab === "all" || (tab === "overdue" ? p.flag === "overdue" : p.flag !== "overdue"));
  const total = rows.reduce((s, p) => s + Math.abs(p.balance), 0);
  const overdue = rows.filter(p => p.flag === "overdue").reduce((s, p) => s + Math.abs(p.balance), 0);

  return (
    <div className="page" data-screen-label={isClient ? "07 Clients" : "08 Vendors"}>
      <div className="page-head">
        <div>
          <h1 className="page-title">{isClient ? "Clients" : "Vendors"}<span className="num">{rows.length} {isClient ? "ACCOUNTS RECEIVABLE" : "ACCOUNTS PAYABLE"}</span></h1>
          <div className="page-sub">{isClient
            ? "Sales ledgers, credit limits and collection ageing — one record per client"
            : "Purchase ledgers, GST 2B match state and payment schedule — one record per vendor"}</div>
        </div>
        <div className="page-actions">
          <button className="btn"><Icons.Download/> Export</button>
          <button className="btn primary"><Icons.Plus/> Add {isClient ? "client" : "vendor"}</button>
        </div>
      </div>

      <div className="glance" style={{border: "1px solid var(--rule)", background: "var(--surface)", borderRadius: 8, marginBottom: 14}}>
        <div><div className="l">{isClient ? "Total receivable" : "Total payable"}</div><div className="v" style={{color: isClient ? "var(--pos)" : "var(--neg)"}}>{sym}{fmt(Math.round(total * fx), {currency: c, compact: true})}</div></div>
        <div><div className="l">{isClient ? "Overdue 30+" : "Due this week"}</div><div className="v" style={{color: "var(--neg)"}}>{sym}{fmt(Math.round((isClient ? overdue : 341970) * fx), {currency: c, compact: true})}</div></div>
        {isClient ? <>
          <div><div className="l">Avg days to pay</div><div className="v">32 d</div></div>
          <div><div className="l">Credit exposure</div><div className="v">{sym}{fmt(Math.round(rows.reduce((s, p) => s + (p.limit || 0), 0) * fx), {currency: c, compact: true})}</div></div>
          <div><div className="l">Active (90d)</div><div className="v">24</div></div>
        </> : <>
          <div><div className="l">Spend YTD</div><div className="v">{sym}{fmt(Math.round(rows.reduce((s, p) => s + (p.spendYTD || 0), 0) * fx), {currency: c, compact: true})}</div></div>
          <div><div className="l">ITC at risk</div><div className="v" style={{color: "var(--warn)"}}>{sym}{fmt(Math.round(39312 * fx), {currency: c, compact: true})}</div></div>
          <div><div className="l">Active (90d)</div><div className="v">18</div></div>
        </>}
        <div><div className="l">New this month</div><div className="v">{isClient ? 2 : 1}</div></div>
      </div>

      <div className="tabs">
        {[["all", "All", rows.length],
          ["overdue", isClient ? "Overdue" : "Payment due", rows.filter(p => p.flag === "overdue").length],
          ["ontime", isClient ? "On time" : "Scheduled", rows.filter(p => p.flag !== "overdue").length]].map(([k, label, count]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {label} <span className="muted-mono" style={{marginLeft: 4, fontSize: 10}}>{count}</span>
          </button>
        ))}
      </div>

      <div className="card">
        <div className="card-body nopad">
          <table className="tbl">
            <thead><tr>
              <th>{isClient ? "Client" : "Vendor"}</th>
              <th>GSTIN</th>
              <th>City</th>
              <th>Terms</th>
              {isClient
                ? <><th className="right">Credit limit</th><th className="right">Receivable</th><th>Ageing</th></>
                : <><th className="right">Spend YTD</th><th className="right">Payable</th><th>GSTR-2B</th></>}
              <th style={{width: 36}}></th>
            </tr></thead>
            <tbody>
              {filtered.map(p => (
                <tr key={p.id} onClick={() => ctx.go("party-detail")} style={{cursor: "pointer"}}>
                  <td>
                    <span className="party-chip">
                      <span className="av">{p.name.split(" ").slice(0, 2).map(w => w[0]).join("")}</span>
                      <span style={{fontWeight: 500}}>{p.name}</span>
                    </span>
                  </td>
                  <td className="mono muted" style={{fontSize: 11}}>{p.gstin}</td>
                  <td className="muted">{p.city}</td>
                  <td className="mono muted">{p.terms}</td>
                  {isClient ? <>
                    <td className="num mono muted">{sym}{fmt(Math.round((p.limit || 0) * fx), {currency: c, compact: true})}</td>
                    <td className="num"><Money v={Math.round(Math.abs(p.balance) * fx)} currency={c} className="pos"/></td>
                    <td>{p.ageing > 30
                      ? <Badge tone="neg">{p.ageing} d overdue</Badge>
                      : <Badge tone="pos">{p.ageing} d</Badge>}</td>
                  </> : <>
                    <td className="num mono muted">{sym}{fmt(Math.round((p.spendYTD || 0) * fx), {currency: c, compact: true})}</td>
                    <td className="num"><Money v={Math.round(Math.abs(p.balance) * fx)} currency={c} className="neg"/></td>
                    <td>{p.match === "matched"
                      ? <Badge tone="pos">Matched</Badge>
                      : <Badge tone="warn">2B pending</Badge>}</td>
                  </>}
                  <td><Icons.Arrow/></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function ScreenClients({ ctx }) { return <PartyBook ctx={ctx} role="client"/>; }
function ScreenVendors({ ctx }) { return <PartyBook ctx={ctx} role="vendor"/>; }

function ScreenPartyDetail({ ctx }) {
  const D = window.VAHI_DATA;
  const c = ctx.currency;
  const sym = symbol(c);
  const fx = c === "INR" ? 1 : 1 / 83;
  const p = D.parties[0]; // Surya Polymers
  const [tab, setTab] = React.useState("ledger");

  return (
    <div className="page" data-screen-label="09 Client Detail">
      <div className="page-head">
        <div>
          <div className="muted-mono" style={{marginBottom: 6}}>
            <a className="linkish" onClick={() => ctx.go("clients")}>Clients</a> <span style={{color: "var(--ink-4)"}}>/</span> {p.name}
          </div>
          <div style={{display: "flex", alignItems: "center", gap: 14}}>
            <div style={{width: 48, height: 48, borderRadius: 6, background: "var(--surface-2)", border: "1px solid var(--rule)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--font-serif)", fontStyle: "italic", fontSize: 24}}>SP</div>
            <div>
              <h1 className="page-title" style={{fontSize: 28}}>{p.name}<span className="num">P-001 · CUSTOMER</span></h1>
              <div className="page-sub">{p.gstin} · {p.city} · PAN AAFCS9999K · {p.terms} terms · since FY 2023-24</div>
            </div>
          </div>
        </div>
        <div className="page-actions">
          <button className="btn"><Icons.Bell/> Send reminder</button>
          <button className="btn"><Icons.Print/> Statement PDF</button>
          <button className="btn primary" onClick={() => ctx.go("invoice-new")}><Icons.Plus/> New invoice</button>
        </div>
      </div>

      {/* Key facts strip */}
      <div className="glance" style={{border: "1px solid var(--rule)", background: "var(--surface)", borderRadius: 8, marginBottom: 14}}>
        <div><div className="l">Outstanding</div><div className="v" style={{color: "var(--pos)"}}>{sym}{fmt(Math.round(p.balance * fx), {currency: c, compact: true})}</div></div>
        <div><div className="l">Overdue 30+</div><div className="v" style={{color: "var(--neg)"}}>{sym}{fmt(Math.round(142080 * fx), {currency: c, compact: true})}</div></div>
        <div><div className="l">Credit limit</div><div className="v">{sym}5.00L</div></div>
        <div><div className="l">Lifetime sales</div><div className="v">{sym}{fmt(Math.round(3840000 * fx), {currency: c, compact: true})}</div></div>
        <div><div className="l">Avg days to pay</div><div className="v">32 d <span className="muted-mono" style={{fontSize: 10, color: "var(--warn)"}}>+4 vs target</span></div></div>
        <div><div className="l">Trade since</div><div className="v">Apr 2023</div></div>
      </div>

      <div style={{display: "grid", gridTemplateColumns: "1fr 320px", gap: 14}}>
        <div>
          <div className="tabs">
            {[["ledger", "Ledger"], ["invoices", "Invoices"], ["payments", "Payments"], ["docs", "Documents"], ["contacts", "Contacts"]].map(([k, l]) => (
              <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>

          {tab === "ledger" && (
            <div className="card">
              <div className="card-head">
                <h3>Ledger account — FY 2025-26</h3>
                <div style={{display: "flex", alignItems: "center", gap: 10}}>
                  <span className="muted-mono">Running balance shown right</span>
                  <button className="btn ghost"><Icons.Filter/></button>
                </div>
              </div>
              <div className="card-body nopad">
                <table className="tbl">
                  <thead><tr>
                    <th>Date</th>
                    <th>Particulars</th>
                    <th>Ref</th>
                    <th className="right">Debit</th>
                    <th className="right">Credit</th>
                    <th className="right">Balance</th>
                  </tr></thead>
                  <tbody>
                    {D.ledger.map((l, i) => (
                      <tr key={i}>
                        <td className="mono muted">{l.date}</td>
                        <td>{l.desc}</td>
                        <td className="mono">{l.ref}</td>
                        <td className="num mono">{l.debit ? `${sym}${fmt(Math.round(l.debit * fx), {currency: c})}` : <span className="muted">—</span>}</td>
                        <td className="num mono">{l.credit ? `${sym}${fmt(Math.round(l.credit * fx), {currency: c})}` : <span className="muted">—</span>}</td>
                        <td className="num mono" style={{fontWeight: 500}}>{sym}{fmt(Math.round(l.bal * fx), {currency: c})} <span className="muted-mono" style={{fontSize: 9.5}}>Dr</span></td>
                      </tr>
                    ))}
                    <tr style={{background: "var(--surface-2)"}}>
                      <td colSpan="3" className="mono" style={{fontWeight: 600}}>Closing balance — 26 May 2026</td>
                      <td className="num mono" style={{fontWeight: 600}}>{sym}{fmt(Math.round(824440 * fx), {currency: c})}</td>
                      <td className="num mono" style={{fontWeight: 600}}>{sym}{fmt(Math.round(497000 * fx), {currency: c})}</td>
                      <td className="num mono" style={{fontWeight: 600, color: "var(--pos)"}}>{sym}{fmt(Math.round(p.balance * fx), {currency: c})} Dr</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Right panel: registered info */}
        <div style={{display: "grid", gap: 14, alignSelf: "flex-start"}}>
          <div className="card">
            <div className="card-head"><h3>Registered details</h3></div>
            <div className="card-body" style={{display: "grid", gap: 10, fontSize: 12}}>
              <Kv k="Legal name" v="Surya Polymers Private Limited"/>
              <Kv k="GSTIN" v={<span className="mono">27AAFCS9999K1ZL</span>}/>
              <Kv k="PAN" v={<span className="mono">AAFCS9999K</span>}/>
              <Kv k="State code" v="27 — Maharashtra"/>
              <Kv k="Billing address" v={<span>Plot 14, MIDC Bhosari,<br/>Pune 411026</span>}/>
              <Kv k="Shipping address" v="Same as billing"/>
              <Kv k="Email" v="accounts@suryapoly.in"/>
              <Kv k="Phone" v="+91 98220 41128"/>
            </div>
          </div>
          <div className="card">
            <div className="card-head"><h3>Bank account on file</h3></div>
            <div className="card-body" style={{display: "grid", gap: 10, fontSize: 12}}>
              <Kv k="Account name" v="Surya Polymers Pvt Ltd"/>
              <Kv k="Bank" v="ICICI Bank — Bhosari br."/>
              <Kv k="Account #" v={<span className="mono">•••• 4221</span>}/>
              <Kv k="IFSC" v={<span className="mono">ICIC0001288</span>}/>
              <Kv k="UPI" v={<span className="mono">surya@icici</span>}/>
            </div>
          </div>
          <div className="card">
            <div className="card-head"><h3>Our bank for collections</h3></div>
            <div className="card-body" style={{display: "grid", gap: 10, fontSize: 12}}>
              <Kv k="Default" v="HDFC Current — •••• 4421"/>
              <Kv k="Beneficiary" v="Aarya Trading Co."/>
              <Kv k="IFSC" v={<span className="mono">HDFC0001234</span>}/>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Kv({ k, v }) {
  return (
    <div style={{display: "grid", gridTemplateColumns: "100px 1fr", gap: 10, alignItems: "baseline"}}>
      <div className="muted-mono" style={{fontSize: 9.5}}>{k.toUpperCase()}</div>
      <div>{v}</div>
    </div>
  );
}

window.ScreenClients = ScreenClients;
window.ScreenVendors = ScreenVendors;
window.ScreenPartyDetail = ScreenPartyDetail;
