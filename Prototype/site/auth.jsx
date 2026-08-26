// Auth — login, phone OTP, signup, forgot, reset, verify email, 2FA
function AuthShell({ go, children, aside }) {
  return (
    <div className="auth">
      <div className="auth-side">
        <div className="brand" onClick={() => go("home")}>
          <span className="mk" style={{color: "#fff"}}>Vahi</span>
          <span className="tg" style={{color: "#6f7f94", borderColor: "#1e3350"}}>Ledger OS</span>
        </div>
        <div>
          {aside || (
            <>
              <p className="serif" style={{fontSize: 30, lineHeight: 1.25, color: "#fff", margin: 0, maxWidth: "22ch"}}>
                The ledger your CA signs off on.
              </p>
              <p style={{color: "#93a1b4", marginTop: 18, maxWidth: "38ch", fontSize: 14.5}}>
                Billing, purchases, GST returns and books on one set of entries — used by 4,200+ Indian businesses.
              </p>
              <div className="badges" style={{marginTop: 26}}>
                {["ISO 27001", "Data in India", "GSP partner"].map(t => <span className="badge" key={t}>{t}</span>)}
              </div>
            </>
          )}
        </div>
        <div className="mono" style={{fontSize: 10.5, color: "#5d6d83", letterSpacing: ".06em"}}>
          © 2026 VAHI TECHNOLOGIES · TERMS · PRIVACY
        </div>
      </div>
      <div className="auth-main"><div className="auth-box">{children}</div></div>
    </div>
  );
}

