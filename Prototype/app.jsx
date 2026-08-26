// App shell — sidebar, topbar, route switching, tweaks

const NAV = [
{ sec: "Workspace", items: [
  { id: "dashboard", label: "Dashboard", ico: "Dashboard", kbd: "G D" }]
},
{ sec: "Billing", items: [
  { id: "invoice-new", label: "New invoice", ico: "Plus", kbd: "N" },
  { id: "invoices", label: "Invoices", ico: "Invoice", kbd: "G I" },
  { id: "purchases", label: "Purchase bills", ico: "Cart", kbd: "G P" },
  { id: "eway", label: "E-Way / IRN", ico: "Truck", kbd: "G E" }]
},
{ sec: "Books", items: [
  { id: "clients", label: "Clients", ico: "Users", kbd: "G C" },
  { id: "vendors", label: "Vendors", ico: "Cart", kbd: "G V" },
  { id: "banks", label: "Bank & cash", ico: "Bank", kbd: "G B" },
  { id: "inventory", label: "Inventory", ico: "Box", kbd: "G S" }]
},
{ sec: "Insights", items: [
  { id: "reports", label: "Reports", ico: "Chart", kbd: "G R" }]
},
{ sec: "Setup", items: [
  { id: "settings", label: "Settings", ico: "Cog", kbd: "G ," }]
}];


const SCREEN_META = {
  "dashboard": { crumb: ["Workspace", "Dashboard"], comp: "ScreenDashboard" },
  "invoice-new": { crumb: ["Billing", "New invoice"], comp: "ScreenInvoiceNew" },
  "invoices": { crumb: ["Billing", "Invoices"], comp: "ScreenInvoices" },
  "purchases": { crumb: ["Billing", "Purchase bills"], comp: "ScreenPurchases" },
  "eway": { crumb: ["Billing", "E-Way / IRN"], comp: "ScreenEway" },
  "clients": { crumb: ["Books", "Clients"], comp: "ScreenClients" },
  "vendors": { crumb: ["Books", "Vendors"], comp: "ScreenVendors" },
  "party-detail": { crumb: ["Books", "Clients", "Surya Polymers"], comp: "ScreenPartyDetail" },
  "banks": { crumb: ["Books", "Bank & cash"], comp: "ScreenBanks" },
  "inventory": { crumb: ["Books", "Inventory"], comp: "ScreenInventory" },
  "reports": { crumb: ["Insights", "Reports"], comp: "ScreenReports" },
  "settings": { crumb: ["Setup", "Settings"], comp: "ScreenSettings" }
};

function App() {
  const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
    "theme": "light",
    "market": "IN",
    "density": "dense",
    "accent": "graphite"
  } /*EDITMODE-END*/;

  const [tweaks, setTweak] = useTweaks(TWEAK_DEFAULTS);
  const [route, setRoute] = React.useState("dashboard");

  React.useEffect(() => {
    document.documentElement.setAttribute("data-theme", tweaks.theme || "light");
  }, [tweaks.theme]);

  React.useEffect(() => {
    const onHash = () => {
      const r = location.hash.replace("#", "");
      if (r && SCREEN_META[r]) setRoute(r);
    };
    window.addEventListener("hashchange", onHash);
    onHash();
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = (id) => {
    setRoute(id);
    location.hash = id;
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const ctx = {
    go,
    currency: tweaks.market === "IN" ? "INR" : "USD",
    market: tweaks.market
  };

  const meta = SCREEN_META[route];
  const Screen = window[meta.comp];

  return (
    <div className="app">
      <Sidebar route={route} go={go} />
      <div className="work">
        <Topbar crumb={meta.crumb} tweaks={tweaks} setTweak={setTweak} />
        {Screen ? <Screen ctx={ctx} /> : <div className="page">Screen not found: {route}</div>}
      </div>
      <TweaksPanel title="Tweaks">
        <TweakSection label="Theme">
          <TweakRadio
            label="Mode"
            value={tweaks.theme}
            onChange={(v) => setTweak("theme", v)}
            options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
          
        </TweakSection>
        <TweakSection label="Market">
          <TweakRadio
            label="Region"
            value={tweaks.market}
            onChange={(v) => setTweak("market", v)}
            options={[{ value: "IN", label: "India · ₹" }, { value: "GL", label: "Global · $" }]} />
          
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 9.5, color: "var(--ink-3)", padding: "4px 12px 8px", lineHeight: 1.5 }}>
            Switches currency &amp; tax terminology across the app.
          </div>
        </TweakSection>
        <TweakSection label="Quick navigate">
          <div style={{ display: "grid", gap: 4 }}>
            {Object.entries(SCREEN_META).map(([id, m]) =>
            <button key={id} className="rail-item" onClick={() => go(id)} style={{
              padding: "5px 8px", margin: 0, fontSize: 11.5,
              background: route === id ? "var(--surface-2)" : "transparent",
              color: "var(--ink)"
            }}>
                {m.crumb[m.crumb.length - 1]}
              </button>
            )}
          </div>
        </TweakSection>
      </TweaksPanel>
    </div>);

}

function Sidebar({ route, go }) {
  return (
    <aside className="rail">
      <div className="rail-brand">
        <span className="mark">Vahi</span>
        <span className="dot" />
        <span className="tag">Ledger OS</span>
      </div>

      <nav style={{ flex: 1, overflowY: "auto", paddingBottom: 8 }}>
        {NAV.map((sec, i) =>
        <React.Fragment key={i}>
            <div className="rail-sec" style={{ color: "rgb(70, 70, 54)" }}>{sec.sec}</div>
            {sec.items.map((it) => {
            const Ico = Icons[it.ico];
            return (
              <button
                key={it.id}
                className={"rail-item " + (route === it.id ? "active" : "")}
                onClick={() => go(it.id)}>
                
                  <span className="ico"><Ico /></span>
                  <span>{it.label}</span>
                  <span className="kbd">{it.kbd}</span>
                </button>);

          })}
          </React.Fragment>
        )}
      </nav>

      <div className="rail-foot">
        <div className="avatar">AT</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="name">Aarya Trading Co.</div>
          <div className="org">FY 25-26 · Ravi K.</div>
        </div>
        <Icons.Bell style={{ color: "var(--rail-ink-2)" }} />
      </div>
    </aside>);

}

function Topbar({ crumb, tweaks, setTweak }) {
  return (
    <div className="topbar">
      <div className="crumbs">
        {crumb.map((c, i) =>
        <React.Fragment key={i}>
            {i > 0 && <span className="sep">/</span>}
            <span className={i === crumb.length - 1 ? "here" : ""}>{c}</span>
          </React.Fragment>
        )}
      </div>
      <div className="search">
        <Icons.Search />
        <span>Search invoices, clients, vendors, items, HSN…</span>
        <span className="kbd">⌘ K</span>
      </div>
      <div className="topbar-spacer" />

      <div className="seg" title="Market">
        <button className={tweaks.market === "IN" ? "on" : ""} onClick={() => setTweak("market", "IN")}>IN · ₹</button>
        <button className={tweaks.market === "GL" ? "on" : ""} onClick={() => setTweak("market", "GL")}>Global · $</button>
      </div>

      <button className="icon-btn" title="Toggle theme" onClick={() => setTweak("theme", tweaks.theme === "dark" ? "light" : "dark")}>
        <Icons.Sun />
      </button>
      <button className="icon-btn"><Icons.Bell /></button>
      <button className="btn"><Icons.Plus /> New <span className="kbd">N</span></button>
    </div>);

}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);