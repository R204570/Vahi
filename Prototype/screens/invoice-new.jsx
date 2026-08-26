// Create Invoice screen — Tally-style fast-entry form
function ScreenInvoiceNew({ ctx }) {
  const c = ctx.currency;
  const sym = symbol(c);
  const [lines, setLines] = React.useState([
    { sku: "MS-ANG-40", name: "MS Angle 40x40x5", hsn: "72162100", qty: 240, uom: "Kg", rate: 82, gst: 18 },
    { sku: "TMT-12-FE5", name: "TMT Bar 12mm Fe550", hsn: "72142090", qty: 180, uom: "Kg", rate: 72, gst: 18 },
    { sku: "", name: "", hsn: "", qty: 0, uom: "Pc", rate: 0, gst: 18 },
  ]);
  const [aiOpen, setAiOpen] = React.useState(false);

  const sub = lines.reduce((s, l) => s + l.qty * l.rate, 0);
  const gstTotal = lines.reduce((s, l) => s + l.qty * l.rate * (l.gst / 100), 0);
  const total = sub + gstTotal;

  const updateLine = (i, field, v) => {
    const next = [...lines];
    next[i] = { ...next[i], [field]: v };
    if (i === lines.length - 1 && (field === "name" || field === "sku") && v) {
      next.push({ sku: "", name: "", hsn: "", qty: 0, uom: "Pc", rate: 0, gst: 18 });
    }
    setLines(next);
  };

  return (
    <div className="page" data-screen-label="04 Create Invoice" style={{paddingBottom: 140, position: "relative"}}>
      <div className="page-head">
        <div>
          <h1 className="page-title">Tax invoice<span className="num">DRAFT · INV-2026-0419</span></h1>
          <div className="page-sub">Tally-style fast entry — use <span className="kbd-pill">Tab</span> to advance, <span className="kbd-pill">⌘ ↵</span> to save</div>
        </div>
        <div className="page-actions">
          <button className="btn ghost" onClick={() => ctx.go("invoices")}>Cancel</button>
          <button className="btn">Save as draft</button>
          <button className="btn primary">Save & send <span className="kbd">⌘↵</span></button>
        </div>
      </div>

      <div style={{display: "grid", gridTemplateColumns: "1fr 320px", gap: 14}}>
        <div style={{display: "grid", gap: 14}}>
          {/* Header */}
          <div className="card">
            <div className="card-body" style={{display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr 1fr", gap: 14}}>
              <div className="field" style={{gridColumn: "span 2"}}>
                <label>Bill to · Party</label>
                <div style={{display: "flex", gap: 6}}>
                  <select defaultValue="Surya Polymers Pvt Ltd" style={{flex: 1, border: "1px solid var(--rule)", background: "var(--surface)", borderRadius: 5, padding: "7px 10px", fontSize: 12.5}}>
                    <option>Surya Polymers Pvt Ltd</option>
                    <option>Kshitij Hardware</option>
                    <option>Meghraj Steel Traders</option>
                  </select>
                  <button className="icon-btn"><Icons.Plus/></button>
                </div>
                <div className="hint">GSTIN 27AAFCS9999K1ZL · Pune · 30 day terms · ₹3.27L open</div>
              </div>
              <div className="field">
                <label>Invoice date</label>
                <input defaultValue="26 May 2026"/>
              </div>
              <div className="field">
                <label>Due</label>
                <input defaultValue="25 Jun 2026"/>
                <div className="hint">+30 days · net</div>
              </div>
              <div className="field">
                <label>Place of supply</label>
                <select defaultValue="27 — Maharashtra"><option>27 — Maharashtra</option><option>29 — Karnataka</option></select>
                <div className="hint">Inter-state → IGST applies</div>
              </div>
              <div className="field">
                <label>Reverse charge</label>
                <select><option>No</option><option>Yes</option></select>
              </div>
              <div className="field">
                <label>Reference</label>
                <input placeholder="PO number, e.g. PO/SP/2026/418"/>
              </div>
              <div className="field">
                <label>Salesperson</label>
                <select defaultValue="Ravi K."><option>Ravi K.</option><option>Anita S.</option></select>
              </div>
            </div>
          </div>

          {/* Line items */}
          <div className="card">
            <div className="card-head">
              <h3>Items</h3>
              <div style={{display: "flex", alignItems: "center", gap: 8}}>
                <button className="btn" onClick={() => setAiOpen(true)}><Icons.Sparkle/> AI HSN lookup <span className="kbd">⌘K</span></button>
                <button className="btn ghost"><Icons.Plus/> Add row</button>
              </div>
            </div>
            <div className="card-body nopad">
              <table className="tbl">
                <thead><tr>
                  <th style={{width: 28}}></th>
                  <th style={{width: 280}}>Item</th>
                  <th style={{width: 90}}>HSN</th>
                  <th className="right" style={{width: 80}}>Qty</th>
                  <th style={{width: 60}}>UoM</th>
                  <th className="right" style={{width: 90}}>Rate</th>
                  <th className="right" style={{width: 70}}>GST %</th>
                  <th className="right" style={{width: 110}}>Amount</th>
                  <th style={{width: 28}}></th>
                </tr></thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i}>
                      <td className="mono muted" style={{paddingLeft: 14}}>{String(i + 1).padStart(2, "0")}</td>
                      <td><CellInput value={l.name} placeholder="Search item or type new…" onChange={v => updateLine(i, "name", v)}/></td>
                      <td><CellInput value={l.hsn} mono placeholder="HSN" onChange={v => updateLine(i, "hsn", v)}/></td>
                      <td className="num"><CellInput value={l.qty || ""} mono right onChange={v => updateLine(i, "qty", Number(v) || 0)}/></td>
                      <td><CellInput value={l.uom} onChange={v => updateLine(i, "uom", v)}/></td>
                      <td className="num"><CellInput value={l.rate || ""} mono right onChange={v => updateLine(i, "rate", Number(v) || 0)}/></td>
                      <td className="num"><CellInput value={l.gst} mono right onChange={v => updateLine(i, "gst", Number(v) || 0)}/></td>
                      <td className="num mono" style={{fontVariantNumeric: "tabular-nums"}}>{l.qty * l.rate ? `${sym}${(l.qty * l.rate).toLocaleString("en-IN")}` : <span className="muted">—</span>}</td>
                      <td><button className="btn ghost" style={{padding: "2px 4px"}}><Icons.Trash/></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Notes & terms */}
          <div className="card">
            <div className="card-body" style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14}}>
              <div className="field">
                <label>Notes to buyer</label>
                <textarea rows="3" defaultValue="Goods once sold will not be taken back. Subject to Bengaluru jurisdiction."/>
              </div>
              <div className="field">
                <label>Internal note</label>
                <textarea rows="3" placeholder="Won't appear on the invoice…"/>
              </div>
            </div>
          </div>
        </div>

        {/* Right sticky totals */}
        <div style={{position: "sticky", top: 70, alignSelf: "flex-start", display: "grid", gap: 14}}>
          <div className="card">
            <div className="card-head"><h3>Totals</h3><div className="muted-mono">Live</div></div>
            <div className="card-body" style={{display: "grid", gap: 8, fontSize: 12.5}}>
              <Row l="Subtotal"      v={`${sym}${sub.toLocaleString("en-IN")}`}/>
              <Row l="IGST 18%"      v={`${sym}${gstTotal.toLocaleString("en-IN")}`}/>
              <Row l="Discount"      v={`${sym}0`} muted/>
              <Row l="Round off"     v={`${sym}0.00`} muted/>
              <div className="hr" style={{margin: "4px 0"}}/>
              <div style={{display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "2px 0"}}>
                <span style={{fontFamily: "var(--font-mono)", fontSize: 10, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-3)"}}>Grand total</span>
                <span style={{fontFamily: "var(--font-serif)", fontStyle: "italic", fontSize: 28, lineHeight: 1}}><span className="muted-mono" style={{fontSize: 13, verticalAlign: 6}}>{sym}</span>{total.toLocaleString("en-IN")}</span>
              </div>
              <div className="muted-mono" style={{fontSize: 9.5}}>Rupees thirty thousand, five hundred and forty eight only</div>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h3>Compliance</h3></div>
            <div className="card-body" style={{display: "grid", gap: 10, fontSize: 12}}>
              <Toggle label="Generate E-Invoice (IRN)"     sub="Auto-fires above ₹5L turnover" on/>
              <Toggle label="Generate E-Way bill"           sub="Auto when transport > ₹50K" on/>
              <Toggle label="Send to buyer (WhatsApp + email)" sub="Surya Polymers — preferred WA" on/>
              <Toggle label="Auto-record in ledger" on/>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h3>Buyer history</h3></div>
            <div className="card-body" style={{display: "grid", gap: 6, fontSize: 11.5}}>
              <Row l="Avg days to pay" v="32 days"/>
              <Row l="Lifetime sales"  v={`${sym}38.4L`}/>
              <Row l="Last invoice"    v="18 May" muted/>
              <Row l="Credit score"    v={<span style={{color: "var(--warn)"}}>B+ · watch</span>}/>
            </div>
          </div>
        </div>
      </div>

      {/* AI HSN search modal */}
      {aiOpen && <AiHsnModal onClose={() => setAiOpen(false)}/>}
    </div>
  );
}

