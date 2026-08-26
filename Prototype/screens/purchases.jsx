// Purchase bills
function ScreenPurchases({ ctx }) {
  const D = window.VAHI_DATA;
  const c = ctx.currency;
  const sym = symbol(c);
  const fx = c === "INR" ? 1 : 1 / 83;
  const total = D.purchases.reduce((s, p) => s + p.amt, 0);
  const itc = D.purchases.reduce((s, p) => s + p.gst, 0);

  return (
    <div className="page" data-screen-label="06 Purchases">
      <div className="page-head">
        <div>
          <h1 className="page-title">Purchase bills<span className="num">{D.purchases.length} · MAY 2026</span></h1>
          <div className="page-sub">Vendor bills · ITC reconciliation against 2A/2B</div>
        </div>
        <div className="page-actions">
          <button className="btn"><Icons.Sparkle/> Auto-match from 2B</button>
          <button className="btn"><Icons.Download/> Upload bill (OCR)</button>
          <button className="btn primary"><Icons.Plus/> Record purchase</button>
        </div>
      </div>

      <div className="glance" style={{border: "1px solid var(--rule)", background: "var(--surface)", borderRadius: 8, marginBottom: 14}}>
        <div><div className="l">Total purchases</div><div className="v">{sym}{fmt(Math.round(total * fx), {currency: c, compact: true})}</div></div>
        <div><div className="l">ITC claimable</div><div className="v" style={{color: "var(--pos)"}}>{sym}{fmt(Math.round(itc * fx), {currency: c, compact: true})}</div></div>
        <div><div className="l">Matched in 2B</div><div className="v">6 <span className="muted-mono" style={{fontSize: 10}}>/ 8 bills</span></div></div>
        <div><div className="l">Unmatched</div><div className="v" style={{color: "var(--warn)"}}>2 bills</div></div>
        <div><div className="l">Payable</div><div className="v" style={{color: "var(--neg)"}}>{sym}13.05L</div></div>
      </div>

      <div className="card">
        <div className="card-body nopad">
          <table className="tbl">
            <thead><tr>
              <th style={{width: 30}}><input type="checkbox" className="row-check"/></th>
              <th>Bill #</th>
              <th>Date</th>
              <th>Supplier</th>
              <th className="right">Taxable</th>
              <th className="right">GST</th>
              <th className="right">Total</th>
              <th>Pay by</th>
              <th>2B match</th>
              <th style={{width: 36}}></th>
            </tr></thead>
            <tbody>
              {D.purchases.map(p => (
                <tr key={p.id}>
                  <td><input type="checkbox" className="row-check"/></td>
                  <td className="mono">{p.id}</td>
                  <td className="mono muted">{p.date}</td>
                  <td>{p.party}</td>
                  <td className="num"><Money v={Math.round((p.amt - p.gst) * fx)} currency={c}/></td>
                  <td className="num mono muted">{sym}{fmt(Math.round(p.gst * fx), {currency: c})}</td>
                  <td className="num"><Money v={Math.round(p.amt * fx)} currency={c}/></td>
                  <td className="mono muted">{p.payDue}</td>
                  <td><StatusBadge s={p.status}/></td>
                  <td><button className="btn ghost" style={{padding: "2px 6px"}}>···</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* OCR/2B reconciliation hint */}
      <div className="card" style={{marginTop: 14}}>
        <div className="card-body" style={{display: "flex", alignItems: "center", gap: 16}}>
          <div style={{width: 36, height: 36, borderRadius: 6, background: "var(--accent-soft)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center"}}><Icons.Sparkle/></div>
          <div style={{flex: 1}}>
            <div style={{fontWeight: 500, fontSize: 13}}>2 bills unmatched in GSTR-2B for May 2026</div>
            <div style={{color: "var(--ink-2)", fontSize: 12, marginTop: 2}}><b>Rajesh Trading Co.</b> and <b>Kalpana Foods</b> — supplier returns may not be filed yet. ITC of ₹28,346 is on hold.</div>
          </div>
          <button className="btn">Send reminder to suppliers</button>
          <button className="btn primary">Run reconciliation</button>
        </div>
      </div>
    </div>
  );
}

window.ScreenPurchases = ScreenPurchases;