function AuthLogin({ go }) {
  const [mode, setMode] = React.useState("email");
  return (
    <AuthShell go={go}>
      <h1>Sign in to Vahi</h1>
      <p className="sub">Welcome back. Your books are where you left them.</p>
      <div style={{display: "flex", gap: 6, marginBottom: 20}}>
        <button className={"b sm" + (mode === "email" ? " p" : "")} onClick={() => setMode("email")}><SI.Mail/> Email</button>
        <button className={"b sm" + (mode === "phone" ? " p" : "")} onClick={() => setMode("phone")}><SI.Phone/> Phone OTP</button>
      </div>

      {mode === "email" ? (
        <>
          <div className="field"><label>Work email</label><input defaultValue="ravi@aaryatrading.in"/></div>
          <div className="field">
            <div className="row-between"><label>Password</label>
              <button className="link-btn" style={{fontSize: 11.5}} onClick={() => go("forgot")}>Forgot?</button></div>
            <input type="password" defaultValue="••••••••••"/>
          </div>
          <label style={{display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--ink-2)", margin: "4px 0 20px"}}>
            <input type="checkbox" defaultChecked/> Keep me signed in on this device
          </label>
          <button className="b p w lg" onClick={() => go("twofa")}>Sign in <SI.Arrow/></button>
        </>
      ) : (
        <>
          <div className="field"><label>Mobile number</label>
            <div style={{display: "flex", gap: 8}}>
              <select style={{width: 88, height: 40, padding: "0 8px", border: "1px solid var(--rule-2)", borderRadius: 5, fontFamily: "var(--fm)"}} defaultValue="+91"><option>+91</option><option>+971</option><option>+65</option></select>
              <input style={{flex: 1}} defaultValue="98220 41128"/>
            </div>
            <div className="hint">A 6-digit code is valid for 10 minutes.</div>
          </div>
          <button className="b p w lg" style={{marginTop: 8}} onClick={() => go("otp")}>Send OTP <SI.Arrow/></button>
        </>
      )}

      <div className="divider">or</div>
      <button className="b w">Continue with Google</button>
      <p style={{fontSize: 13, color: "var(--ink-2)", marginTop: 24, textAlign: "center"}}>
        New to Vahi? <button className="link-btn" onClick={() => go("signup")}>Create an account</button>
      </p>
    </AuthShell>
  );
}

function OtpBoxes({ n = 6, filled = 0 }) {
  return (
    <div className="otp">
      {Array.from({length: n}).map((_, i) => (
        <input key={i} defaultValue={i < filled ? String((i * 3 + 4) % 10) : ""} maxLength="1" inputMode="numeric"/>
      ))}
    </div>
  );
}

function AuthOtp({ go }) {
  return (
    <AuthShell go={go}>
      <button className="link-btn" style={{marginBottom: 18}} onClick={() => go("login")}>← Back to sign in</button>
      <h1>Enter the code</h1>
      <p className="sub">We sent a 6-digit code to <b className="mono" style={{fontSize: 13}}>+91 98220 41128</b> by SMS.</p>
      <OtpBoxes filled={3}/>
      <button className="b p w lg" style={{marginTop: 24}} onClick={() => go("dashboard")}>Verify and continue <SI.Arrow/></button>
      <div className="row-between" style={{marginTop: 18}}>
        <span className="mono" style={{fontSize: 11, color: "var(--ink-3)"}}>RESEND IN 0:24</span>
        <button className="link-btn" onClick={() => go("login")}>Use a different number</button>
      </div>
    </AuthShell>
  );
}

function AuthSignup({ go }) {
  const [pw, setPw] = React.useState("Ledger@2026");
  const score = Math.min(4, Math.floor(pw.length / 3));
  return (
    <AuthShell go={go} aside={
      <>
        <p className="serif" style={{fontSize: 30, lineHeight: 1.25, color: "#fff", margin: 0, maxWidth: "24ch"}}>
          Your first invoice, live in ten minutes.
        </p>
        <div style={{marginTop: 26, display: "grid", gap: 14}}>
          {[["Verify your GSTIN", "We pull your legal name and address from the portal."],
            ["Import from Tally or Excel", "Masters, balances and voucher history come across."],
            ["Raise a compliant invoice", "IRN and e-way bill generated on save."]].map(([t, d], i) => (
            <div key={t} style={{display: "grid", gridTemplateColumns: "22px 1fr", gap: 12}}>
              <span className="mono" style={{fontSize: 11, color: "#6f7f94"}}>0{i + 1}</span>
              <div><div style={{color: "#e8ecf2", fontSize: 14.5, fontWeight: 500}}>{t}</div>
                <div style={{color: "#8895a8", fontSize: 13}}>{d}</div></div>
            </div>
          ))}
        </div>
      </>
    }>
      <h1>Create your account</h1>
      <p className="sub">14 days of Growth, all features. No card required.</p>
      <div style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12}}>
        <div className="field"><label>First name</label><input defaultValue="Ravi"/></div>
        <div className="field"><label>Last name</label><input defaultValue="Kulkarni"/></div>
      </div>
      <div className="field"><label>Work email</label><input defaultValue="ravi@aaryatrading.in"/></div>
      <div className="field"><label>Mobile</label><input defaultValue="+91 98220 41128"/><div className="hint">Used for OTP sign-in and filing alerts.</div></div>
      <div className="field"><label>Password</label>
        <input type="password" value={pw} onChange={e => setPw(e.target.value)}/>
        <div className="strength">{[0, 1, 2, 3].map(i => <i key={i} className={i < score ? "on" : ""}/>)}</div>
        <div className="hint">Minimum 10 characters, one number and one symbol.</div>
      </div>
      <label style={{display: "grid", gridTemplateColumns: "18px 1fr", gap: 8, fontSize: 12.5, color: "var(--ink-2)", margin: "6px 0 18px"}}>
        <input type="checkbox" defaultChecked style={{marginTop: 2}}/>
        <span>I agree to the Terms of Service and Privacy Policy, and to Vahi acting as my GSP-authorised filing agent.</span>
      </label>
      <button className="b p w lg" onClick={() => go("verify")}>Create account <SI.Arrow/></button>
      <div className="divider">or</div>
      <button className="b w">Sign up with Google</button>
      <p style={{fontSize: 13, color: "var(--ink-2)", marginTop: 24, textAlign: "center"}}>
        Already have an account? <button className="link-btn" onClick={() => go("login")}>Sign in</button>
      </p>
    </AuthShell>
  );
}

