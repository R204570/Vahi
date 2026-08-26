// Security & data · Contact / book a demo
function SiteSecurity({ go }) {
  return (
    <>
      <Sec style={{borderTop: 0}}>
        <div style={{maxWidth: "42ch"}}>
          <div className="eyebrow">Security &amp; data</div>
          <h1 className="h1" style={{marginTop: 12, fontSize: "clamp(30px,3.6vw,44px)"}}>Your books stay yours.</h1>
        </div>
        <p className="lead">Financial records carry statutory retention duties and real consequences when they leak. Vahi is built to the controls an auditor asks about, and your data never leaves Indian regions.</p>
        <div style={{marginTop: 28}}>
          <Badges items={["ISO 27001:2022", "SOC 2 Type II", "Data residency: India", "DPDP Act 2023 aligned", "GSP-certified connection"]} />
        </div>
      </Sec>

      <Sec tone="paper">
        <SecHead eyebrow="Controls" title="What is actually in place" />
        <FList rows={[
          ["Encryption", "AES-256 at rest, TLS 1.3 in transit", "Database volumes, backups and document attachments are encrypted with keys rotated quarterly. Enterprise plans may hold their own KMS keys."],
          ["Access", "Least privilege, enforced", "Role-based access down to branch and voucher type, mandatory 2FA for admin roles, and SSO via SAML or OIDC on Enterprise."],
          ["Audit", "Immutable trail", "Every create, edit, delete and export is logged with user, timestamp, IP and prior value. Logs are retained eight years and are exportable."],
          ["Residency", "Mumbai and Hyderabad regions", "Primary and replica both inside India. No cross-border replication, including for backups and log aggregation."],
          ["Backups", "Point-in-time recovery", "Continuous WAL archiving with 35-day point-in-time restore, tested quarterly with a documented RTO of four hours."],
          ["Assurance", "Independent testing", "Annual third-party penetration test and quarterly vulnerability scanning. Summary reports are available under NDA."]
        ]} />
      </Sec>

      <Sec>
        <div className="g3">
          <Card kicker="Portability" title="Export everything, any time">Full company export in Tally-compatible XML, Excel and JSON. No retention hold, no export fee, no support ticket required.</Card>
          <Card kicker="Sub-processors" title="A published list">Hosting, email and payment sub-processors are listed publicly with their function and region, updated 30 days before any change.</Card>
          <Card kicker="Incidents" title="Notification in 72 hours">Any confirmed breach affecting your data is reported within 72 hours with scope, cause and remediation, per DPDP Act obligations.</Card>
        </div>
      </Sec>

      <Sec tone="paper">
        <div className="split" style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 48, alignItems: "center"}}>
          <div>
            <SecHead eyebrow="For your IT and audit review" title="Documents on request"
              lead="Security questionnaires slow down purchases. Ours are answered in advance — request the pack and you will have it the same day." />
            <div style={{display: "flex", gap: 10}}>
              <button className="b p" onClick={() => go("contact")}>Request security pack</button>
              <button className="b" onClick={() => go("contact")}>Speak to our DPO</button>
            </div>
          </div>
          <div className="card" style={{background: "var(--white)"}}>
            {[["ISO 27001 certificate", "PDF"], ["SOC 2 Type II report", "NDA"], ["Penetration test summary", "NDA"], ["Data processing agreement", "PDF"], ["Sub-processor list", "Public"], ["Business continuity plan", "NDA"]].map(([d, t]) => (
              <div key={d} style={{display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 0", borderBottom: "1px solid var(--rule)", fontSize: 14}}>
                <span style={{display: "flex", alignItems: "center", gap: 9}}><span style={{color: "var(--ink-3)", display: "flex"}}><SI.Doc/></span>{d}</span>
                <span className="mono" style={{fontSize: 10, letterSpacing: ".08em", color: "var(--ink-3)"}}>{t}</span>
              </div>
            ))}
          </div>
        </div>
      </Sec>

      <CTA go={go} title="Send us your questionnaire." sub="Most are returned within one business day, including CAIQ and VSA Qualified formats." primary="Start free trial" secondary="Contact security team" />
    </>
  );
}

