// Banks, Inventory
function ScreenBanks({ ctx }) {
  const D = window.VAHI_DATA;
  const c = ctx.currency;
  const sym = symbol(c);
  const fx = c === "INR" ? 1 : 1 / 83;
  const total = D.banks.reduce((s, b) => s + b.balance, 0);

  return (
    <div className="page" data-screen-label="09 Banks">
      <div className="page-head">
        <div>
          <h1 className="page-title">Bank &amp; cash<span className="num">{D.banks.length} ACCOUNTS</span></h1>
          <div className="page-sub">Connected accounts · daily reconciliation · cash position</div>
        </div>
        <div className="page-actions">
          <button className="btn"><Icons.Download/> Statement</button>
          <button className="btn primary"><Icons.Plus/> Connect bank</button>
        </div>
      </div>

      <div className="card" style={{marginBottom: 14, background: "var(--ink)", color: "var(--bg)", borderColor: "var(--ink)"}}>
        <div className="card-body" style={{display: "flex", alignItems: "center", gap: 24}}>
          <div>
            <div style={{fontFamily: "var(--font-mono)", fontSize: 9.5, textTransform: "uppercase", letterSpacing: "0.14em", opacity: 0.6}}>Total cash position</div>
            <div style={{fontFamily: "var(--font-serif)", fontStyle: "italic", fontSize: 56, lineHeight: 1, letterSpacing: "-0.02em", marginTop: 6}}>
              <span style={{fontFamily: "var(--font-mono)", fontStyle: "normal", fontSize: 18, opacity: 0.6, verticalAlign: 22, marginRight: 6}}>{sym}</span>{fmt(Math.round(total * fx), {currency: c})}
            </div>
            <div style={{fontFamily: "var(--font-mono)", fontSize: 10.5, opacity: 0.7, marginTop: 6}}>+{sym}{fmt(Math.round(108800 * fx), {currency: c})} today &nbsp;·&nbsp; +{sym}{fmt(Math.round(587100 * fx), {currency: c, compact: true})} this week</div>
          </div>
          <div style={{flex: 1}}/>
          <div>
            <Sparkline data={[28, 31, 29, 35, 34, 38, 42, 39, 44, 47, 45, 49]} color="rgba(255,255,255,0.7)" height={60} fill/>
            <div style={{fontFamily: "var(--font-mono)", fontSize: 9.5, opacity: 0.5, textTransform: "uppercase", letterSpacing: "0.12em", marginTop: 4}}>12-week balance</div>
          </div>
        </div>
      </div>

      <div className="grid" style={{gridTemplateColumns: "1fr 1fr"}}>
        {D.banks.map(b => (
          <div className="card" key={b.id}>
            <div className="card-head">
              <div>
                <h3>{b.name}</h3>
                <div className="muted-mono" style={{marginTop: 3}}>{b.acct}{b.ifsc !== "—" ? " · " + b.ifsc : ""}</div>
              </div>
              {b.acct !== "—" && <Badge tone="pos"><span className="live-dot"/>Synced</Badge>}
            </div>
            <div className="card-body" style={{display: "flex", flexDirection: "column", gap: 12}}>
              <div style={{fontFamily: "var(--font-serif)", fontStyle: "italic", fontSize: 38, lineHeight: 1, letterSpacing: "-0.015em"}}>
                <span style={{fontFamily: "var(--font-mono)", fontStyle: "normal", fontSize: 14, color: "var(--ink-3)", verticalAlign: 14, marginRight: 4}}>{sym}</span>{fmt(Math.round(b.balance * fx), {currency: c})}
              </div>
              <div style={{display: "flex", gap: 18, fontSize: 11.5}}>
                <div>
                  <div className="muted-mono">TODAY</div>
                  <div className={"mono " + (b.today < 0 ? "neg" : b.today > 0 ? "pos" : "")} style={{fontVariantNumeric: "tabular-nums", color: b.today < 0 ? "var(--neg)" : b.today > 0 ? "var(--pos)" : "var(--ink-3)"}}>
                    {b.today > 0 ? "+" : b.today < 0 ? "−" : ""}{sym}{fmt(Math.abs(Math.round(b.today * fx)), {currency: c})}
                  </div>
                </div>
                <div>
                  <div className="muted-mono">7 DAYS</div>
                  <div className="mono" style={{fontVariantNumeric: "tabular-nums", color: b.week > 0 ? "var(--pos)" : "var(--ink-3)"}}>
                    {b.week > 0 ? "+" : ""}{sym}{fmt(Math.round(b.week * fx), {currency: c})}
                  </div>
                </div>
                <div style={{flex: 1}}/>
                <button className="btn ghost" style={{alignSelf: "center"}}>Reconcile →</button>
              </div>
              <Sparkline data={Array.from({length: 14}, (_, i) => 50 + Math.sin(i / 2) * 12 + i * 1.5)} color="var(--ink)" fill height={32}/>
            </div>
          </div>
        ))}
      </div>

      {/* Recent transactions */}
      <div className="card" style={{marginTop: 14}}>
        <div className="card-head">
          <h3>Recent bank movements — HDFC •••• 4421</h3>
          <div className="muted-mono">Auto-categorised</div>
        </div>
        <div className="card-body nopad">
          <table className="tbl">
            <thead><tr>
              <th>Date</th>
              <th>Narration</th>
              <th>Category</th>
              <th>Matched to</th>
              <th className="right">Amount</th>
              <th className="right">Balance</th>
            </tr></thead>
            <tbody>
              {[
                { d: "26 May", n: "NEFT IN · SURYA POLYMERS PVT LTD",   cat: "Customer payment",  m: "INV-2026-0407", amt: +142080, bal: 1284600 },
                { d: "26 May", n: "RTGS OUT · TATA STEEL WHOLESALE",     cat: "Supplier payment",  m: "PB-1119",       amt: -326100, bal: 1142520 },
                { d: "25 May", n: "GST CHALLAN · CIN 26052026 0093",     cat: "Tax payment",       m: "GSTR-3B Apr",   amt: -284400, bal: 1468620 },
                { d: "25 May", n: "IMPS IN · KSHITIJ HARDWARE",          cat: "Customer payment",  m: "INV-2026-0417", amt:  +46280, bal: 1753020 },
                { d: "24 May", n: "UPI OUT · ZEPTO@ICICI",                cat: "Office expense",    m: "—",             amt:   -1840, bal: 1706740 },
                { d: "24 May", n: "NEFT OUT · ASHOK PAPER MILLS",        cat: "Supplier payment",  m: "PB-1125",       amt: -124300, bal: 1708580 },
              ].map((t, i) => (
                <tr key={i}>
                  <td className="mono muted">{t.d}</td>
                  <td className="mono" style={{fontSize: 11}}>{t.n}</td>
                  <td><Badge>{t.cat}</Badge></td>
                  <td className="mono">{t.m === "—" ? <span className="muted">—</span> : t.m}</td>
                  <td className="num mono" style={{color: t.amt > 0 ? "var(--pos)" : "var(--neg)", fontVariantNumeric: "tabular-nums"}}>
                    {t.amt > 0 ? "+" : "−"}{sym}{fmt(Math.abs(Math.round(t.amt * fx)), {currency: c})}
                  </td>
                  <td className="num mono muted">{sym}{fmt(Math.round(t.bal * fx), {currency: c})}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function ScreenInventory({ ctx }) {
  const D = window.VAHI_DATA;
  const c = ctx.currency;
  const sym = symbol(c);
  const fx = c === "INR" ? 1 : 1 / 83;
  const totalValue = D.items.reduce((s, i) => s + i.stock * i.rate, 0);

  return (
    <div className="page" data-screen-label="10 Inventory">
      <div className="page-head">
        <div>
          <h1 className="page-title">Inventory<span className="num">{D.items.length} SKUS</span></h1>
          <div className="page-sub">Stock on hand · valuation · GST &amp; HSN per item</div>
        </div>
        <div className="page-actions">
          <button className="btn"><Icons.Sparkle/> AI HSN bulk</button>
          <button className="btn"><Icons.Download/> Import CSV</button>
          <button className="btn primary"><Icons.Plus/> Add item</button>
        </div>
      </div>

      <div className="glance" style={{border: "1px solid var(--rule)", background: "var(--surface)", borderRadius: 8, marginBottom: 14}}>
        <div><div className="l">Stock value</div><div className="v">{sym}{fmt(Math.round(totalValue * fx), {currency: c, compact: true})}</div></div>
        <div><div className="l">SKUs tracked</div><div className="v">{D.items.length}</div></div>
        <div><div className="l">Low stock</div><div className="v" style={{color: "var(--warn)"}}>3</div></div>
        <div><div className="l">Out of stock</div><div className="v" style={{color: "var(--neg)"}}>0</div></div>
        <div><div className="l">Avg margin</div><div className="v">14.8%</div></div>
      </div>

      <div className="card">
        <div className="card-body nopad">
          <table className="tbl">
            <thead><tr>
              <th>SKU</th>
              <th>Item</th>
              <th>HSN</th>
              <th>UoM</th>
              <th className="right">Stock</th>
              <th className="right">Rate</th>
              <th className="right">GST</th>
              <th className="right">Value</th>
              <th className="right">Sold (90d)</th>
              <th style={{width: 60}}>Trend</th>
            </tr></thead>
            <tbody>
              {D.items.map(it => (
                <tr key={it.sku}>
                  <td className="mono">{it.sku}</td>
                  <td style={{fontWeight: 500}}>{it.name}</td>
                  <td className="mono muted">{it.hsn}</td>
                  <td className="mono muted">{it.uom}</td>
                  <td className="num mono">
                    {it.stock.toLocaleString("en-IN")}
                    {it.stock < 200 && <span className="badge warn" style={{marginLeft: 6}}>LOW</span>}
                  </td>
                  <td className="num mono">{sym}{fmt(Math.round(it.rate * fx), {currency: c})}</td>
                  <td className="num mono muted">{it.gst}%</td>
                  <td className="num mono">{sym}{fmt(Math.round(it.stock * it.rate * fx), {currency: c, compact: true})}</td>
                  <td className="num mono muted">{it.sold.toLocaleString("en-IN")}</td>
                  <td>
                    <Sparkline data={Array.from({length: 8}, () => Math.random() * 50 + 30)} color="var(--ink)" height={20}/>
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

window.ScreenBanks = ScreenBanks;
window.ScreenInventory = ScreenInventory;
