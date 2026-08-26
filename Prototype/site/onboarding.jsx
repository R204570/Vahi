// Onboarding — business → GSTIN → numbering → import → team → plan → dashboard
const ONB_STEPS = ["Business", "GSTIN", "Numbering", "Import", "Team", "Plan"];

function Onboarding({ go }) {
  const [i, setI] = React.useState(0);
  const [st, set] = React.useState({
    name: "Aarya Trading Co.", type: "Private limited company", industry: "Wholesale & distribution",
    gstin: "27AABCV1234K1Z9", verified: false,
    prefix: "AT/26-27/", start: "0001", reset: "fy",
    source: "tally", imported: false,
    invites: [{ email: "priya@aaryatrading.in", role: "Accountant" }, { email: "ca@iyerassociates.in", role: "Auditor (read-only)" }],
    plan: "Growth"
  });
  const u = (k, v) => set(s => ({...s, [k]: v}));
  const last = i === ONB_STEPS.length - 1;

  const steps = [
    <StepBusiness st={st} u={u}/>,
    <StepGstin st={st} u={u}/>,
    <StepNumbering st={st} u={u}/>,
    <StepImport st={st} u={u}/>,
    <StepTeam st={st} u={u}/>,
    <StepPlan st={st} u={u}/>
  ];
  const heads = [
    ["Tell us about the business", "This becomes the company name on every invoice and return."],
    ["Verify your GSTIN", "We fetch your registered details from the GST portal so nothing is mistyped."],
    ["Invoice numbering", "Set the series now — Rule 46 requires it to be consecutive within the financial year."],
    ["Bring your existing data", "Optional, and reversible. You can start clean and import later."],
    ["Invite your team", "Your CA gets read-only access free and does not count towards your user limit."],
    ["Choose a plan", "Nothing is charged for 14 days. Change or cancel any time before the trial ends."]
  ];

  return (
    <div className="onb">
      <div className="onb-bar">
        <div className="brand" style={{marginRight: 8}}>
          <span className="mk">Vahi</span><span className="tg">Setup</span>
        </div>
        <div className="steps">
          {ONB_STEPS.map((s, n) => (
            <div key={s} className={"step " + (n === i ? "on" : n < i ? "done" : "")}>
              <span className="n">{n < i ? "✓" : n + 1}</span>{s}
            </div>
          ))}
        </div>
        <button className="b g sm" onClick={() => go("login")}>Save and exit</button>
      </div>

      <div className="onb-body">
        <div className="onb-card">
          <header>
            <div className="eyebrow">Step {i + 1} of {ONB_STEPS.length}</div>
            <h2 className="h2" style={{marginTop: 8}}>{heads[i][0]}</h2>
            <p>{heads[i][1]}</p>
          </header>
          <div className="body">{steps[i]}</div>
          <footer>
            <button className="b g" onClick={() => i === 0 ? go("signup") : setI(i - 1)}>← Back</button>
            <div style={{display: "flex", gap: 8, alignItems: "center"}}>
              {!last && <button className="b g" onClick={() => setI(i + 1)}>Skip</button>}
              <button className="b p" onClick={() => last ? go("dashboard") : setI(i + 1)}>
                {last ? "Open my books" : "Continue"} <SI.Arrow/>
              </button>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}

function Pick({ options, value, onChange }) {
  return (
    <div className="pick">
      {options.map(([v, t, d]) => (
        <button key={v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>
          <span className="dotm"/>
          <span><span className="t">{t}</span>{d && <span className="d">{d}</span>}</span>
        </button>
      ))}
    </div>
  );
}

function StepBusiness({ st, u }) {
  return (
    <>
      <div className="field"><label>Legal business name</label>
        <input value={st.name} onChange={e => u("name", e.target.value)}/>
        <div className="hint">As printed on your GST registration certificate.</div>
      </div>
      <div style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12}}>
        <div className="field"><label>Entity type</label>
          <select value={st.type} onChange={e => u("type", e.target.value)}>
            {["Proprietorship", "Partnership firm", "LLP", "Private limited company", "Public limited company", "HUF", "Trust / society"].map(o => <option key={o}>{o}</option>)}
          </select>
        </div>
        <div className="field"><label>Industry</label>
          <select value={st.industry} onChange={e => u("industry", e.target.value)}>
            {["Wholesale & distribution", "Manufacturing", "Retail", "Construction & infra", "Services & consulting", "Transport & logistics", "Other"].map(o => <option key={o}>{o}</option>)}
          </select>
        </div>
      </div>
      <div style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12}}>
        <div className="field"><label>Financial year starts</label>
          <select defaultValue="1 April 2026"><option>1 April 2026</option><option>1 April 2025</option></select>
        </div>
        <div className="field"><label>Books begin from</label>
          <input defaultValue="01/04/2026" className="mono"/>
          <div className="hint">Earlier entries import as opening balances.</div>
        </div>
      </div>
      <div className="card flat" style={{padding: 14, marginTop: 6}}>
        <p style={{fontSize: 12.5, margin: 0, color: "var(--ink-2)"}}>
          <b>Composition scheme?</b> If you file CMP-08 instead of GSTR-1, switch it on in Settings → Tax after setup. We will adjust the return calendar accordingly.
        </p>
      </div>
    </>
  );
}