function SiteContact({ go }) {
  const [sent, setSent] = React.useState(false);
  const [slot, setSlot] = React.useState("Thu 27 Aug · 11:30");
  const slots = ["Wed 26 Aug · 15:00", "Thu 27 Aug · 11:30", "Thu 27 Aug · 16:30", "Fri 28 Aug · 10:00", "Mon 31 Aug · 12:00", "Mon 31 Aug · 17:00"];
  return (
    <>
      <Sec style={{borderTop: 0}}>
        <div className="split" style={{display: "grid", gridTemplateColumns: "1fr 460px", gap: 56, alignItems: "start"}}>
          <div>
            <div className="eyebrow">Contact</div>
            <h1 className="h1" style={{marginTop: 12, fontSize: "clamp(28px,3.2vw,40px)"}}>Book a 30-minute demo.</h1>
            <p className="lead">A specialist who knows GST — not a generalist reading a script. Bring a month of invoices and we will run them through a sandbox company on the call.</p>

            <div className="flist" style={{marginTop: 34}}>
              {[["Sales", "sales@vahi.in", "+91 20 4890 1100"],
                ["Support", "help@vahi.in", "Mon–Sat, 9:00–20:00 IST"],
                ["Migration", "migrate@vahi.in", "Tally, Busy, Marg, Excel"],
                ["Security & DPO", "dpo@vahi.in", "Questionnaires and DPAs"]].map(([k, a, b]) => (
                <div key={k} style={{gridTemplateColumns: "140px 1fr"}}>
                  <div className="k">{k}</div>
                  <div className="v"><b>{a}</b><div className="mono" style={{fontSize: 11.5, color: "var(--ink-3)", marginTop: 3}}>{b}</div></div>
                </div>
              ))}
            </div>

            <div style={{marginTop: 34}}>
              <div className="eyebrow" style={{marginBottom: 10}}>Offices</div>
              <div className="g2">
                <div className="card flat"><h3 className="h3">Pune — registered</h3><p className="mono" style={{fontSize: 12, marginTop: 8}}>4th floor, Amar Business Zone,<br/>Baner Road, Pune 411045</p></div>
                <div className="card flat"><h3 className="h3">Bengaluru</h3><p className="mono" style={{fontSize: 12, marginTop: 8}}>WeWork Salarpuria Magnificia,<br/>Old Madras Road, Bengaluru 560016</p></div>
              </div>
            </div>
          </div>

          <div className="card" style={{position: "sticky", top: 80}}>
            {sent ? (
              <div style={{textAlign: "center", padding: "22px 6px"}}>
                <div style={{width: 40, height: 40, borderRadius: "50%", background: "oklch(0.95 0.04 155)", color: "var(--pos)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px"}}><SI.Check/></div>
                <h3 className="h3">Demo confirmed</h3>
                <p style={{marginTop: 8}}>{slot} IST. A calendar invite with the meeting link is on its way to your inbox.</p>
                <button className="b w" style={{marginTop: 20}} onClick={() => setSent(false)}>Book another slot</button>
              </div>
            ) : (
              <>
                <h3 className="h3" style={{marginBottom: 4}}>Pick a slot</h3>
                <p style={{fontSize: 13, marginBottom: 18}}>All times IST. 30 minutes, screen share, no deck.</p>
                <div className="split" style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 20}}>
                  {slots.map(s => (
                    <button key={s} className={"b sm" + (slot === s ? " p" : "")} style={{height: 36, fontSize: 12}} onClick={() => setSlot(s)}>{s}</button>
                  ))}
                </div>
                <div className="field"><label>Work email</label><input placeholder="ravi@aaryatrading.in"/></div>
                <div className="field"><label>Business name</label><input placeholder="Aarya Trading Co."/></div>
                <div className="split" style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12}}>
                  <div className="field"><label>Monthly invoices</label>
                    <select defaultValue="100–500"><option>Under 100</option><option>100–500</option><option>500–2,000</option><option>2,000+</option></select>
                  </div>
                  <div className="field"><label>Current software</label>
                    <select defaultValue="Tally"><option>Tally</option><option>Busy</option><option>Excel only</option><option>Zoho / other</option><option>Nothing yet</option></select>
                  </div>
                </div>
                <button className="b p w lg" style={{marginTop: 8}} onClick={() => setSent(true)}>Confirm demo</button>
                <div className="mono" style={{fontSize: 10.5, color: "var(--ink-3)", marginTop: 12, textAlign: "center"}}>Or start the trial yourself — <button className="link-btn" onClick={() => go("signup")}>no call needed</button></div>
              </>
            )}
          </div>
        </div>
      </Sec>
    </>
  );
}

Object.assign(window, { SiteSecurity, SiteContact });
