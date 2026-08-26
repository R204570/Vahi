// Site shell — router, nav, footer, shared primitives
const SI = {
  Check: p => <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" {...p}><path d="M3 8.5l3.2 3.2L13 5"/></svg>,
  Arrow: p => <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><path d="M3 8h9M8.5 4.5L12 8l-3.5 3.5"/></svg>,
  Lock: p => <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5.2a2.5 2.5 0 015 0V7"/></svg>,
  Shield: p => <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M8 2l4.5 1.6v4.2c0 3-2 5.1-4.5 6.2-2.5-1.1-4.5-3.2-4.5-6.2V3.6L8 2z"/></svg>,
  Doc: p => <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M4 2h5l3 3v9H4z"/><path d="M9 2v3h3"/></svg>,
  Bolt: p => <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M9 2L4.5 9H8l-1 5 4.5-7H8l1-5z"/></svg>,
  Phone: p => <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><rect x="5" y="2" width="6" height="12" rx="1.4"/><path d="M7 12h2"/></svg>,
  Mail: p => <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><rect x="2.5" y="4" width="11" height="8" rx="1.2"/><path d="M3 5l5 4 5-4"/></svg>
};

const NAV_ITEMS = [
  ["product", "Product"],
  ["gst", "GST compliance"],
  ["integrations", "Integrations"],
  ["pricing", "Pricing"],
  ["cas", "For CAs"],
  ["security", "Security"]
];

const FOOT = [
  ["Product", [["product", "Overview"], ["gst", "GST & e-invoicing"], ["integrations", "Integrations"], ["pricing", "Pricing"]]],
  ["Solutions", [["cas", "CAs & accountants"], ["product", "Manufacturing"], ["product", "Distribution & trade"], ["product", "Services & agencies"]]],
  ["Company", [["security", "Security & data"], ["contact", "Book a demo"], ["contact", "Contact sales"], ["contact", "Support"]]],
  ["Account", [["login", "Sign in"], ["signup", "Create account"], ["onboarding", "Set up books"], ["forgot", "Reset password"]]]
];