function StepGstin({ st, u }) {
  return (
    <>
      <div className="field"><label>GSTIN</label>
        <div style={{display: "flex", gap: 8}}>
          <input className="mono" style={{flex: 1, letterSpacing: ".06em"}} value={st.gstin} onChange={e => u("gstin", e.target.value.toUpperCase())}/>
          <button className="b" style={{height: 40}} onClick={() => u("verified", true)}>Verify</button>
        </div>
        <div className="hint">15 characters. State code 27 = Maharashtra.</div>
      </div>

      {st.verified ? (
        <div className="card" style={{marginTop: 16, borderColor: "var(--pos)"}}>
          <div style={{display: "flex", alignItems: "center", gap: 8, marginBottom: 14}}>
            <span style={{color: "var(--pos)", display: "flex"}}><SI.Check/></span>
            <span className="pill pos">Verified with GST portal</span>
          </div>
          <div style={{display: "grid", gap: 10, fontSize: 13.5}}>
            {[["Legal name", "AARYA TRADING CO."], ["Trade name", "Aarya Trading"], ["Registration type", "Regular — Composition: No"], ["Registered address", "4th floor, Amar Business Zone, Baner Road, Pune 411045"], ["State / place of supply", "27 — Maharashtra"], ["Status", "Active since 12 Jul 2019"]].map(([k, v]) => (
              <div key={k} style={{display: "grid", gridTemplateColumns: "150px 1fr", gap: 12}}>
                <span className="mono" style={{fontSize: 10, letterSpacing: ".09em", textTransform: "uppercase", color: "var(--ink-3)"}}>{k}</span>
                <span>{v}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="card flat" style={{marginTop: 16}}>
          <p style={{fontSize: 13, margin: 0}}>Press <b>Verify</b> and we will pull your legal name, trade name, address and registration type from the portal. Nothing is filed at this step.</p>
        </div>
      )}

      <div style={{marginTop: 18}}>
        <div className="eyebrow" style={{marginBottom: 10}}>Additional registrations</div>
        <button className="b sm">+ Add another GSTIN or branch</button>
        <div className="hint" style={{marginTop: 8}}>Growth includes 3 GSTINs. Each branch keeps its own numbering series and returns.</div>
      </div>
    </>
  );
}

function StepNumbering({ st, u }) {
  const nums = [0, 1, 2].map(n => st.prefix + String(Number(st.start) + n).padStart(st.start.length, "0"));
  return (
    <>
      <div style={{display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 12}}>
        <div className="field"><label>Prefix</label><input className="mono" value={st.prefix} onChange={e => u("prefix", e.target.value)}/></div>
        <div className="field"><label>Start number</label><input className="mono" value={st.start} onChange={e => u("start", e.target.value)}/></div>
      </div>
      <div className="field"><label>Reset series</label>
        <Pick value={st.reset} onChange={v => u("reset", v)} options={[
          ["fy", "Every financial year", "Restarts at 1 April. Standard practice and expected by most auditors."],
          ["never", "Never reset", "One continuous run across years."],
          ["monthly", "Every month", "Adds the month to the prefix automatically."]
        ]}/>
      </div>
      <div className="card flat" style={{marginTop: 6}}>
        <div className="eyebrow" style={{marginBottom: 10}}>Your next three invoices</div>
        <div className="mono" style={{fontSize: 15, color: "var(--navy)", display: "grid", gap: 6}}>
          {nums.map(n => <span key={n}>{n}</span>)}
        </div>
      </div>
      <div style={{marginTop: 16, display: "grid", gap: 10}}>
        {[["Credit notes", "AT/CN/26-27/0001"], ["Purchase vouchers", "AT/PB/26-27/0001"], ["Delivery challans", "AT/DC/26-27/0001"]].map(([k, v]) => (
          <div key={k} style={{display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid var(--rule)", fontSize: 13.5}}>
            <span>{k}</span><span className="mono" style={{fontSize: 12, color: "var(--ink-2)"}}>{v}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function StepImport({ st, u }) {
  return (
    <>
      <Pick value={st.source} onChange={v => { u("source", v); u("imported", false); }} options={[
        ["tally", "Tally Prime company file", "Masters, opening balances, closed vouchers and stock. Reconciliation report included."],
        ["excel", "Excel or CSV", "Use our templates for parties, items and opening balances."],
        ["busy", "Busy / Marg / other", "We convert the backup for you — usually within one business day."],
        ["blank", "Start with blank books", "Nothing imported. You can bring data across later from Settings."]
      ]}/>

      {st.source !== "blank" && (
        <div style={{marginTop: 18}}>
          {st.imported ? (
            <div className="card" style={{borderColor: "var(--pos)"}}>
              <div style={{display: "flex", alignItems: "center", gap: 10, marginBottom: 14}}>
                <span className="pill pos">Import complete</span>
                <span className="mono" style={{fontSize: 11, color: "var(--ink-3)"}}>AARYA-2526.900 · 41.2 MB</span>
              </div>
              <div className="band" style={{border: 0}}>
                {[["842", "Ledgers"], ["6,104", "Vouchers"], ["318", "Stock items"], ["₹0", "Trial balance diff."]].map(([v, l]) => (
                  <div key={l} style={{padding: "14px 16px"}}><div className="v" style={{fontSize: 20}}>{v}</div><div className="l">{l}</div></div>
                ))}
              </div>
              <p style={{fontSize: 12.5, marginTop: 14, color: "var(--ink-2)"}}>Both trial balances agree to the rupee. A full reconciliation report is saved under Reports → Migration.</p>
            </div>
          ) : (
            <div style={{border: "1px dashed var(--rule-2)", borderRadius: 8, padding: "30px 24px", textAlign: "center", background: "var(--paper)"}}>
              <div className="mono" style={{fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--ink-3)"}}>
                Drop your {st.source === "excel" ? ".xlsx / .csv" : ".900 / .tsf backup"} here
              </div>
              <div style={{display: "flex", gap: 8, justifyContent: "center", marginTop: 14}}>
                <button className="b" onClick={() => u("imported", true)}>Choose file</button>
                {st.source === "excel" && <button className="b">Download templates</button>}
              </div>
              <div className="hint" style={{marginTop: 12}}>Up to 2 GB. Encrypted in transit and deleted after the import is confirmed.</div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function StepTeam({ st, u }) {
  const roles = ["Owner", "Accountant", "Billing operator", "Auditor (read-only)"];
  const add = () => u("invites", [...st.invites, { email: "", role: "Billing operator" }]);
  const upd = (i, k, v) => u("invites", st.invites.map((x, n) => n === i ? {...x, [k]: v} : x));
  return (
    <>
      <div style={{display: "grid", gap: 10}}>
        <div style={{display: "grid", gridTemplateColumns: "1fr 190px 32px", gap: 10, alignItems: "center", padding: "10px 12px", background: "var(--paper)", borderRadius: 6}}>
          <span style={{fontSize: 13.5, fontWeight: 500}}>ravi@aaryatrading.in</span>
          <span className="mono" style={{fontSize: 11.5, color: "var(--ink-2)"}}>Owner — you</span>
          <span/>
        </div>
        {st.invites.map((inv, i) => (
          <div key={i} style={{display: "grid", gridTemplateColumns: "1fr 190px 32px", gap: 10, alignItems: "center"}}>
            <input value={inv.email} placeholder="name@company.in" onChange={e => upd(i, "email", e.target.value)}
              style={{height: 38, padding: "0 12px", border: "1px solid var(--rule-2)", borderRadius: 5}}/>
            <select value={inv.role} onChange={e => upd(i, "role", e.target.value)}
              style={{height: 38, padding: "0 10px", border: "1px solid var(--rule-2)", borderRadius: 5}}>
              {roles.map(r => <option key={r}>{r}</option>)}
            </select>
            <button className="b g sm" style={{width: 32, padding: 0}} onClick={() => u("invites", st.invites.filter((_, n) => n !== i))}>×</button>
          </div>
        ))}
      </div>
      <button className="b sm" style={{marginTop: 12}} onClick={add}>+ Add another</button>

      <div className="flist" style={{marginTop: 24}}>
        {[["Accountant", "Full voucher entry, ledgers, returns. Cannot change subscription or users."],
          ["Billing operator", "Sales invoices and receipts only. No purchase or ledger access."],
          ["Auditor", "Read-only across everything, plus the query register. Free, unlimited."]].map(([k, v]) => (
          <div key={k} style={{gridTemplateColumns: "150px 1fr", gap: 22}}>
            <div className="k">{k}</div><div className="v">{v}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function StepPlan({ st, u }) {
  return (
    <>
      <Pick value={st.plan} onChange={v => u("plan", v)} options={[
        ["Starter", "Starter — ₹499/mo", "1 GSTIN, 2 users. Billing, purchases, books and filing."],
        ["Growth", "Growth — ₹1,299/mo", "3 GSTINs, 8 users. Adds 2A/2B reconciliation, inventory, approvals."],
        ["Business", "Business — ₹2,999/mo", "10 GSTINs, 25 users. Adds multi-branch, depreciation, API."],
        ["Enterprise", "Enterprise — custom", "Unlimited GSTINs, SSO, private region. Sales will contact you."]
      ]}/>
      <div className="card flat" style={{marginTop: 18}}>
        <div style={{display: "grid", gap: 9, fontSize: 13.5}}>
          {[["Trial ends", "8 September 2026"], ["First charge", st.plan === "Enterprise" ? "On agreement" : "9 September 2026"], ["Billing cycle", "Yearly — 20% off"], ["Payable then", st.plan === "Starter" ? "₹5,988 + GST" : st.plan === "Growth" ? "₹15,588 + GST" : st.plan === "Business" ? "₹35,988 + GST" : "Custom"]].map(([k, v]) => (
            <div key={k} style={{display: "flex", justifyContent: "space-between"}}>
              <span className="dim">{k}</span><span className="mono">{v}</span>
            </div>
          ))}
        </div>
      </div>
      <p style={{fontSize: 12.5, color: "var(--ink-3)", marginTop: 14}}>
        No card is stored during the trial. We will email a reminder three days before it ends.
      </p>
    </>
  );
}

Object.assign(window, { Onboarding, Pick, StepBusiness, StepGstin, StepNumbering, StepImport, StepTeam, StepPlan });