function AuthVerify({ go }) {
  return (
    <AuthShell go={go}>
      <div style={{width: 42, height: 42, borderRadius: 7, background: "var(--accent-2)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 20}}><SI.Mail/></div>
      <h1>Check your inbox</h1>
      <p className="sub">We sent a verification link to <b>ravi@aaryatrading.in</b>. Open it on this device to continue setting up your books.</p>
      <div className="card flat" style={{padding: 16, marginBottom: 22}}>
        <div className="eyebrow" style={{marginBottom: 8}}>Not arrived?</div>
        <p style={{fontSize: 13, margin: 0, color: "var(--ink-2)"}}>Check spam, and confirm your IT team allows mail from <span className="mono">no-reply@vahi.in</span>. Links expire after 24 hours.</p>
      </div>
      <button className="b p w lg" onClick={() => go("onboarding")}>I have verified — continue <SI.Arrow/></button>
      <div className="row-between" style={{marginTop: 16}}>
        <button className="link-btn">Resend email</button>
        <button className="link-btn" onClick={() => go("signup")}>Change email address</button>
      </div>
    </AuthShell>
  );
}

function AuthForgot({ go }) {
  const [sent, setSent] = React.useState(false);
  return (
    <AuthShell go={go}>
      <button className="link-btn" style={{marginBottom: 18}} onClick={() => go("login")}>← Back to sign in</button>
      {sent ? (
        <>
          <h1>Reset link sent</h1>
          <p className="sub">If an account exists for <b>ravi@aaryatrading.in</b>, a reset link is on its way. It expires in 60 minutes and can be used once.</p>
          <button className="b p w lg" onClick={() => go("reset")}>Open reset link <SI.Arrow/></button>
          <button className="b w" style={{marginTop: 10}} onClick={() => setSent(false)}>Try a different email</button>
        </>
      ) : (
        <>
          <h1>Reset your password</h1>
          <p className="sub">Enter the email on your Vahi account and we will send a single-use reset link.</p>
          <div className="field"><label>Work email</label><input defaultValue="ravi@aaryatrading.in"/></div>
          <button className="b p w lg" style={{marginTop: 8}} onClick={() => setSent(true)}>Send reset link</button>
          <p style={{fontSize: 12.5, color: "var(--ink-3)", marginTop: 18}}>
            Locked out of your email too? Contact <span className="mono">help@vahi.in</span> from your registered mobile number and we will verify you against your GSTIN on record.
          </p>
        </>
      )}
    </AuthShell>
  );
}

function AuthReset({ go }) {
  const [pw, setPw] = React.useState("");
  const score = Math.min(4, Math.floor(pw.length / 3));
  const rules = [["At least 10 characters", pw.length >= 10], ["One number", /\d/.test(pw)], ["One symbol", /[^\w\s]/.test(pw)], ["Not a previous password", pw.length > 0]];
  return (
    <AuthShell go={go}>
      <h1>Set a new password</h1>
      <p className="sub">For <b>ravi@aaryatrading.in</b>. Signing in elsewhere will end those sessions.</p>
      <div className="field"><label>New password</label>
        <input type="password" value={pw} onChange={e => setPw(e.target.value)} placeholder="Enter new password"/>
        <div className="strength">{[0, 1, 2, 3].map(i => <i key={i} className={i < score ? "on" : ""}/>)}</div>
      </div>
      <div className="field"><label>Confirm password</label><input type="password" placeholder="Repeat new password"/></div>
      <div style={{display: "grid", gap: 7, margin: "16px 0 22px"}}>
        {rules.map(([r, ok]) => (
          <div key={r} style={{display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: ok ? "var(--pos)" : "var(--ink-3)"}}>
            <SI.Check/> {r}
          </div>
        ))}
      </div>
      <button className="b p w lg" onClick={() => go("login")}>Update password and sign in</button>
    </AuthShell>
  );
}

function AuthTwoFa({ go }) {
  return (
    <AuthShell go={go}>
      <div style={{width: 42, height: 42, borderRadius: 7, background: "var(--accent-2)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 20}}><SI.Lock/></div>
      <h1>Two-factor verification</h1>
      <p className="sub">Open your authenticator app and enter the current 6-digit code for Vahi — Aarya Trading Co.</p>
      <OtpBoxes filled={0}/>
      <label style={{display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--ink-2)", margin: "18px 0 20px"}}>
        <input type="checkbox"/> Trust this device for 30 days
      </label>
      <button className="b p w lg" onClick={() => go("dashboard")}>Verify and open books <SI.Arrow/></button>
      <div className="row-between" style={{marginTop: 16}}>
        <button className="link-btn">Use a backup code</button>
        <button className="link-btn" onClick={() => go("login")}>Sign in another way</button>
      </div>
    </AuthShell>
  );
}

Object.assign(window, { AuthShell, AuthLogin, AuthOtp, AuthSignup, AuthVerify, AuthForgot, AuthReset, AuthTwoFa, OtpBoxes });
