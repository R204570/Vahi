// Dashboard — the hero screen
function ScreenDashboard({ ctx }) {
  const D = window.VAHI_DATA;
  const c = ctx.currency;
  const sym = symbol(c);
  // Approximate FX for the global toggle (cosmetic only)
  const fx = c === "INR" ? 1 : 1 / 83;
  const conv = (v) => Math.round(v * fx);

  return (
    <div className="page" data-screen-label="01 Dashboard">
      <div className="page-head">
        <div>
          <h1 className="page-title">Today<span className="num">{D.company.period.toUpperCase()} · {D.company.fy}</span></h1>
          <div className="page-sub">Aarya Trading Co. — {D.company.gstin}</div>
        </div>
        <div className="page-actions">
          <button className="btn"><Icons.Calendar/> May 2026</button>
          <button className="btn"><Icons.Download/> Export</button>
          <button className="btn primary" onClick={() => ctx.go("invoice-new")}><Icons.Plus/> New invoice <span className="kbd">N</span></button>
        </div>
      </div>

      {/* KPI strip */}
      <div className="kpis" style={{marginBottom: 14}}>
        <Kpi label="Sales — month" value={conv(D.kpis.sales.value)} sym={sym} delta={D.kpis.sales.delta} prev={conv(D.kpis.sales.prev)}/>
        <Kpi label="Purchases — month" value={conv(D.kpis.purchase.value)} sym={sym} delta={D.kpis.purchase.delta} prev={conv(D.kpis.purchase.prev)}/>
        <Kpi label="Net profit" value={conv(D.kpis.profit.value)} sym={sym} delta={D.kpis.profit.delta} prev={conv(D.kpis.profit.prev)} positive/>
        <Kpi label="Receivable" value={conv(D.kpis.receivable.value)} sym={sym} delta={D.kpis.receivable.delta} prev={conv(D.kpis.receivable.prev)} dim/>
      </div>

      {/* Main grid */}
      <div style={{display: "grid", gridTemplateColumns: "1.6fr 1fr", gap: 14}}>
        {/* Cashflow */}
        <div className="card">
          <div className="card-head">
            <div style={{display: "flex", alignItems: "center", gap: 12}}>
              <h3>Cashflow — last 12 months</h3>
              <span className="legend">
                <span><span className="sw" style={{background: "var(--ink)"}}/>Inflow</span>
                <span><span className="sw" style={{background: "var(--ink-4)"}}/>Outflow</span>
              </span>
            </div>
            <div className="muted-mono">Values in {sym}L</div>
          </div>
          <div className="card-body">
            <CashflowBars data={D.cashflow} sym={sym}/>
          </div>
        </div>

        {/* Receivables aging */}
        <div className="card">
          <div className="card-head">
            <h3>Receivables aging</h3>
            <div className="muted-mono">{sym}{fmt(conv(942600), {currency: c})}</div>
          </div>
          <div className="card-body" style={{display: "flex", alignItems: "center", gap: 18}}>
            <Donut
              slices={[
                { v: 42, color: "var(--ink)" },
                { v: 28, color: "oklch(0.55 0.06 250)" },
                { v: 18, color: "var(--warn)" },
                { v: 12, color: "var(--neg)" },
              ]}
              center={<div><div className="v">{sym}9.42L</div><div className="l">Open</div></div>}
            />
            <div style={{flex: 1, fontSize: 11.5}}>
              {[
                { l: "Not due",   v: 395892, t: "0–15d", color: "var(--ink)" },
                { l: "1–30 days", v: 263728, t: "Watch", color: "oklch(0.55 0.06 250)" },
                { l: "31–60 days",v: 169668, t: "Chase", color: "var(--warn)" },
                { l: "60+ days",  v: 113112, t: "At risk", color: "var(--neg)" },
              ].map((r, i) => (
                <div key={i} style={{display: "flex", alignItems: "center", padding: "6px 0", borderBottom: i < 3 ? "1px solid var(--rule)" : "none"}}>
                  <span style={{width: 8, height: 8, background: r.color, borderRadius: 1, marginRight: 9}}/>
                  <div style={{flex: 1}}>
                    <div>{r.l}</div>
                    <div className="muted-mono" style={{fontSize: 9.5}}>{r.t}</div>
                  </div>
                  <div className="mono" style={{fontVariantNumeric: "tabular-nums"}}>{sym}{fmt(conv(r.v), {currency: c, compact: true})}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Recent invoices */}
        <div className="card">
          <div className="card-head">
            <h3>Recent invoices</h3>
            <a className="muted-mono linkish" onClick={() => ctx.go("invoices")}>View all →</a>
          </div>
          <div className="card-body nopad">
            <table className="tbl">
              <thead><tr>
                <th>Invoice</th><th>Party</th><th className="right">Amount</th><th>Status</th>
              </tr></thead>
              <tbody>
                {D.invoices.slice(0, 6).map(inv => (
                  <tr key={inv.id}>
                    <td className="mono">{inv.id}</td>
                    <td>{inv.party}</td>
                    <td className="num"><Money v={conv(inv.amt)} currency={c}/></td>
                    <td><StatusBadge s={inv.status}/></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Top items */}
        <div className="card">
          <div className="card-head">
            <h3>Top items — May</h3>
            <div className="muted-mono">By revenue</div>
          </div>
          <div className="card-body">
            {D.topItems.map((it, i) => (
              <div key={i} style={{padding: "8px 0", borderBottom: i < D.topItems.length - 1 ? "1px solid var(--rule)" : "none"}}>
                <div style={{display: "flex", justifyContent: "space-between", marginBottom: 4}}>
                  <span>{it.name}</span>
                  <span className="mono" style={{fontVariantNumeric: "tabular-nums"}}>{sym}{fmt(conv(it.amt), {currency: c, compact: true})}</span>
                </div>
                <div style={{height: 4, background: "var(--surface-2)", borderRadius: 2, overflow: "hidden"}}>
                  <div style={{width: it.pct + "%", height: "100%", background: i === 0 ? "var(--ink)" : "var(--ink-3)"}}/>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* GST snapshot */}
        <div className="card" style={{gridColumn: "span 2"}}>
          <div className="card-head">
            <h3>GST snapshot — May 2026 return</h3>
            <div style={{display: "flex", alignItems: "center", gap: 10}}>
              <Badge tone="warn"><span className="live-dot" style={{marginRight: 2}}/>Filing due 20 Jun</Badge>
              <button className="btn">View GSTR-3B draft <Icons.Arrow/></button>
            </div>
          </div>
          <div className="glance">
            <div><div className="l">Output tax</div><div className="v">{sym}{fmt(conv(D.gstReturn.outputTax), {currency: c, compact: true})}</div></div>
            <div><div className="l">Input tax credit</div><div className="v">{sym}{fmt(conv(D.gstReturn.inputTax), {currency: c, compact: true})}</div></div>
            <div><div className="l">Net liability</div><div className="v" style={{color: "var(--neg)"}}>{sym}{fmt(conv(D.gstReturn.netLiability), {currency: c, compact: true})}</div></div>
            <div><div className="l">CGST / SGST</div><div className="v">{sym}{fmt(conv(D.gstReturn.cgst), {currency: c, compact: true})} <span style={{color:"var(--ink-3)"}}>/</span> {sym}{fmt(conv(D.gstReturn.sgst), {currency: c, compact: true})}</div></div>
            <div><div className="l">IGST</div><div className="v">{sym}{fmt(conv(D.gstReturn.igst), {currency: c, compact: true})}</div></div>
            <div><div className="l">Invoices filed</div><div className="v">{D.gstReturn.invoicesFiled} <span className="muted-mono" style={{fontSize: 10}}>· {D.gstReturn.invoicesPending} pending</span></div></div>
          </div>
        </div>
      </div>

      {/* Insights row */}
      <div style={{marginTop: 14, display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14}}>
        <InsightCard
          icon={<Icons.Sparkle/>}
          eyebrow="Insight · AI"
          title="3 invoices likely to slip past due"
          body={<>Based on past payment behaviour, <b>Surya Polymers</b>, <b>Hari Om Industries</b> and <b>Padma Enterprises</b> are likely to pay 8–14 days late. Worth a reminder.</>}
          cta="Send reminders"
        />
        <InsightCard
          icon={<Icons.Chart/>}
          eyebrow="Trend"
          title="Margin on TMT Bar dropping"
          body={<>Avg margin on <b>TMT Bar 12mm</b> fell from 14.2% in Mar to <b>9.6%</b> in May. Tata Steel raised wholesale by 6%.</>}
          cta="Review pricing"
        />
        <InsightCard
          icon={<Icons.Truck/>}
          eyebrow="Asset depreciation"
          title="Vehicle KA 03 MX 8821 — Q1 WDV"
          body={<>WDV ₹6,84,200 at 15% (block: Motor vehicles). Q1 depreciation auto-posted <b>₹25,657.50</b>.</>}
          cta="See schedule"
        />
      </div>
    </div>
  );
}

function Kpi({ label, value, sym, delta, prev, positive, dim }) {
  return (
    <div className="kpi">
      <div className="label">{label}</div>
      <div className="value">
        <span className="currency">{sym}</span>{fmt(value, { currency: sym === "₹" ? "INR" : "USD", compact: true })}
      </div>
      <div className="delta">
        <span className={"v" + (delta < 0 ? " neg" : "")}>{delta > 0 ? "▲" : "▼"} {Math.abs(delta).toFixed(1)}%</span>
        <span>vs Apr</span>
        <span style={{marginLeft: "auto"}}>prev {sym}{fmt(prev, { currency: sym === "₹" ? "INR" : "USD", compact: true })}</span>
      </div>
    </div>
  );
}

function StatusBadge({ s }) {
  if (s === "paid")    return <Badge tone="pos">Paid</Badge>;
  if (s === "sent")    return <Badge tone="accent">Sent</Badge>;
  if (s === "draft")   return <Badge>Draft</Badge>;
  if (s === "overdue") return <Badge tone="neg">Overdue</Badge>;
  if (s === "matched") return <Badge tone="pos">Matched</Badge>;
  if (s === "unmatched") return <Badge tone="warn">Unmatched</Badge>;
  if (s === "active")  return <Badge tone="accent"><span className="live-dot" style={{marginRight: 2}}/>Active</Badge>;
  if (s === "delivered") return <Badge tone="pos">Delivered</Badge>;
  if (s === "expired") return <Badge tone="neg">Expired</Badge>;
  return <Badge>{s}</Badge>;
}

function InsightCard({ icon, eyebrow, title, body, cta }) {
  return (
    <div className="card">
      <div className="card-body" style={{display: "flex", flexDirection: "column", gap: 10, minHeight: 140}}>
        <div style={{display: "flex", alignItems: "center", gap: 8, color: "var(--ink-3)"}}>
          <span style={{width: 20, height: 20, borderRadius: 4, background: "var(--surface-2)", display: "inline-flex", alignItems: "center", justifyContent: "center"}}>{icon}</span>
          <span className="muted-mono">{eyebrow}</span>
        </div>
        <div style={{fontSize: 14, fontWeight: 500, lineHeight: 1.35}}>{title}</div>
        <div style={{color: "var(--ink-2)", fontSize: 12, lineHeight: 1.5}}>{body}</div>
        <a className="linkish" style={{marginTop: "auto", fontSize: 12, alignSelf: "flex-start"}}>{cta} →</a>
      </div>
    </div>
  );
}

function CashflowBars({ data, sym }) {
  const max = Math.max(...data.map(d => Math.max(d.i, d.o)));
  return (
    <div className="bars">
      {data.map((d, i) => {
        const inH = (d.i / max) * 100;
        const outH = (d.o / max) * 100;
        return (
          <div className="bar-col" key={i}>
            <div className="stack" style={{height: "calc(100% - 18px)"}}>
              <div className="seg-in" style={{height: inH + "%"}}/>
              <div className="seg-out" style={{height: outH * 0.6 + "%", opacity: 0.95}}/>
            </div>
            <div className="lbl">{d.m}</div>
          </div>
        );
      })}
    </div>
  );
}

window.ScreenDashboard = ScreenDashboard;
window.StatusBadge = StatusBadge;
