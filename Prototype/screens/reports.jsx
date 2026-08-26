// Reports: P&L, GST, cashflow, depreciation
function ScreenReports({ ctx }) {
  const c = ctx.currency;
  const sym = symbol(c);
  const fx = c === "INR" ? 1 : 1 / 83;
  const conv = (v) => Math.round(v * fx);
  const [tab, setTab] = React.useState("pl");

  return (
    <div className="page" data-screen-label="11 Reports">
      <div className="page-head">
        <div>
          <h1 className="page-title">Reports<span className="num">FY 2025-26 · AS OF 26 MAY</span></h1>
          <div className="page-sub">Statements · GST returns · depreciation · cash projection</div>
        </div>
        <div className="page-actions">
          <button className="btn"><Icons.Calendar/> FY 25-26 — May</button>
          <button className="btn"><Icons.Print/> Print</button>
          <button className="btn primary"><Icons.Download/> Export pack</button>
        </div>
      </div>

      <div className="tabs">
        {[
          ["pl",      "P&L statement"],
          ["gst",     "GST returns"],
          ["cf",      "Cash projection"],
          ["dep",     "Asset depreciation"],
          ["aging",   "Aging analysis"],
        ].map(([k, l]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tab === "pl" && <ReportPL sym={sym} conv={conv}/>}
      {tab === "gst" && <ReportGST sym={sym} conv={conv}/>}
      {tab === "cf" && <ReportCashflow sym={sym} conv={conv}/>}
      {tab === "dep" && <ReportDepreciation sym={sym} conv={conv}/>}
      {tab === "aging" && <ReportAging sym={sym} conv={conv}/>}
    </div>
  );
}

function ReportPL({ sym, conv }) {
  const rows = [
    { l: "Revenue from operations",       v: 48273400, type: "h" },
    { l: "  Sales — taxable",             v: 47128900 },
    { l: "  Sales — exempt",              v:  1144500 },
    { l: "Less: Sales returns",            v:  -428200 },
    { l: "Net revenue",                    v: 47845200, type: "sub" },

    { l: "Cost of goods sold",             v: -31042600, type: "h" },
    { l: "  Opening stock",                v:  -8240000 },
    { l: "  Purchases",                    v: -28940000 },
    { l: "  Closing stock",                v:   6137400 },
    { l: "Gross profit",                   v:  16802600, type: "sub" },

    { l: "Operating expenses",             v: -6248400, type: "h" },
    { l: "  Salaries & wages",             v: -2840000 },
    { l: "  Rent",                          v:  -720000 },
    { l: "  Power & fuel",                  v:  -384200 },
    { l: "  Freight outward",               v: -1224000 },
    { l: "  Marketing",                     v:  -284200 },
    { l: "  Other admin",                   v:  -796000 },

    { l: "Depreciation",                    v:  -847200 },
    { l: "Finance costs",                    v: -184200 },

    { l: "Profit before tax",                v: 9522800, type: "sub" },
    { l: "Income tax provision (25.17%)",    v: -2397000 },
    { l: "Net profit",                       v: 7125800, type: "total" },
  ];

  return (
    <div className="card">
      <div className="card-head">
        <h3>Profit &amp; Loss · 01 Apr 2025 → 26 May 2026</h3>
        <div className="muted-mono">All values in {sym}</div>
      </div>
      <div className="card-body nopad">
        <table className="tbl">
          <thead><tr>
            <th>Particulars</th>
            <th className="right">Current year</th>
            <th className="right">Prior year</th>
            <th className="right">Δ %</th>
          </tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} style={{
                background: r.type === "total" ? "var(--ink)" : r.type === "sub" ? "var(--surface-2)" : "transparent",
                color: r.type === "total" ? "var(--bg)" : "inherit",
                fontWeight: r.type === "h" ? 600 : r.type === "sub" ? 600 : r.type === "total" ? 700 : 400,
              }}>
                <td style={{paddingLeft: r.l.startsWith("  ") ? 28 : 10}}>{r.l.trim()}</td>
                <td className="num mono" style={{fontVariantNumeric: "tabular-nums"}}>
                  {r.v < 0 ? "(" : ""}{sym}{conv(Math.abs(r.v)).toLocaleString("en-IN")}{r.v < 0 ? ")" : ""}
                </td>
                <td className="num mono muted" style={{fontVariantNumeric: "tabular-nums"}}>
                  {sym}{conv(Math.abs(Math.round(r.v * 0.84))).toLocaleString("en-IN")}
                </td>
                <td className="num mono" style={{color: r.type === "total" ? "var(--bg)" : "var(--pos)"}}>+{(Math.random() * 15 + 5).toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReportGST({ sym, conv }) {
  return (
    <div style={{display: "grid", gap: 14}}>
      <div className="card">
        <div className="card-head">
          <h3>GSTR-3B — May 2026 (draft)</h3>
          <div style={{display: "flex", gap: 8, alignItems: "center"}}>
            <Badge tone="warn"><span className="live-dot"/>Due 20 Jun</Badge>
            <button className="btn">Reconcile 2A/2B</button>
            <button className="btn primary">File now</button>
          </div>
        </div>
        <div className="card-body nopad">
          <table className="tbl">
            <thead><tr>
              <th>Section</th>
              <th className="right">Taxable value</th>
              <th className="right">IGST</th>
              <th className="right">CGST</th>
              <th className="right">SGST</th>
              <th className="right">Cess</th>
            </tr></thead>
            <tbody>
              {[
                { s: "3.1(a) Outward taxable supplies",                t: 4827340, igst: 124200, cgst: 372361, sgst: 372360 },
                { s: "3.1(b) Outward zero-rated (exports)",            t:       0, igst:      0, cgst:      0, sgst:      0 },
                { s: "3.1(c) Other outward supplies (nil/exempt)",     t:   28400, igst:      0, cgst:      0, sgst:      0 },
                { s: "3.1(d) Inward supplies — reverse charge",        t:   12400, igst:      0, cgst:   1116, sgst:   1116 },
                { s: "4(A) ITC available — All other ITC",             t: 3104260,  igst:  47200, cgst: 255740, sgst: 255740 },
                { s: "4(B) ITC reversed",                              t:   12400,  igst:      0, cgst:   1116, sgst:   1116 },
              ].map((r, i) => (
                <tr key={i}>
                  <td>{r.s}</td>
                  <td className="num mono">{sym}{conv(r.t).toLocaleString("en-IN")}</td>
                  <td className="num mono muted">{r.igst ? sym + conv(r.igst).toLocaleString("en-IN") : "—"}</td>
                  <td className="num mono muted">{r.cgst ? sym + conv(r.cgst).toLocaleString("en-IN") : "—"}</td>
                  <td className="num mono muted">{r.sgst ? sym + conv(r.sgst).toLocaleString("en-IN") : "—"}</td>
                  <td className="num mono muted">—</td>
                </tr>
              ))}
              <tr style={{background: "var(--ink)", color: "var(--bg)", fontWeight: 600}}>
                <td>NET TAX PAYABLE</td>
                <td className="num mono">—</td>
                <td className="num mono">{sym}77,000</td>
                <td className="num mono">{sym}1,16,621</td>
                <td className="num mono">{sym}1,16,620</td>
                <td className="num mono">—</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14}}>
        <div className="card">
          <div className="card-head"><h3>GSTR-1 — outward supplies</h3><Badge tone="pos">Ready to file</Badge></div>
          <div className="card-body" style={{display: "grid", gap: 8}}>
            <Row l="B2B invoices" v="118"/>
            <Row l="B2C (large)" v="6"/>
            <Row l="B2C (small)" v="24 summary lines"/>
            <Row l="Credit notes" v="3"/>
            <Row l="Total taxable" v={`${sym}${conv(4827340).toLocaleString("en-IN")}`}/>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h3>2A vs 2B mismatch</h3><Badge tone="warn">2 items</Badge></div>
          <div className="card-body" style={{display: "grid", gap: 10, fontSize: 12}}>
            <div style={{padding: 10, border: "1px solid var(--rule)", borderRadius: 5}}>
              <div style={{fontWeight: 500}}>Rajesh Trading Co. — PB-1124</div>
              <div className="muted-mono" style={{fontSize: 10, marginTop: 2}}>BOOK ₹64,820 · 2B NOT FOUND</div>
              <div style={{fontSize: 11.5, color: "var(--ink-2)", marginTop: 4}}>Supplier hasn't filed GSTR-1 yet. ITC of ₹11,668 deferred.</div>
            </div>
            <div style={{padding: 10, border: "1px solid var(--rule)", borderRadius: 5}}>
              <div style={{fontWeight: 500}}>Kalpana Foods — PB-1120</div>
              <div className="muted-mono" style={{fontSize: 10, marginTop: 2}}>BOOK ₹72,380 · 2B ₹70,580 · Δ ₹1,800</div>
              <div style={{fontSize: 11.5, color: "var(--ink-2)", marginTop: 4}}>Value mismatch. Verify invoice or request supplier amendment.</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ReportCashflow({ sym, conv }) {
  const D = window.VAHI_DATA;
  return (
    <div className="card">
      <div className="card-head">
        <h3>13-week cash projection</h3>
        <div className="muted-mono">Based on payment terms + average behaviour</div>
      </div>
      <div className="card-body">
        <div style={{marginBottom: 14}}>
          <CashflowBars data={D.cashflow} sym={sym}/>
        </div>
        <table className="tbl">
          <thead><tr>
            <th>Week of</th>
            <th className="right">Opening</th>
            <th className="right">Expected in</th>
            <th className="right">Expected out</th>
            <th className="right">Closing</th>
            <th>Risk</th>
          </tr></thead>
          <tbody>
            {[
              { w: "27 May 2026", o: 1284600, i:  342800, o2: -184200, risk: "ok" },
              { w: "03 Jun 2026", o: 1443200, i:  428900, o2: -382400, risk: "ok" },
              { w: "10 Jun 2026", o: 1489700, i:  524200, o2: -612800, risk: "watch" },
              { w: "17 Jun 2026", o: 1401100, i:  384400, o2: -284600, risk: "ok" },
              { w: "24 Jun 2026", o: 1500900, i:  248000, o2: -812400, risk: "tight" },
              { w: "01 Jul 2026", o:  936500, i:  584200, o2: -384200, risk: "ok" },
            ].map((r, i) => (
              <tr key={i}>
                <td className="mono">{r.w}</td>
                <td className="num mono muted">{sym}{conv(r.o).toLocaleString("en-IN")}</td>
                <td className="num mono pos">+{sym}{conv(r.i).toLocaleString("en-IN")}</td>
                <td className="num mono neg">−{sym}{conv(Math.abs(r.o2)).toLocaleString("en-IN")}</td>
                <td className="num mono" style={{fontWeight: 500}}>{sym}{conv(r.o + r.i + r.o2).toLocaleString("en-IN")}</td>
                <td>{r.risk === "ok" ? <Badge tone="pos">Healthy</Badge> : r.risk === "watch" ? <Badge tone="warn">Watch</Badge> : <Badge tone="neg">Tight</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReportDepreciation({ sym, conv }) {
  const blocks = [
    { name: "Buildings — RCC factory shed",        block: "I (a)",  rate: 10, opening: 4200000, additions: 0,       deductions: 0, wdv: 3780000, dep: 420000 },
    { name: "Plant & machinery — extrusion line",  block: "III (i)",rate: 15, opening: 1840000, additions: 240000,  deductions: 0, wdv: 1768000, dep: 312000 },
    { name: "Motor vehicles (commercial)",          block: "III (ii)", rate: 30, opening: 684200, additions: 0,       deductions: 0, wdv: 479000, dep: 205260 },
    { name: "Office computers & laptops",          block: "III (v)",rate: 40, opening:  142000, additions:  68000,  deductions: 0, wdv:  126000, dep:  84000 },
    { name: "Furniture & fittings",                 block: "II",     rate: 10, opening:  280000, additions: 0,       deductions: 0, wdv:  252000, dep:  28000 },
  ];
  const totDep = blocks.reduce((s, b) => s + b.dep, 0);

  return (
    <div style={{display: "grid", gap: 14}}>
      <div className="card">
        <div className="card-head">
          <h3>Block of assets — depreciation schedule</h3>
          <div style={{display: "flex", alignItems: "center", gap: 10}}>
            <Badge tone="accent">As per Income-tax Act, 1961 — Sec 32</Badge>
            <button className="btn ghost">View block-wise computation</button>
          </div>
        </div>
        <div className="card-body nopad">
          <table className="tbl">
            <thead><tr>
              <th>Asset block</th>
              <th>Section</th>
              <th className="right">Rate</th>
              <th className="right">Opening WDV</th>
              <th className="right">Additions</th>
              <th className="right">Deductions</th>
              <th className="right">Depreciation</th>
              <th className="right">Closing WDV</th>
            </tr></thead>
            <tbody>
              {blocks.map((b, i) => (
                <tr key={i}>
                  <td style={{fontWeight: 500}}>{b.name}</td>
                  <td className="mono muted">{b.block}</td>
                  <td className="num mono">{b.rate}%</td>
                  <td className="num mono">{sym}{conv(b.opening).toLocaleString("en-IN")}</td>
                  <td className="num mono pos">{b.additions ? "+" + sym + conv(b.additions).toLocaleString("en-IN") : <span className="muted">—</span>}</td>
                  <td className="num mono muted">—</td>
                  <td className="num mono neg">−{sym}{conv(b.dep).toLocaleString("en-IN")}</td>
                  <td className="num mono" style={{fontWeight: 500}}>{sym}{conv(b.wdv).toLocaleString("en-IN")}</td>
                </tr>
              ))}
              <tr style={{background: "var(--ink)", color: "var(--bg)", fontWeight: 600}}>
                <td colSpan="6">Total depreciation for FY 2025-26</td>
                <td className="num mono">−{sym}{conv(totDep).toLocaleString("en-IN")}</td>
                <td className="num mono">{sym}{conv(blocks.reduce((s, b) => s + b.wdv, 0)).toLocaleString("en-IN")}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-body" style={{display: "flex", gap: 14, alignItems: "center"}}>
          <div style={{width: 36, height: 36, borderRadius: 6, background: "var(--accent-soft)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center"}}><Icons.Sparkle/></div>
          <div style={{flex: 1}}>
            <div style={{fontWeight: 500}}>Additional depreciation eligible — ₹48,000</div>
            <div style={{color: "var(--ink-2)", fontSize: 12, marginTop: 2}}>The extrusion line added in Oct 2025 is new plant put to use for more than 180 days — qualifies for 20% additional depreciation u/s 32(1)(iia).</div>
          </div>
          <button className="btn primary">Apply &amp; recompute</button>
        </div>
      </div>
    </div>
  );
}

function ReportAging({ sym, conv }) {
  return (
    <div className="card">
      <div className="card-head"><h3>Receivables &amp; payables aging</h3></div>
      <div className="card-body nopad">
        <table className="tbl">
          <thead><tr>
            <th>Party</th>
            <th>Type</th>
            <th className="right">Not due</th>
            <th className="right">1-30</th>
            <th className="right">31-60</th>
            <th className="right">61-90</th>
            <th className="right">90+</th>
            <th className="right">Total</th>
          </tr></thead>
          <tbody>
            {[
              { p: "Surya Polymers Pvt Ltd",   t: "Customer", b: [184600, 0, 142080, 0, 760],     total: 327440 },
              { p: "Kshitij Hardware",          t: "Customer", b: [46280, 0, 0, 0, 0],             total: 46280  },
              { p: "Meghraj Steel Traders",     t: "Customer", b: [312400, 0, 0, 0, 0],            total: 312400 },
              { p: "Hari Om Industries",        t: "Customer", b: [0, 74390, 0, 0, 0],             total: 74390  },
              { p: "Tata Steel Wholesale",      t: "Supplier", b: [-487200, -326100, 0, 0, 0],     total: -813300 },
              { p: "Crompton Distributors",     t: "Supplier", b: [-218400, 0, 0, 0, 0],           total: -218400 },
            ].map((r, i) => (
              <tr key={i}>
                <td style={{fontWeight: 500}}>{r.p}</td>
                <td><Badge>{r.t}</Badge></td>
                {r.b.map((v, j) => (
                  <td key={j} className="num mono" style={{color: v < 0 ? "var(--neg)" : v > 0 ? "var(--ink)" : "var(--ink-4)"}}>
                    {v === 0 ? "—" : (v > 0 ? "" : "−") + sym + conv(Math.abs(v)).toLocaleString("en-IN")}
                  </td>
                ))}
                <td className="num mono" style={{fontWeight: 600, color: r.total < 0 ? "var(--neg)" : "var(--pos)"}}>
                  {r.total < 0 ? "−" : ""}{sym}{conv(Math.abs(r.total)).toLocaleString("en-IN")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// reuse from dashboard
function CashflowBars({ data, sym }) {
  const max = Math.max(...data.map(d => Math.max(d.i, d.o)));
  return (
    <div className="bars">
      {data.map((d, i) => (
        <div className="bar-col" key={i}>
          <div className="stack" style={{height: "calc(100% - 18px)"}}>
            <div className="seg-in" style={{height: (d.i / max) * 100 + "%"}}/>
            <div className="seg-out" style={{height: (d.o / max) * 60 + "%"}}/>
          </div>
          <div className="lbl">{d.m}</div>
        </div>
      ))}
    </div>
  );
}

window.ScreenReports = ScreenReports;