function CellInput({ value, onChange, mono, right, placeholder }) {
  return (
    <input
      value={value}
      onChange={e => onChange && onChange(e.target.value)}
      placeholder={placeholder}
      style={{
        border: "none", background: "transparent", outline: "none",
        width: "100%", padding: 0, fontSize: 12.5,
        fontFamily: mono ? "var(--font-mono)" : "inherit",
        fontVariantNumeric: mono ? "tabular-nums" : "normal",
        textAlign: right ? "right" : "left",
        color: "inherit",
      }}
    />
  );
}

function Row({ l, v, muted }) {
  return (
    <div style={{display: "flex", justifyContent: "space-between", color: muted ? "var(--ink-3)" : "inherit"}}>
      <span>{l}</span>
      <span className="mono" style={{fontVariantNumeric: "tabular-nums"}}>{v}</span>
    </div>
  );
}

function Toggle({ label, sub, on: initialOn }) {
  const [on, setOn] = React.useState(initialOn);
  return (
    <div style={{display: "flex", alignItems: "flex-start", gap: 10}}>
      <button
        onClick={() => setOn(!on)}
        style={{
          width: 28, height: 16, borderRadius: 8,
          background: on ? "var(--ink)" : "var(--rule-strong)",
          border: "none", padding: 0, position: "relative", flexShrink: 0, marginTop: 2,
        }}
      >
        <span style={{position: "absolute", top: 2, left: on ? 14 : 2, width: 12, height: 12, background: "var(--bg)", borderRadius: "50%", transition: "left 0.15s"}}/>
      </button>
      <div style={{flex: 1, minWidth: 0}}>
        <div style={{fontSize: 12, lineHeight: 1.3}}>{label}</div>
        {sub && <div className="muted-mono" style={{fontSize: 9.5, marginTop: 2}}>{sub}</div>}
      </div>
    </div>
  );
}