function Nav({ route, go }) {
  return (
    <div className="nav"><div className="nav-in">
      <div className="brand" onClick={() => go("home")}>
        <span className="mk">Vahi</span><span className="tg">Ledger OS</span>
      </div>
      <div className="nav-links">
        {NAV_ITEMS.map(([id, label]) => (
          <button key={id} className={route === id ? "on" : ""} onClick={() => go(id)}>{label}</button>
        ))}
      </div>
      <select className="nav-sel" value={route} onChange={e => go(e.target.value)}>
        <option value="home">Menu — Home</option>
        {NAV_ITEMS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        <option value="contact">Contact</option>
      </select>
      <div className="nav-cta">
        <button className="b g" onClick={() => go("login")}>Sign in</button>
        <button className="b p" onClick={() => go("signup")}>Start free trial</button>
      </div>
    </div></div>
  );
}

function Footer({ go }) {
  return (
    <footer className="foot"><div className="wrap">
      <div className="foot-grid">
        <div>
          <div className="brand" style={{marginBottom: 12}}>
            <span className="mk" style={{color: "#fff"}}>Vahi</span>
            <span className="tg" style={{color: "#6f7f94", borderColor: "#1e3350"}}>Ledger OS</span>
          </div>
          <p style={{margin: 0, maxWidth: "34ch", color: "#93a1b4", fontSize: 13.5}}>
            GST billing, purchase and books software for Indian businesses. Built with the ledger discipline your CA expects.
          </p>
          <div className="mono" style={{fontSize: 11, color: "#6f7f94", marginTop: 18, lineHeight: 1.8}}>
            Vahi Technologies Pvt Ltd<br/>Baner, Pune 411045 · GSTIN 27AABCV1234K1Z9
          </div>
        </div>
        {FOOT.map(([h, items]) => (
          <div key={h}>
            <h5>{h}</h5>
            <ul>{items.map(([id, l], i) => <li key={i}><button onClick={() => go(id)}>{l}</button></li>)}</ul>
          </div>
        ))}
      </div>
      <div className="foot-bot">
        <span>© 2026 Vahi Technologies. All rights reserved.</span>
        <span>Terms · Privacy · GST Suvidha Provider partner · ISO 27001</span>
      </div>
    </div></footer>
  );
}

function Page({ children, go, route }) {
  return (
    <>
      <Nav route={route} go={go} />
      {children}
      <Footer go={go} />
    </>
  );
}

function Sec({ children, tone, tight, style }) {
  return <section className={"sec" + (tone ? " " + tone : "") + (tight ? " tight" : "")} style={style}><div className="wrap">{children}</div></section>;
}

function SecHead({ eyebrow, title, lead }) {
  return (
    <div className="sec-head">
      {eyebrow && <div className="eyebrow">{eyebrow}</div>}
      <h2 className="h2">{title}</h2>
      {lead && <p className="lead">{lead}</p>}
    </div>
  );
}

function Card({ title, children, kicker }) {
  return (
    <div className="card">
      {kicker && <div className="eyebrow" style={{marginBottom: 10}}>{kicker}</div>}
      <h3 className="h3">{title}</h3>
      <p>{children}</p>
    </div>
  );
}

function Band({ items }) {
  return <div className="band">{items.map(([v, l], i) => <div key={i}><div className="v">{v}</div><div className="l">{l}</div></div>)}</div>;
}

function Logos({ names }) {
  return <div className="logos">{names.map((n, i) => <div key={i}>{n}</div>)}</div>;
}

function Badges({ items }) {
  return <div className="badges">{items.map((t, i) => <span className="badge" key={i}><SI.Shield/> {t}</span>)}</div>;
}

function FList({ rows }) {
  return (
    <div className="flist">
      {rows.map(([k, title, body], i) => (
        <div key={i}>
          <div className="k">{k}</div>
          <div className="v"><b>{title}.</b> {body}</div>
        </div>
      ))}
    </div>
  );
}

function CTA({ go, title, sub, primary = "Start 14-day trial", secondary = "Book a demo" }) {
  return (
    <Sec tone="dark">
      <div className="split" style={{display: "grid", gridTemplateColumns: "1.3fr auto", gap: 40, alignItems: "center"}}>
        <div>
          <h2 className="h2" style={{color: "#fff"}}>{title}</h2>
          <p className="lead" style={{color: "#a9b4c4"}}>{sub}</p>
        </div>
        <div style={{display: "flex", gap: 10}}>
          <button className="b lg" style={{background: "#fff", borderColor: "#fff"}} onClick={() => go("signup")}>{primary}</button>
          <button className="b lg" style={{background: "transparent", borderColor: "#31486a", color: "#dce3ec"}} onClick={() => go("contact")}>{secondary}</button>
        </div>
      </div>
    </Sec>
  );
}

const SITE_ROUTES = {
  home: "SiteHome", product: "SiteProduct", gst: "SiteGst", integrations: "SiteIntegrations",
  pricing: "SitePricing", cas: "SiteCas", security: "SiteSecurity", contact: "SiteContact",
  login: "AuthLogin", otp: "AuthOtp", signup: "AuthSignup", forgot: "AuthForgot",
  reset: "AuthReset", verify: "AuthVerify", twofa: "AuthTwoFa", onboarding: "Onboarding"
};
const BARE = ["login", "otp", "signup", "forgot", "reset", "verify", "twofa", "onboarding"];

function Site() {
  const [route, setRoute] = React.useState("home");
  React.useEffect(() => {
    const onHash = () => {
      const r = location.hash.replace("#", "");
      if (r && SITE_ROUTES[r]) setRoute(r);
    };
    window.addEventListener("hashchange", onHash);
    onHash();
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const go = (id) => {
    if (id === "dashboard") { location.href = "Vahi.html"; return; }
    setRoute(id);
    location.hash = id;
    window.scrollTo({top: 0, behavior: "instant"});
  };
  const Comp = window[SITE_ROUTES[route]];
  if (!Comp) return <div style={{padding: 40}}>Missing screen: {route}</div>;
  if (BARE.includes(route)) return <Comp go={go} />;
  return <Page go={go} route={route}><Comp go={go} /></Page>;
}

Object.assign(window, { SI, Nav, Footer, Page, Sec, SecHead, Card, Band, Logos, Badges, FList, CTA, Site });
