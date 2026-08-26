// Invoice list
function ScreenInvoices({ ctx }) {
  const D = window.VAHI_DATA;
  const c = ctx.currency;
  const sym = symbol(c);
  const fx = c === "INR" ? 1 : 1 / 83;
  const [filter, setFilter] = React.useState("all");
  const filtered = D.invoices.filter(i => filter === "all" || i.status === filter);

  const total = D.invoices.reduce((s, i) => s + i.amt, 0);
  const paid = D.invoices.filter(i => i.status === "paid").reduce((s, i) => s + i.amt, 0);
  const overdue = D.invoices.filter(i => i.status === "overdue").reduce((s, i) => s + i.amt, 0);

  return (
    <div className="page" data-screen-label="05 Invoices">
      <div className="page-head">
        <div>
          <h1 className="page-title">Sales invoices<span className="num">{D.invoices.length} · MAY 2026</span></h1>
          <div className="page-sub">Issued · received · overdue across all parties</div>
        </div>
        <div className="page-actions">
          <button className="btn"><Icons.Filter/> Filters</button>
          <button className="btn"><Icons.Download/> Export CSV</button>
          <button className="btn primary" onClick={() => ctx.go("invoice-new")}><Icons.Plus/> New invoice</button>
        </div>
      </div>

      <div className="glance" style={{border: "1px solid var(--rule)", background: "var(--surface)", borderRadius: 8, marginBottom: 14}}>
        <div><div className="l">Issued</div><div className="v">{sym}{fmt(Math.round(total * fx), { currency: c, compact: true })}</div></div>
        <div><div className="l">Paid</div><div className="v" style={{color: "var(--pos)"}}>{sym}{fmt(Math.round(paid * fx), { currency: c, compact: true })}</div></div>
        <div><div className="l">Sent · pending</div><div className="v">{sym}{fmt(Math.round((total - paid - overdue) * fx), { currency: c, compact: true })}</div></div>
        <div><div className="l">Overdue</div><div className="v" style={{color: "var(--neg)"}}>{sym}{fmt(Math.round(overdue * fx), { currency: c, compact: true })}</div></div>
        <div><div className="l">Avg days to pay</div><div className="v">28 d</div></div>
      </div>

      <div className="tabs">
        {[["all","All",D.invoices.length],["draft","Draft",1],["sent","Sent",6],["paid","Paid",4],["overdue","Overdue",2]].map(([k, label, count]) => (
          <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>
            {label} <span className="muted-mono" style={{marginLeft: 4, fontSize: 10}}>{count}</span>
          </button>
        ))}
      </div>

      <div className="card">
        <div className="card-body nopad">
          <table className="tbl">
            <thead><tr>
              <th style={{width: 30}}><input type="checkbox" className="row-check"/></th>
              <th>Invoice</th>
              <th>Date</th>
              <th>Party</th>
              <th>GSTIN</th>
              <th>Due</th>
              <th className="right">Amount</th>
              <th>Status</th>
              <th style={{width: 90}}>Compliance</th>
              <th style={{width: 36}}></th>
            </tr></thead>
            <tbody>
              {filtered.map(inv => (
                <tr key={inv.id} style={{cursor: "pointer"}}>
                  <td><input type="checkbox" className="row-check"/></td>
                  <td className="mono">{inv.id}</td>
                  <td className="mono muted">{inv.date}</td>
                  <td>{inv.party}</td>
                  <td className="mono muted" style={{fontSize: 11}}>{inv.gstin}</td>
                  <td className="mono muted">{inv.due}</td>
                  <td className="num"><Money v={Math.round(inv.amt * fx)} currency={c}/></td>
                  <td><StatusBadge s={inv.status}/></td>
                  <td>
                    <span style={{display: "inline-flex", gap: 4}}>
                      {inv.einv && <span className="kbd-pill" title="E-Invoice generated">IRN</span>}
                      {inv.eway && <span className="kbd-pill" title="E-Way bill generated">EWB</span>}
                    </span>
                  </td>
                  <td>
                    <button className="btn ghost" style={{padding: "2px 6px"}}>···</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

window.ScreenInvoices = ScreenInvoices;