function AiHsnModal({ onClose }) {
  const [q, setQ] = React.useState("PVC pipe 25mm white plumbing");
  const suggestions = [
    { hsn: "39172390", desc: "Tubes, pipes & hoses of plastics — rigid PVC, unreinforced", gst: 18, conf: 96 },
    { hsn: "39172310", desc: "PVC pipes — flexible, not reinforced",                        gst: 18, conf: 71 },
    { hsn: "39173200", desc: "Other tubes/pipes of plastics, not reinforced",                gst: 18, conf: 42 },
  ];
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <Icons.Sparkle/>
          <span style={{fontWeight: 500}}>AI HSN lookup</span>
          <span className="muted-mono" style={{marginLeft: 6}}>India · CBIC tariff 2026</span>
          <button className="btn ghost" style={{marginLeft: "auto", padding: "2px 6px"}} onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label>Describe the product</label>
            <input value={q} onChange={e => setQ(e.target.value)} autoFocus/>
            <div className="hint">Try: "iron rod tmt fe550 12mm" · "ceiling fan 1200mm" · "stationery a4 paper 75gsm"</div>
          </div>
          <div style={{marginTop: 14, display: "grid", gap: 8}}>
            {suggestions.map((s, i) => (
              <div key={i} style={{padding: 12, border: "1px solid var(--rule)", borderRadius: 6, display: "flex", alignItems: "center", gap: 12, cursor: "pointer"}}>
                <div style={{flex: 1, minWidth: 0}}>
                  <div style={{display: "flex", alignItems: "center", gap: 10, marginBottom: 2}}>
                    <span className="mono" style={{fontWeight: 600}}>{s.hsn}</span>
                    <Badge tone="accent">GST {s.gst}%</Badge>
                    {i === 0 && <Badge tone="pos">Best match</Badge>}
                  </div>
                  <div style={{fontSize: 12, color: "var(--ink-2)"}}>{s.desc}</div>
                </div>
                <div style={{textAlign: "right", flexShrink: 0}}>
                  <div className="muted-mono" style={{fontSize: 9.5}}>Confidence</div>
                  <div className="mono" style={{fontSize: 14, fontWeight: 500, color: s.conf > 80 ? "var(--pos)" : s.conf > 50 ? "var(--warn)" : "var(--ink-3)"}}>{s.conf}%</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={onClose}><Icons.Check/> Use 39172390</button>
        </div>
      </div>
    </div>
  );
}

window.ScreenInvoiceNew = ScreenInvoiceNew;
