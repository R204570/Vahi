// Shared primitives: icons, formatters, layout helpers

const Icons = {
  Dashboard: (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><rect x="2" y="2" width="5" height="5"/><rect x="9" y="2" width="5" height="5"/><rect x="2" y="9" width="5" height="5"/><rect x="9" y="9" width="5" height="5"/></svg>),
  Invoice:   (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M3.5 1.5h7l2.5 2.5V14.5h-9.5z"/><path d="M5.5 6h5M5.5 8.5h5M5.5 11h3"/></svg>),
  List:      (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M3 4h10M3 8h10M3 12h10"/></svg>),
  Cart:      (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M2 3h2l1.5 8h7L14 5H5"/><circle cx="6" cy="14" r="1"/><circle cx="12" cy="14" r="1"/></svg>),
  Users:     (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><circle cx="6" cy="6" r="2.5"/><path d="M2 13c0-2.2 1.8-4 4-4s4 1.8 4 4"/><circle cx="11.5" cy="6" r="1.8"/><path d="M10.5 9.5c2 0 3.5 1.5 3.5 3.5"/></svg>),
  Bank:      (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M2 6L8 2.5l6 3.5M3 6v7M13 6v7M6 6v7M10 6v7M2 13.5h12"/></svg>),
  Box:       (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M2 5l6-3 6 3v6l-6 3-6-3z"/><path d="M2 5l6 3 6-3M8 8v6"/></svg>),
  Chart:     (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M2 13h12M4 11V7M7 11V4M10 11V8M13 11V5"/></svg>),
  Truck:     (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><rect x="1.5" y="4" width="8" height="7"/><path d="M9.5 6.5h3l2 2V11h-5"/><circle cx="4.5" cy="12.5" r="1.3"/><circle cx="11.5" cy="12.5" r="1.3"/></svg>),
  Cog:       (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><circle cx="8" cy="8" r="2"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.5 1.5M11.5 11.5L13 13M3 13l1.5-1.5M11.5 4.5L13 3"/></svg>),
  Plus:      (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}><path d="M8 3v10M3 8h10"/></svg>),
  Search:    (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>),
  Download:  (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M8 2v8M4.5 7L8 10.5 11.5 7M3 13h10"/></svg>),
  Filter:    (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M2 3h12L9.5 8.5V13L6.5 14V8.5z"/></svg>),
  Bell:      (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M3.5 11h9L11 9V6.5a3 3 0 10-6 0V9zM6.5 13a1.5 1.5 0 003 0"/></svg>),
  Sparkle:   (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M8 1.5l1.5 4 4 1.5-4 1.5L8 12.5l-1.5-4-4-1.5 4-1.5z"/></svg>),
  Print:     (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><rect x="3" y="6" width="10" height="6"/><path d="M5 6V2.5h6V6M5 12v1.5h6V12"/></svg>),
  Share:     (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><circle cx="4" cy="8" r="1.6"/><circle cx="12" cy="3.5" r="1.6"/><circle cx="12" cy="12.5" r="1.6"/><path d="M5.5 7.2L10.5 4.3M5.5 8.8L10.5 11.7"/></svg>),
  Trash:     (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M3 4h10M5.5 4V2.5h5V4M4.5 4v9.5h7V4M6.5 6.5v5M9.5 6.5v5"/></svg>),
  Check:     (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" {...p}><path d="M3 8.5L6.5 12 13 4.5"/></svg>),
  Arrow:     (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><path d="M3 8h10M9 4l4 4-4 4"/></svg>),
  Calendar:  (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><rect x="2.5" y="3.5" width="11" height="10"/><path d="M2.5 6.5h11M5 2.5v2M11 2.5v2"/></svg>),
  Sun:       (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><circle cx="8" cy="8" r="2.5"/><path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3.2 3.2l1 1M11.8 11.8l1 1M3.2 12.8l1-1M11.8 4.2l1-1"/></svg>),
  Globe:     (p) => (<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" {...p}><circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12"/></svg>),
};

// Format currency
function fmt(v, opts = {}) {
  const { currency = "INR", compact = false, sign = false } = opts;
  if (v === 0) return currency === "INR" ? "0" : "0";
  const abs = Math.abs(v);
  let str;
  if (compact) {
    if (currency === "INR") {
      if (abs >= 10000000) str = (abs / 10000000).toFixed(2) + " Cr";
      else if (abs >= 100000) str = (abs / 100000).toFixed(2) + " L";
      else if (abs >= 1000) str = (abs / 1000).toFixed(1) + " K";
      else str = abs.toLocaleString("en-IN");
    } else {
      if (abs >= 1e6) str = (abs / 1e6).toFixed(2) + "M";
      else if (abs >= 1e3) str = (abs / 1e3).toFixed(1) + "K";
      else str = abs.toLocaleString("en-US");
    }
  } else {
    str = currency === "INR"
      ? abs.toLocaleString("en-IN", { maximumFractionDigits: 0 })
      : abs.toLocaleString("en-US", { maximumFractionDigits: 0 });
  }
  if (v < 0) str = "−" + str;
  else if (sign && v > 0) str = "+" + str;
  return str;
}

function symbol(currency) { return currency === "INR" ? "₹" : "$"; }

function Money({ v, currency = "INR", compact = false, sign = false, className = "" }) {
  const txt = fmt(v, { currency, compact, sign });
  return (
    <span className={"mono " + className} style={{fontVariantNumeric: "tabular-nums"}}>
      <span style={{color: "var(--ink-3)", marginRight: 3}}>{symbol(currency)}</span>{txt}
    </span>
  );
}

function Badge({ tone, children }) {
  return <span className={"badge " + (tone || "")}><span className="d"/>{children}</span>;
}

function Sparkline({ data, color, height = 36, fill = false }) {
  const w = 200, h = height;
  const max = Math.max(...data), min = Math.min(...data);
  const range = max - min || 1;
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - ((v - min) / range) * (h - 6) - 3;
    return [x, y];
  });
  const line = pts.map((p, i) => (i === 0 ? `M${p[0]},${p[1]}` : `L${p[0]},${p[1]}`)).join(" ");
  const area = line + ` L${w},${h} L0,${h} Z`;
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      {fill && <path d={area} fill={color || "var(--ink)"} opacity="0.08" />}
      <path d={line} fill="none" stroke={color || "var(--ink)"} strokeWidth="1.5" />
    </svg>
  );
}

function Donut({ slices, center }) {
  const r = 60, cx = 70, cy = 70, c = 2 * Math.PI * r;
  const total = slices.reduce((s, x) => s + x.v, 0);
  let acc = 0;
  return (
    <div className="donut">
      <svg viewBox="0 0 140 140">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--rule)" strokeWidth="14"/>
        {slices.map((s, i) => {
          const len = (s.v / total) * c;
          const off = -acc;
          acc += len;
          return (
            <circle key={i} cx={cx} cy={cy} r={r} fill="none"
                    stroke={s.color} strokeWidth="14"
                    strokeDasharray={`${len} ${c - len}`}
                    strokeDashoffset={off}/>
          );
        })}
      </svg>
      <div className="ctr">{center}</div>
    </div>
  );
}

Object.assign(window, { Icons, fmt, symbol, Money, Badge, Sparkline, Donut });
