// E-way bill / E-invoice + Settings
function ScreenEway({ ctx }) {
  const D = window.VAHI_DATA;
  const c = ctx.currency;
  const sym = symbol(c);

  return (
    <div className="page" data-screen-label="12 E-way bill">
      <div className="page-head">
        <div>
          <h1 className="page-title">E-Way bill &amp; IRN<span className="num">{D.ewaybills.length} ACTIVE</span></h1>
          <div className="page-sub">NIC integration · auto-generation on dispatch · live tracking</div>
        </div>
        <div className="page-actions">
          <button className="btn"><Icons.Globe/> NIC portal: Connected</button>
          <button className="btn"><Icons.Download/> Export</button>
          <button className="btn primary"><Icons.Plus/> Generate manually</button>
        </div>
      </div>

      <div className="glance" style={{border: "1px solid var(--rule)", background: "var(--surface)", borderRadius: 8, marginBottom: 14}}>
        <div><div className="l">Active EWBs</div><div className="v">3 <span className="muted-mono" style={{fontSize: 10}}>in transit</span></div></div>
        <div><div className="l">Generated this month</div><div className="v">28</div></div>
        <div><div className="l">Expiring &lt; 24h</div><div className="v" style={{color: "var(--warn)"}}>1</div></div>
        <div><div className="l">IRN coverage</div><div className="v">{sym}38.2L <span className="muted-mono" style={{fontSize: 10}}>· 142 invoices</span></div></div>
        <div><div className="l">Last sync</div><div className="v">2 min ago</div></div>
      </div>

      <div className="card">
        <div className="card-body nopad">
          <table className="tbl">
            <thead><tr>
              <th>EWB #</th>
              <th>Linked invoice</th>
              <th>From → To</th>
              <th>Vehicle</th>
              <th className="right">Distance</th>
              <th>Valid until</th>
              <th>Status</th>
              <th style={{width: 60}}></th>
            </tr></thead>
            <tbody>
              {D.ewaybills.map(e => (
                <tr key={e.id}>
                  <td className="mono">{e.id}</td>
                  <td className="mono"><a className="linkish" onClick={() => ctx.go("invoices")}>{e.inv}</a></td>
                  <td>{e.from} <Icons.Arrow style={{verticalAlign: "middle", color: "var(--ink-3)"}}/> {e.to}</td>
                  <td className="mono">{e.vehicle}</td>
                  <td className="num mono">{e.dist.toLocaleString("en-IN")} km</td>
                  <td className="mono muted">{e.exp}</td>
                  <td><StatusBadge s={e.status}/></td>
                  <td><button className="btn ghost" style={{padding: "2px 6px"}}>···</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Invoice preview card */}
      <div className="card" style={{marginTop: 14}}>
        <div className="card-head">
          <h3>Invoice preview · INV-2026-0418</h3>
          <div style={{display: "flex", gap: 8}}>
            <button className="btn"><Icons.Share/> Share link</button>
            <button className="btn"><Icons.Print/> Print</button>
            <button className="btn primary"><Icons.Download/> PDF</button>
          </div>
        </div>
        <div className="card-body" style={{background: "var(--surface-2)", padding: 24}}>
          <div style={{background: "white", color: "#0a0a0a", maxWidth: 720, margin: "0 auto", border: "1px solid #e7e5dd", padding: 28, fontSize: 11, fontFamily: "var(--font-sans)"}}>
            <div style={{display: "flex", justifyContent: "space-between", alignItems: "flex-start", paddingBottom: 16, borderBottom: "2px solid #0a0a0a"}}>
              <div>
                <div style={{fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: "0.16em", textTransform: "uppercase", color: "#8a8a85"}}>Tax Invoice — original for recipient</div>
                <div style={{fontFamily: "var(--font-serif)", fontStyle: "italic", fontSize: 32, marginTop: 6, letterSpacing: "-0.015em"}}>Aarya Trading Co.</div>
                <div style={{color: "#525252", marginTop: 4}}>12, Lalbagh Rd, Bengaluru 560027 · GSTIN 29ABCDE1234F1Z5</div>
              </div>
              <div style={{textAlign: "right"}}>
                <div style={{fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "#8a8a85"}}>Invoice #</div>
                <div style={{fontFamily: "var(--font-mono)", fontSize: 16, fontWeight: 600, marginTop: 2}}>INV-2026-0418</div>
                <div style={{fontFamily: "var(--font-mono)", fontSize: 10, color: "#525252", marginTop: 8}}>Issued 26 May 2026 · Due 25 Jun 2026</div>
              </div>
            </div>

            <div style={{display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 18, padding: "16px 0", borderBottom: "1px solid #e7e5dd"}}>
              <div>
                <div style={{fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "#8a8a85", marginBottom: 4}}>Bill to</div>
                <div style={{fontWeight: 600}}>Surya Polymers Pvt Ltd</div>
                <div style={{color: "#525252", marginTop: 2}}>Plot 14, MIDC Bhosari, Pune 411026</div>
                <div style={{fontFamily: "var(--font-mono)", marginTop: 4, fontSize: 10}}>GSTIN 27AAFCS9999K1ZL</div>
              </div>
              <div>
                <div style={{fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "#8a8a85", marginBottom: 4}}>Ship to</div>
                <div style={{color: "#525252"}}>Same as billing address.</div>
                <div style={{fontFamily: "var(--font-mono)", marginTop: 4, fontSize: 10}}>Place of supply: 27 — Maharashtra</div>
              </div>
              <div>
                <div style={{fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "#8a8a85", marginBottom: 4}}>E-Invoice / IRN</div>
                <div style={{fontFamily: "var(--font-mono)", fontSize: 9, wordBreak: "break-all", color: "#525252"}}>3914 8821 5544 · ACK 11201 26052026</div>
                <div style={{width: 50, height: 50, marginTop: 6, background: "repeating-linear-gradient(0deg, #0a0a0a 0 2px, transparent 2px 4px), repeating-linear-gradient(90deg, #0a0a0a 0 2px, transparent 2px 4px)", border: "1px solid #0a0a0a"}}/>
              </div>
            </div>

            <table style={{width: "100%", borderCollapse: "collapse", marginTop: 12}}>
              <thead>
                <tr style={{fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: "0.14em", textTransform: "uppercase", color: "#8a8a85"}}>
                  <th style={{textAlign: "left", padding: "6px 8px", borderBottom: "1px solid #e7e5dd"}}>Item</th>
                  <th style={{textAlign: "left", padding: "6px 8px", borderBottom: "1px solid #e7e5dd"}}>HSN</th>
                  <th style={{textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #e7e5dd"}}>Qty</th>
                  <th style={{textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #e7e5dd"}}>Rate</th>
                  <th style={{textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #e7e5dd"}}>GST</th>
                  <th style={{textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #e7e5dd"}}>Amount</th>
                </tr>
              </thead>
              <tbody style={{fontFamily: "var(--font-mono)"}}>
                <tr><td style={{padding: "6px 8px", borderBottom: "1px solid #f4f3ee"}}><span style={{fontFamily: "var(--font-sans)"}}>MS Angle 40x40x5</span></td><td style={{padding: "6px 8px", borderBottom: "1px solid #f4f3ee"}}>72162100</td><td style={{textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #f4f3ee"}}>240 Kg</td><td style={{textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #f4f3ee"}}>₹82</td><td style={{textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #f4f3ee"}}>18%</td><td style={{textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #f4f3ee"}}>₹19,680</td></tr>
                <tr><td style={{padding: "6px 8px", borderBottom: "1px solid #f4f3ee"}}><span style={{fontFamily: "var(--font-sans)"}}>TMT Bar 12mm Fe550</span></td><td style={{padding: "6px 8px", borderBottom: "1px solid #f4f3ee"}}>72142090</td><td style={{textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #f4f3ee"}}>180 Kg</td><td style={{textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #f4f3ee"}}>₹72</td><td style={{textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #f4f3ee"}}>18%</td><td style={{textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #f4f3ee"}}>₹12,960</td></tr>
              </tbody>
            </table>

            <div style={{display: "flex", justifyContent: "flex-end", marginTop: 14}}>
              <div style={{width: 260}}>
                {[
                  ["Subtotal", "₹32,640"],
                  ["IGST 18%", "₹5,875"],
                ].map(([l, v], i) => (
                  <div key={i} style={{display: "flex", justifyContent: "space-between", padding: "4px 0", fontFamily: "var(--font-mono)", fontSize: 11}}>
                    <span style={{color: "#525252"}}>{l}</span>
                    <span>{v}</span>
                  </div>
                ))}
                <div style={{borderTop: "2px solid #0a0a0a", marginTop: 8, paddingTop: 8, display: "flex", justifyContent: "space-between", alignItems: "baseline"}}>
                  <span style={{fontFamily: "var(--font-mono)", fontSize: 10, textTransform: "uppercase", letterSpacing: "0.14em"}}>Total</span>
                  <span style={{fontFamily: "var(--font-serif)", fontStyle: "italic", fontSize: 28}}>₹38,515</span>
                </div>
              </div>
            </div>

            <div style={{marginTop: 24, paddingTop: 14, borderTop: "1px solid #e7e5dd", display: "flex", justifyContent: "space-between", color: "#525252", fontSize: 10}}>
              <div>
                Pay to: HDFC Bank Current ·  4421 · IFSC HDFC0001234<br/>
                UPI: aarya@hdfc
              </div>
              <div style={{textAlign: "right"}}>
                For Aarya Trading Co.<br/>
                <span style={{display: "inline-block", marginTop: 16, fontFamily: "var(--font-serif)", fontStyle: "italic", fontSize: 14, color: "#0a0a0a"}}>Authorised signatory</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ScreenSettings({ ctx }) {
  return (
    <div className="page" data-screen-label="13 Settings">
      <div className="page-head">
        <div>
          <h1 className="page-title">Settings<span className="num">COMPANY · BILLING · INTEGRATIONS</span></h1>
          <div className="page-sub">Configure how Vahi runs for Aarya Trading Co.</div>
        </div>
      </div>

      <div style={{display: "grid", gridTemplateColumns: "200px 1fr", gap: 24}}>
        <div style={{display: "flex", flexDirection: "column", gap: 2}}>
          {["Company profile", "Tax & GSTIN", "Invoice numbering", "Invoice template", "Email & WhatsApp", "Integrations", "Users & roles", "Audit log", "Backup & export", "Billing plan"].map((s, i) => (
            <button key={s} className="rail-item" style={{
              color: i === 1 ? "var(--ink)" : "var(--ink-2)",
              background: i === 1 ? "var(--surface-2)" : "transparent",
              padding: "8px 12px", margin: 0, fontSize: 12.5,
              border: "none", textAlign: "left", borderRadius: 4,
            }}>{s}</button>
          ))}
        </div>

        <div style={{display: "grid", gap: 14}}>
          <div className="card">
            <div className="card-head"><h3>Tax registration</h3><Badge tone="pos"><Icons.Check/> Verified with GSTN</Badge></div>
            <div className="card-body" style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14}}>
              <div className="field">
                <label>GSTIN</label>
                <input defaultValue="29ABCDE1234F1Z5"/>
                <div className="hint">Karnataka · regular taxpayer · active</div>
              </div>
              <div className="field">
                <label>PAN</label>
                <input defaultValue="ABCDE1234F"/>
              </div>
              <div className="field">
                <label>TAN (for TDS)</label>
                <input defaultValue="BLRA12345B"/>
              </div>
              <div className="field">
                <label>Tax regime</label>
                <select><option>Regular (monthly returns)</option><option>QRMP (quarterly)</option><option>Composition</option></select>
              </div>
              <div className="field">
                <label>E-Invoicing</label>
                <select><option>Mandatory — turnover &gt; ₹5 Cr</option><option>Optional</option><option>Off</option></select>
                <div className="hint">Auto-triggers for B2B above limit</div>
              </div>
              <div className="field">
                <label>E-Way bill auto-gen</label>
                <select><option>When goods value &gt; ₹50,000</option><option>Always</option><option>Manual only</option></select>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h3>Default tax rates &amp; rounding</h3></div>
            <div className="card-body" style={{display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14}}>
              <div className="field">
                <label>Default GST rate</label>
                <select><option>18%</option><option>12%</option><option>5%</option><option>28%</option></select>
              </div>
              <div className="field">
                <label>TDS deduction</label>
                <select><option>194Q — 0.10% (above ₹50L)</option><option>None</option></select>
              </div>
              <div className="field">
                <label>Rounding</label>
                <select><option>Nearest ₹1</option><option>Nearest 5p</option><option>None</option></select>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h3>NIC & GSTN connectivity</h3><Badge tone="pos"><span className="live-dot"/>Connected · synced 2m ago</Badge></div>
            <div className="card-body" style={{display: "grid", gap: 10}}>
              {[
                { l: "E-Invoice IRP — NIC primary", v: "Token valid until 26 May 2026, 23:30" },
                { l: "E-Way bill portal — NIC",      v: "Same credentials · auto-refresh enabled" },
                { l: "GSTR-2B fetch",                v: "Auto on 14th of every month" },
                { l: "TallyPrime data import",       v: "Last imported 02 Apr 2026 · 12,840 vouchers" },
              ].map((row, i) => (
                <div key={i} style={{display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: i < 3 ? "1px solid var(--rule)" : "none"}}>
                  <div>
                    <div style={{fontWeight: 500}}>{row.l}</div>
                    <div className="muted-mono" style={{marginTop: 2}}>{row.v}</div>
                  </div>
                  <button className="btn ghost">Reconfigure</button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

window.ScreenEway = ScreenEway;
window.ScreenSettings = ScreenSettings;
