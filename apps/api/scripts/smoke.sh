#!/usr/bin/env bash
# ===========================================================================
# End-to-end smoke test, over real HTTP, against a running API.
#
# Walks the path a new customer actually takes — register, create a company,
# add a customer, raise an invoice, read it back — and then checks that the
# guards refuse what they should.
#
#   npm run dev -w @vahi/api      # in one terminal
#   npm run smoke                 # in another
#
# This file must keep LF line endings. bash will not run a script with CRLF;
# it reports "bad interpreter", which reads like an unrelated problem.
# ===========================================================================
set -uo pipefail

API="${API:-http://localhost:3001/api/v1}"
JAR=$(mktemp)
PASS=0
FAIL=0

check() {
  local label="$1" expected="$2" actual="$3"
  if [[ "$actual" == *"$expected"* ]]; then
    printf '  \033[32mpass\033[0m  %s\n' "$label"
    PASS=$((PASS + 1))
  else
    printf '  \033[31mFAIL\033[0m  %s\n        expected to contain: %s\n        got: %s\n' \
      "$label" "$expected" "${actual:0:400}"
    FAIL=$((FAIL + 1))
  fi
}

# The CSRF token is set as a cookie that script can read, and has to be echoed
# back in a header. A browser attaches the session cookie by itself but cannot
# read this one from another origin — that is the whole of the double-submit
# defence. These helpers do what the real client does.
csrf() { grep -i 'vahi_csrf' "$JAR" 2>/dev/null | awk '{print $7}' | tail -1; }

api() {
  local method="$1" path="$2" body="${3:-}" token
  token=$(csrf)
  if [[ -n "$body" ]]; then
    curl -s -b "$JAR" -c "$JAR" -X "$method" "$API$path" \
      -H 'Content-Type: application/json' ${token:+-H "X-CSRF-Token: $token"} -d "$body"
  else
    curl -s -b "$JAR" -c "$JAR" -X "$method" "$API$path" ${token:+-H "X-CSRF-Token: $token"}
  fi
}

status() {
  local method="$1" path="$2" body="${3:-}" token
  token=$(csrf)
  if [[ -n "$body" ]]; then
    curl -s -o /dev/null -w '%{http_code}' -b "$JAR" -c "$JAR" -X "$method" "$API$path" \
      -H 'Content-Type: application/json' ${token:+-H "X-CSRF-Token: $token"} -d "$body"
  else
    curl -s -o /dev/null -w '%{http_code}' -b "$JAR" -c "$JAR" -X "$method" "$API$path" \
      ${token:+-H "X-CSRF-Token: $token"}
  fi
}

# Response headers only — for RateLimit-* and the replay marker.
headers() {
  local method="$1" path="$2" token
  token=$(csrf)
  curl -s -D - -o /dev/null -b "$JAR" -c "$JAR" -X "$method" "$API$path" \
    ${token:+-H "X-CSRF-Token: $token"}
}

idem() {
  local key="$1" body="$2" token
  token=$(csrf)
  curl -s -b "$JAR" -c "$JAR" -X POST "$API/invoices" \
    -H 'Content-Type: application/json' -H "Idempotency-Key: $key" \
    ${token:+-H "X-CSRF-Token: $token"} -d "$body"
}

idem_headers() {
  local key="$1" body="$2" token
  token=$(csrf)
  curl -s -D - -o /dev/null -b "$JAR" -c "$JAR" -X POST "$API/invoices" \
    -H 'Content-Type: application/json' -H "Idempotency-Key: $key" \
    ${token:+-H "X-CSRF-Token: $token"} -d "$body"
}

json() {
  node -e "try{const d=JSON.parse(require('fs').readFileSync(0,'utf8'));const v=$2;process.stdout.write(v==null?'':String(v))}catch(e){process.stdout.write('')}" <<<"$1"
}

echo
echo "Vahi API smoke test — $API"
echo

# --- unauthenticated ---------------------------------------------------------
echo "Before signing in"
check "health is open"                   '"status":"ok"'  "$(api GET /health)"
check "capabilities lists voucher types" 'sales_invoice'  "$(api GET /capabilities)"
check "invoices require a session"       '401'            "$(status GET /invoices)"
check "companies require a session"      '401'            "$(status GET /companies)"
echo

# --- register ----------------------------------------------------------------
EMAIL="smoke-$(date +%s)-$RANDOM@vahi.test"
echo "Registering $EMAIL"
REG=$(api POST /auth/register "{
  \"email\": \"$EMAIL\",
  \"password\": \"correct horse battery staple\",
  \"fullName\": \"Smoke Tester\",
  \"organizationName\": \"Smoke Test Traders\",
  \"organizationKind\": \"business\",
  \"acceptedTerms\": true
}")
# Registration is the root of every check below: without a session, the other
# sixty are meaningless. If the auth limiter has been tripped — running this
# suite three times inside five minutes will do it, which is the control
# working — stop here and say so, rather than emitting sixty failures that all
# have the same cause and none of which is a regression.
if [[ "$REG" == *'"status":429'* ]]; then
  echo
  printf '  [33mThe authentication rate limit is in force.[0m
'
  printf '  This suite makes about nine auth calls per run, and the limit is 20
'
  printf '  per five minutes per address — so a third run inside that window trips
'
  printf '  it. That is the limiter doing its job. Wait a few minutes and rerun.
'
  echo
  rm -f "$JAR"
  exit 2
fi

check "registration succeeds" '"ok":true' "$REG"
check "session cookie is set" 'vahi_at'   "$(cat "$JAR")"

CONTEXT=$(api GET /auth/context)
check "context returns the org"      'Smoke Test Traders' "$CONTEXT"
check "owner holds every permission" 'invoice:post'       "$CONTEXT"
echo

# --- password policy ---------------------------------------------------------
echo "Password policy"
# 12+ characters, so it clears the length rule and actually reaches the breach
# check — a shorter one would only ever exercise the minimum length.
WEAK=$(api POST /auth/register '{
  "email": "weak@vahi.test", "password": "password1234", "fullName": "Weak",
  "organizationName": "Weak Co", "acceptedTerms": true
}')
check "a breached password is rejected" 'breach' "$WEAK"

TRIVIAL=$(api POST /auth/register '{
  "email": "trivial@vahi.test", "password": "849302847561", "fullName": "Trivial",
  "organizationName": "Trivial Co", "acceptedTerms": true
}')
check "an all-digit password is rejected" 'breach' "$TRIVIAL"

SHORT=$(api POST /auth/register '{
  "email": "short@vahi.test", "password": "short", "fullName": "Short",
  "organizationName": "Short Co", "acceptedTerms": true
}')
check "a short password is rejected" '12 characters' "$SHORT"
echo

# --- company -----------------------------------------------------------------
echo "Provisioning a company"
COMPANY=$(api POST /companies '{
  "legalName": "Smoke Test Traders Pvt Ltd",
  "entityType": "private_limited",
  "booksBeginOn": "2025-04-01"
}')
COMPANY_ID=$(json "$COMPANY" 'd.companyId')
FY_ID=$(json "$COMPANY" 'd.financialYearId')
check "company is provisioned"      '"accountCount"' "$COMPANY"
check "chart of accounts is seeded" '44'             "$(json "$COMPANY" 'd.accountCount')"
echo "  company=$COMPANY_ID"
echo

# --- GSTIN registration ------------------------------------------------------
# The regression this guards: onboarding validated a GSTIN, accepted it, and
# then discarded it. The user believed their registration was on file and would
# have found out otherwise when their first invoice taxed the wrong way.
echo "GST registration"
GSTREG=$(api POST "/companies/$COMPANY_ID/gst-registrations" '{"gstin": "27AAPFU0939F1ZV"}')
check "a GSTIN is saved against the company" '"stateCode":"27"' "$GSTREG"
check "the first one becomes primary"        '"isPrimary":true'  "$GSTREG"
check "it reads back on the company"         '27AAPFU0939F1ZV'   "$(api GET "/companies/$COMPANY_ID")"
check "a duplicate is refused" 'already registered'   "$(api POST "/companies/$COMPANY_ID/gst-registrations" '{"gstin": "27AAPFU0939F1ZV"}')"
check "an invalid check digit never reaches the database" 'check digit'   "$(api POST "/companies/$COMPANY_ID/gst-registrations" '{"gstin": "27AAPFU0939F1ZX"}')"
echo

# --- signing in again --------------------------------------------------------
# Regression. Sign-in looked up the user's company without a tenant scope, so
# row-level security answered "none" and every returning user got empty books.
# Its own cookie jar, so the session the rest of this file uses is untouched.
echo "Signing in again"
AGAIN=$(JAR=$(mktemp)
  api POST /auth/login "{\"email\": \"$EMAIL\", \"password\": \"correct horse battery staple\"}" >/dev/null
  api GET /auth/context; rm -f "$JAR")
check "the company is still selected"     "\"activeCompanyId\":\"$COMPANY_ID\"" "$AGAIN"
check "it is listed for the switcher"     'Smoke Test Traders Pvt Ltd'          "$AGAIN"
check "with its GSTIN"                    '"primaryGstin":"27AAPFU0939F1ZV"'    "$AGAIN"
echo

# --- signing in over an ended session ----------------------------------------
# Regression. The guard judged a leftover cookie before the password, so after
# a reset or a sign-out elsewhere the browser refused the right password until
# the old cookie aged out. The cookie is put back by hand because our own
# logout clears it; a session ended from another device does not.
echo "Signing in over an ended session"
STALE=$(
  JAR=$(mktemp); OLD=$(mktemp)
  LOGIN="{\"email\": \"$EMAIL\", \"password\": \"correct horse battery staple\"}"
  api POST /auth/login "$LOGIN" >/dev/null
  cp "$JAR" "$OLD"
  api POST /auth/logout >/dev/null
  cp "$OLD" "$JAR"
  printf 'private=%s ' "$(status GET /companies)"
  cp "$OLD" "$JAR"
  printf 'wrong=%s ' "$(status POST /auth/login "{\"email\": \"$EMAIL\", \"password\": \"not the password at all\"}")"
  cp "$OLD" "$JAR"
  printf 'login=%s ' "$(status POST /auth/login "$LOGIN")"
  printf 'after=%s' "$(status GET /companies)"
  rm -f "$JAR" "$OLD"
)
check "the ended session opens nothing"        'private=401' "$STALE"
check "a wrong password is still refused"      'wrong=401'   "$STALE"
check "the right password signs in"            'login=200'   "$STALE"
check "and the new session works"              'after=200'   "$STALE"
echo

# --- item master -------------------------------------------------------------
echo "Items"
ITEM=$(api POST /items '{"name": "Cotton fabric 40s", "hsnCode": "5208", "gstRate": "5", "saleRate": "250"}')
check "an item is created with an allocated SKU" '"sku":"SKU-0001"' "$ITEM"
check "and is listed for the editor's picker"    'Cotton fabric 40s' "$(api GET /items)"
check "HSN lookup returns the rate in force"     '"gstRate":"5"'     "$(api GET '/hsn?q=5208')"
echo

# --- party -------------------------------------------------------------------
echo "Adding a customer"
PARTY=$(api POST /parties '{
  "name": "Sunrise Garments",
  "role": "customer",
  "gstin": "27AAPFU0939F1ZV",
  "paymentTermsDays": 30
}')
PARTY_ID=$(json "$PARTY" 'd.id')
check "party is created" '"code":"P-0001"' "$PARTY"

BADGSTIN=$(api POST /parties '{"name": "Bad GSTIN Co", "role": "customer", "gstin": "27AAPFU0939F1ZX"}')
check "an invalid GSTIN is refused" 'check digit' "$BADGSTIN"
echo

# --- invoice -----------------------------------------------------------------
echo "Raising an invoice"
INVOICE=$(api POST /invoices "{
  \"financialYearId\": \"$FY_ID\",
  \"voucherDate\": \"2025-06-15\",
  \"partyId\": \"$PARTY_ID\",
  \"placeOfSupply\": \"27\",
  \"lines\": [
    {\"lineNo\": 1, \"description\": \"Cotton fabric\", \"quantity\": \"100\", \"rate\": \"250\", \"gstRate\": \"5\"},
    {\"lineNo\": 2, \"description\": \"Polyester blend\", \"quantity\": \"50\", \"rate\": \"310\", \"gstRate\": \"12\"}
  ]
}")
INVOICE_ID=$(json "$INVOICE" 'd.id')
check "invoice posts"       '"status":"posted"' "$INVOICE"
check "number is allocated" 'INV/25-26/0001'    "$INVOICE"
check "total is right"      '43610.0000'        "$INVOICE"
check "tax is right"        '3110.0000'         "$INVOICE"

DETAIL=$(api GET "/invoices/$INVOICE_ID")
check "invoice reads back"      'Cotton fabric' "$DETAIL"
check "CGST and SGST are split" 'cgst'          "$DETAIL"

LIST=$(api GET /invoices)
check "invoice appears in the list" 'INV/25-26/0001' "$LIST"

SECOND=$(api POST /invoices "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-06-16\", \"partyId\": \"$PARTY_ID\",
  \"placeOfSupply\": \"29\",
  \"lines\": [{\"lineNo\": 1, \"description\": \"Export lot\", \"quantity\": \"10\", \"rate\": \"1000\", \"gstRate\": \"18\"}]
}")
check "numbering is consecutive" 'INV/25-26/0002' "$SECOND"
check "other state charges IGST" '1800.0000'      "$SECOND"
echo

# --- discounts ---------------------------------------------------------------
# The regression this guards: callers default discountAmount to the string '0',
# which is truthy, so a percentage discount was silently dropped and the
# customer was charged full price on every invoice raised through the API.
echo "Discounts"
DISCOUNTED=$(api POST /invoices "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-06-18\", \"partyId\": \"$PARTY_ID\",
  \"placeOfSupply\": \"27\",
  \"lines\": [{\"lineNo\": 1, \"description\": \"Discounted lot\", \"quantity\": \"100\", \"rate\": \"250\", \"discountPct\": \"5\", \"gstRate\": \"5\"}]
}")
# 100 x 250 = 25,000 less 5% = 23,750 taxable; 5% GST = 1,187.50; total 24,937.50 -> 24,938
check "a percentage discount reduces the taxable value" '1187.5000' "$DISCOUNTED"
check "and the total reflects it"                        '24938.0000' "$DISCOUNTED"
echo

# --- validation --------------------------------------------------------------
echo "Validation"
NOLINES=$(api POST /invoices "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-06-17\", \"partyId\": \"$PARTY_ID\",
  \"placeOfSupply\": \"27\", \"lines\": []
}")
check "an invoice with no lines is refused" 'lines' "$NOLINES"

NEGATIVE=$(api POST /invoices "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-06-17\", \"partyId\": \"$PARTY_ID\",
  \"placeOfSupply\": \"27\",
  \"lines\": [{\"lineNo\": 1, \"description\": \"x\", \"quantity\": \"-5\", \"rate\": \"100\", \"gstRate\": \"18\"}]
}")
check "a negative quantity is refused" 'more than zero' "$NEGATIVE"

BADSTATUS=$(api GET "/invoices?status=not_a_status")
check "an unknown status filter is a 422, not a 500" 'validation-failed' "$BADSTATUS"
echo

# --- statement ---------------------------------------------------------------
echo "Party statement"
STATEMENT=$(api GET "/parties/$PARTY_ID/statement")
check "statement is drawn from the ledger" 'INV/25-26/0001' "$STATEMENT"
echo

# --- idempotency (TR-5.3) ----------------------------------------------------
# The failure this prevents: a network timeout on POST /invoices leaves the
# client not knowing whether the invoice posted, and the safe-looking move —
# retry — produces a second invoice with a second gapless number.
echo "Idempotency"
IDEM_BODY="{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-06-20\", \"partyId\": \"$PARTY_ID\",
  \"placeOfSupply\": \"27\",
  \"lines\": [{\"lineNo\": 1, \"description\": \"Idempotent lot\", \"quantity\": \"1\", \"rate\": \"5000\", \"gstRate\": \"18\"}]
}"
KEY="smoke-$(date +%s)-$RANDOM"

FIRST=$(idem "$KEY" "$IDEM_BODY")
FIRST_NUM=$(json "$FIRST" 'd.number')
check "the first request posts" '"status":"posted"' "$FIRST"

REPLAY=$(idem "$KEY" "$IDEM_BODY")
REPLAY_NUM=$(json "$REPLAY" 'd.number')
check "a replay returns the original, not a second invoice" "$FIRST_NUM" "$REPLAY_NUM"
check "the replay is marked as one" 'Idempotency-Replayed: true' \
  "$(idem_headers "$KEY" "$IDEM_BODY")"

REUSED=$(idem "$KEY" "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-06-21\", \"partyId\": \"$PARTY_ID\",
  \"placeOfSupply\": \"27\",
  \"lines\": [{\"lineNo\": 1, \"description\": \"Different\", \"quantity\": \"1\", \"rate\": \"999\", \"gstRate\": \"18\"}]
}")
check "the same key with a different body is refused" 'already used for a different request' "$REUSED"
echo

# --- rate limiting (TR-5.7) --------------------------------------------------
echo "Rate limiting"
RL=$(headers GET /invoices)
check "reads report their limit"  'RateLimit-Limit:'     "$RL"
check "reads report what is left" 'RateLimit-Remaining:' "$RL"
check "the policy is stated"      'RateLimit-Policy:'    "$RL"
echo

# --- CSRF (SEC-3.5) ----------------------------------------------------------
echo "CSRF"
# Deliberately bypasses the helper: no X-CSRF-Token header.
NO_TOKEN=$(curl -s -b "$JAR" -c "$JAR" -X POST "$API/parties" \
  -H 'Content-Type: application/json' -d '{"name": "CSRF Probe Ltd", "role": "customer"}')
check "a cookie-authenticated mutation without the token is refused" \
  'could not be verified' "$NO_TOKEN"

WITH_TOKEN=$(api POST /parties '{"name": "CSRF Allowed Ltd", "role": "customer"}')
check "the same mutation with the token succeeds" '"code":"P-' "$WITH_TOKEN"
echo

# --- second factor -----------------------------------------------------------
# The riskiest part of field-level encryption: the TOTP secret is sealed on
# enrolment and unsealed on every login. If the unseal is wrong, users are
# locked out of their own accounts and only find out at the worst moment.
echo "Second factor"
BEGIN=$(api POST /auth/mfa/begin)
SECRET=$(json "$BEGIN" 'd.secret')
check "enrolment returns a secret and a URI" 'otpauth://' "$BEGIN"

CODE=$(node -e "
  const { authenticator } = require('otplib');
  process.stdout.write(authenticator.generate(process.argv[1]));
" "$SECRET")

CONFIRM=$(api POST /auth/mfa/confirm "{\"totp\": \"$CODE\"}")
check "a code from the sealed secret verifies" 'backupCodes' "$CONFIRM"

BADCODE=$(api POST /auth/mfa/confirm '{"totp": "000000"}')
check "a wrong code is refused" 'not right' "$BADCODE"

# Enrolling used to revoke every session including the one doing the enrolling,
# so turning on 2FA logged you out of the screen you were standing on.
check "the enrolling session survives"   '200'               "$(status GET /auth/context)"
check "and context reports it is on"     '"mfaEnabled":true' "$(api GET /auth/context)"

# The device list and the enrolment endpoints both existed with no screen
# reaching them until the settings page was built.
DEVICES=$(api GET /auth/devices)
check "the signed-in device list reads"  '[' "$DEVICES"
check "and shows this session"           'true' "$(json "$DEVICES" 'd.length >= 1')"
echo

# --- password reset (SEC: no account enumeration) ----------------------------
# The response must be identical whether or not the address has an account.
# A "no such user" here is a free enumeration oracle: point it at a list of
# addresses and it reports which companies use Vahi.
echo "Password reset"
KNOWN=$(status POST /auth/forgot-password "{\"email\": \"$EMAIL\"}")
if [[ "$KNOWN" == "429" ]]; then
  # Five per fifteen minutes per IP, and each run of this suite spends two of
  # them. Three runs back to back exhausts the budget, which is the limiter
  # working — reporting it as a failure sends the next reader hunting a bug in
  # the reset path that is not there.
  printf '  [33mskip[0m  reset checks — the per-IP limiter is in force from an earlier run
'
else
  check "a reset for a known address is accepted"   '204' "$KNOWN"
  check "a reset for an unknown address looks the same" '204'   "$(status POST /auth/forgot-password '{"email": "definitely-nobody@vahi.test"}')"
fi
check "a junk reset token is refused" '"valid":false'   "$(api GET '/auth/reset-password/check?token=not-a-real-token-at-all')"
echo

# --- purchases and input credit ----------------------------------------------
echo "Purchases"
SUPPLIER=$(api POST /parties '{"name": "Nandi Fabrics", "role": "supplier", "gstin": "29AAGCB7383J1Z4"}')
SUPPLIER_ID=$(json "$SUPPLIER" 'd.id')

NOREF=$(api POST /purchases "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-06-20\", \"partyId\": \"$SUPPLIER_ID\",
  \"placeOfSupply\": \"27\", \"reference\": \"\",
  \"lines\": [{\"lineNo\": 1, \"description\": \"Grey cloth\", \"quantity\": \"200\", \"rate\": \"180\", \"gstRate\": \"5\"}]
}")
check "a bill with no supplier bill number is refused" 'reference' "$NOREF"

BILL=$(api POST /purchases "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-06-20\", \"partyId\": \"$SUPPLIER_ID\",
  \"placeOfSupply\": \"27\", \"reference\": \"NF/2025/8841\",
  \"lines\": [{\"lineNo\": 1, \"description\": \"Grey cloth\", \"quantity\": \"200\", \"rate\": \"180\", \"gstRate\": \"5\"}],
  \"post\": true}")
# 200 x 180 = 36,000 taxable; 5% = 1,800 credit; 37,800 owed.
check "a purchase bill posts"        '"status":"posted"' "$BILL"
check "with its own internal number" 'PB/25-26/'         "$BILL"
check "and the right input credit"   '1800.0000'         "$BILL"

# Under reverse charge the supplier charges nothing, so only the taxable value
# is owed — but the tax is recorded twice, as liability and as credit.
RCM=$(api POST /purchases "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-06-21\", \"partyId\": \"$SUPPLIER_ID\",
  \"placeOfSupply\": \"27\", \"reference\": \"NF/2025/8842\", \"isReverseCharge\": true,
  \"lines\": [{\"lineNo\": 1, \"description\": \"Freight\", \"quantity\": \"1\", \"rate\": \"10000\", \"gstRate\": \"18\"}],
  \"post\": true}")
check "a reverse-charge bill posts" '"status":"posted"' "$RCM"
check "and owes the supplier no tax" '10000.0000'       "$(json "$(api GET "/purchases/$(json "$RCM" 'd.id')")" 'd.outstanding')"
check "it appears in the list"      'NF/2025/8841'      "$(api GET /purchases)"
echo

# --- opening a bill ----------------------------------------------------------
# A bill is read to answer different questions from an invoice: how much credit
# it carried, what the supplier called it, and whether we have paid it.
echo "Bill detail"
BILL_ID=$(json "$BILL" 'd.id')
BDETAIL=$(api GET "/purchases/$BILL_ID")
check "the supplier's own number leads"  'NF/2025/8841'        "$BDETAIL"
check "our internal number is there too" 'PB/25-26/'           "$BDETAIL"
check "the ledger entries are carried"   '"journal"'           "$BDETAIL"
check "including the input credit leg"   'Input Credit'        "$BDETAIL"
check "nothing is paid against it yet"   '"allocations":[]'    "$BDETAIL"
check "so the whole bill is outstanding" '37800'               "$(json "$BDETAIL" 'd.outstanding')"

# --- paying a supplier -------------------------------------------------------
# Regression, and a bad one: the no-tax valuation path summed a draft's debits,
# so a payment — which supplies its bank leg as a credit — posted worth nil, and
# every allocation against a bill was refused as over-applied. Supplier payments
# did not work at all.
echo "Paying a supplier"
# The cash account is looked up here rather than reused: the receipts section
# below runs after this one and defines its own.
BANK_ID=$(json "$(api GET '/accounts?kind=cash')" 'd.items[0] && d.items[0].id')
PAYMENT=$(api POST /receipts "{
  \"kind\": \"payment\", \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-06-28\",
  \"partyId\": \"$SUPPLIER_ID\", \"bankAccountId\": \"$BANK_ID\", \"amount\": \"20000\",
  \"allocations\": [{\"voucherId\": \"$BILL_ID\", \"amount\": \"20000\"}]}")
check "a payment to a supplier posts"    '"status":"posted"'   "$PAYMENT"
check "on its own series, not the receipt one" 'PY/25-26/'     "$PAYMENT"
check "and is worth the money that left" '20000'               "$(json "$PAYMENT" 'd.grandTotal')"

BPAID=$(api GET "/purchases/$BILL_ID")
check "the bill records the payment"     '"allocations":[{'    "$BPAID"
check "and now owes the balance"         '17800'               "$(json "$BPAID" 'd.outstanding')"
OWED=$(api GET "/receipts/outstanding/$SUPPLIER_ID?kind=payment")
check "what we owe them lists that bill" "$BILL_ID"            "$OWED"
check "a receipt has nothing to clear there" '"documents":[]'  "$(api GET "/receipts/outstanding/$SUPPLIER_ID?kind=receipt")"
check "payments can be listed alone"     'PY/25-26/'           "$(api GET '/receipts?kind=payment')"
check "and do not appear among receipts" '"items":[]'          "$(api GET '/receipts?kind=receipt')"
check "an unknown kind is refused"       '"status":4'          "$(api GET '/receipts?kind=nonsense')"
WRONG=$(api POST /receipts "{
  \"kind\": \"payment\", \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-06-28\",
  \"partyId\": \"$PARTY_ID\", \"bankAccountId\": \"$BANK_ID\", \"amount\": \"100\",
  \"allocations\": [{\"voucherId\": \"$INVOICE_ID\", \"amount\": \"100\"}]}")
check "a payment cannot clear an invoice" 'not a supplier bill' "$WRONG"
echo

# --- opening a document ------------------------------------------------------
# You could post an invoice and not open it. The detail payload carries what
# Rule 46 requires on the face of the document, plus the two views only we see:
# the ledger entries and what has settled it.
echo "Invoice detail"
DETAIL=$(api GET "/invoices/$INVOICE_ID")
check "the supplier is named"          '"supplier"'        "$DETAIL"
check "with the GSTIN Rule 46 requires" '27AAPFU0939F1ZV'  "$DETAIL"
check "the buyer is named"             'Sunrise Garments'  "$DETAIL"
check "HSN appears per line"           '"hsnCode"'         "$DETAIL"
check "the ledger entries come with it" '"journal"'        "$DETAIL"
check "and the settlement position"    '"outstanding"'     "$DETAIL"
echo

# --- receipts and allocation -------------------------------------------------
# Until a receipt clears an invoice, every invoice ever raised is outstanding
# and the cash position is fiction.
echo "Receipts"
CASH_ID=$(json "$(api GET '/accounts?kind=cash')" 'd.items[0] && d.items[0].id')
check "the chart of accounts is readable" 'Cash in Hand' "$(api GET '/accounts?kind=cash')"

BEFORE=$(api GET "/receipts/outstanding/$PARTY_ID")
check "the invoice shows as outstanding" 'INV/25-26/0001' "$BEFORE"

RECEIPT=$(api POST /receipts "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-07-01\", \"partyId\": \"$PARTY_ID\",
  \"bankAccountId\": \"$CASH_ID\", \"amount\": \"5000\", \"reference\": \"UTR-4471\",
  \"allocations\": [{\"voucherId\": \"$INVOICE_ID\", \"amount\": \"5000\"}]
}")
check "a receipt posts"                '"status":"posted"' "$RECEIPT"
check "with its own number"            'RC/25-26/'         "$RECEIPT"
check "and applies to the invoice"     '"allocated":"5000.0000"' "$RECEIPT"

AFTER=$(api GET "/receipts/outstanding/$PARTY_ID")
# 43,610 invoiced, 5,000 received, so 38,610 remains.
check "the invoice is outstanding for the balance" '38610.0000' "$AFTER"

# Over-allocation makes an invoice show as over-paid and drives receivables
# negative — a figure that cannot be explained in an audit.
OVER=$(api POST /receipts "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-07-02\", \"partyId\": \"$PARTY_ID\",
  \"bankAccountId\": \"$CASH_ID\", \"amount\": \"99000\",
  \"allocations\": [{\"voucherId\": \"$INVOICE_ID\", \"amount\": \"99000\"}]
}")
check "over-allocating an invoice is refused" 'outstanding' "$OVER"

check "receipts appear in the list" 'UTR-4471' "$(api GET /receipts)"
echo

# --- the trial balance -------------------------------------------------------
# PRD §5.1 makes this the exit criterion for R1: a CA audits a month and the
# trial balance ties. Every constraint in the ledger exists so that it does, and
# until something computes it none of that is visible to anyone but a reader of
# SQL.
echo "Trial balance"
TB=$(api GET "/reports/trial-balance?to=2026-03-31")
check "the report runs"                  '"title":"Trial balance"' "$TB"
check "it carries input credit as an asset"  'CGST Input Credit'   "$TB"
check "and output tax as a liability"        'CGST Payable'        "$TB"
check "and the cash that has actually arrived" 'Cash in Hand'      "$TB"
check "debits equal credits"             '"balanced":true'         "$TB"
check "and the difference is exactly nil" '"difference":"0.0000"'  "$TB"
check "with no warnings"                 '"warnings":[]'           "$TB"
check "the index is built from the registry" 'trial-balance'       "$(api GET /reports)"
check "and lists every registered report"     'balance-sheet'       "$(api GET /reports)"
check "CSV export is offered"            'Debit,Credit'            "$(api GET '/reports/trial-balance/export.csv?to=2026-03-31')"
echo

# --- the financial statements ------------------------------------------------
echo "Financial statements"
PL=$(api GET "/reports/profit-and-loss?from=2025-04-01&to=2026-03-31")
check "the profit and loss account runs" '"title":"Profit and loss"' "$PL"
check "it reports a result"              '"profit"'                  "$PL"
# GST collected is owed to the government, not revenue. Including it would
# overstate income by the tax on every sale.
check "and excludes the tax accounts"    'true'   "$(node -e "const d=JSON.parse(process.argv[1]);process.stdout.write(String(!d.rows.some(r=>String(r.label).includes('Payable'))))" "$PL")"

BS=$(api GET "/reports/balance-sheet?to=2026-03-31")
check "the balance sheet runs"           '"title":"Balance sheet"'   "$BS"
# It balances only because the year's result is inside equity — the difference
# would otherwise *be* the profit.
check "it balances"                      '"balanced":true'           "$BS"
check "with the period profit in equity" 'Profit for the current period' "$BS"
check "and agrees with the P and L"      'true'   "$(node -e "const a=JSON.parse(process.argv[1]),b=JSON.parse(process.argv[2]);process.stdout.write(String(a.summary.currentPeriodProfit===b.summary.profit))" "$BS" "$PL")"

AGE=$(api GET "/reports/receivables-ageing?to=2026-03-31")
check "receivables ageing runs"          '"title":"Receivables ageing"' "$AGE"
check "and buckets what is outstanding"  'Sunrise Garments'             "$AGE"
echo

# --- settings ----------------------------------------------------------------
# Everything a company can change about itself after onboarding. Until now a
# GSTIN could only be added while signing up, and nobody could turn on 2FA.
echo "Settings"

UPDATED=$(api PATCH "/companies/$COMPANY_ID" '{"tradeName": "Vahi Books", "industry": "Textiles"}')
check "the trade name can be changed"    '"tradeName":"Vahi Books"'  "$UPDATED"
check "and reads back on the company"    'Vahi Books'                "$(api GET "/companies/$COMPANY_ID")"
check "a blank legal name is refused"      '422'  "$(status PATCH "/companies/$COMPANY_ID" '{"legalName": ""}')"

SERIES=$(api GET "/companies/$COMPANY_ID/numbering")
check "numbering series are listed"      '"items"'        "$SERIES"
check "with a preview of the next number" '"preview"'     "$SERIES"
# Invoices have been posted above, so this series has issued something.
SERIES_ID=$(json "$SERIES" 'd.items.find(s => s.kind === "sales_invoice").id')
ISSUED=$(json "$SERIES" 'd.items.find(s => s.kind === "sales_invoice").nextNumber')
check "the sales series has issued numbers" 'true' "$(node -e "process.stdout.write(String($ISSUED > 1))")"

check "its prefix cannot change mid-year" 'cannot change'   "$(api PATCH "/companies/$COMPANY_ID/numbering/$SERIES_ID" '{"prefix": "NEW/"}')"
check "padding still can"                 '"padding":6'   "$(api PATCH "/companies/$COMPANY_ID/numbering/$SERIES_ID" '{"padding": 6}')"
# Not merely ignored — refused. A 200 that silently dropped it would tell the
# caller the counter had moved.
check "nextNumber is refused, not stripped" '422'   "$(status PATCH "/companies/$COMPANY_ID/numbering/$SERIES_ID" '{"nextNumber": 500}')"
check "and the counter did not move"        "$ISSUED"   "$(json "$(api GET "/companies/$COMPANY_ID/numbering")" 'd.items.find(s => s.kind === "sales_invoice").nextNumber')"
check "an unknown series is a 404"        '404'   "$(status PATCH "/companies/$COMPANY_ID/numbering/00000000-0000-0000-0000-000000000000" '{"padding": 4}')"
echo

# --- fixed assets ------------------------------------------------------------
# Buying, wearing out and selling, over HTTP. The arithmetic is proved in
# assets.e2e.spec.ts; this is that the routes, permissions and reports join up.
# Runs last on purpose: it moves profit, and the checks above are exact.
echo "Fixed assets"
COMPUTERS_ID=$(json "$(api GET '/accounts?kind=fixed_asset')" 'd.items.find(a => a.code === "1540").id')
CARS_ID=$(json "$(api GET '/accounts?kind=fixed_asset')" 'd.items.find(a => a.code === "1550").id')
SALES_ID=$(json "$(api GET '/accounts')" 'd.items.find(a => a.code === "4000").id')
ABILL=$(api POST /purchases "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-07-01\", \"partyId\": \"$SUPPLIER_ID\",
  \"placeOfSupply\": \"27\", \"reference\": \"NF/2025/9001\",
  \"lines\": [
    {\"lineNo\": 1, \"description\": \"Accounts laptop\", \"quantity\": \"1\", \"rate\": \"60000\", \"gstRate\": \"18\", \"ledgerAccountId\": \"$COMPUTERS_ID\"},
    {\"lineNo\": 2, \"description\": \"Office car\", \"quantity\": \"1\", \"rate\": \"500000\", \"gstRate\": \"18\", \"ledgerAccountId\": \"$CARS_ID\", \"itcEligible\": false}],
  \"post\": true}")
check "a bill can be booked to an asset"      '"status":"posted"'  "$ABILL"
check "but not straight to Sales"             'expense or a fixed asset' "$(api POST /purchases "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-07-01\", \"partyId\": \"$SUPPLIER_ID\",
  \"placeOfSupply\": \"27\", \"reference\": \"NF/2025/9002\",
  \"lines\": [{\"lineNo\": 1, \"description\": \"X\", \"quantity\": \"1\", \"rate\": \"1\", \"gstRate\": \"0\", \"ledgerAccountId\": \"$SALES_ID\"}],
  \"post\": true}")"
AOPT=$(api GET /assets/options)
check "GST you cannot claim joins the cost"   '590000.0000'  "$(json "$AOPT" 'd.billLines.find(l => l.description === "Office car").cost')"
check "GST you can claim does not"            '60000.0000'   "$(json "$AOPT" 'd.billLines.find(l => l.description === "Accounts laptop").cost')"
ALINE=$(json "$AOPT" 'd.billLines.find(l => l.description === "Accounts laptop").id')
LAPTOP=$(api POST /assets "{\"name\": \"Accounts laptop\", \"category\": \"computers\", \"acquiredOn\": \"2025-07-01\", \"putToUseOn\": \"2025-07-01\", \"cost\": \"60000\", \"source\": {\"kind\": \"bill\", \"lineId\": \"$ALINE\"}}")
check "the asset is added from the bill"      '"code":"FA-0001"'   "$LAPTOP"
LAPTOP_ID=$(json "$LAPTOP" 'd.id')
check "a missing name is refused"             '422'  "$(status POST /assets '{"name": "", "category": "computers"}')"
check "the car is still waiting to be added"  '1'    "$(json "$(api GET /assets)" 'd.waiting')"
check "its yearly figures are worked out"     '"schedule":[{'  "$(api GET "/assets/$LAPTOP_ID")"

# 57,000 over three years, for 274 of 365 days: 14,263.01.
check "depreciation can be previewed"         '14263.0100'  "$(json "$(api GET '/assets/depreciation/preview?to=2026-03-31')" 'd.total')"
DRUN=$(api POST /assets/depreciation '{"to": "2026-03-31"}')
check "and posts on its own series"           'DP/25-26/'   "$DRUN"
check "but not twice for the same period"     'already charged' "$(api POST /assets/depreciation '{"to": "2026-03-31"}')"
check "it reaches the profit and loss"        'Depreciation'  "$(api GET '/reports/profit-and-loss?from=2025-04-01&to=2026-03-31')"
check "the tax figure sits beside the books"  '24000.0000'  "$(json "$(api GET '/assets/tax?year=2025')" 'd.tax')"
check "the report says the car is missing"    '590000.00 more'  "$(api GET '/reports/fixed-assets?to=2026-03-31')"
check "the income-tax report runs"            'Plant and machinery'  "$(api GET '/reports/tax-depreciation?to=2026-03-31')"

SOLD=$(api POST "/assets/$LAPTOP_ID/dispose" "{\"on\": \"2026-03-31\", \"value\": \"50000\", \"proceeds\": {\"kind\": \"account\", \"accountId\": \"$BANK_ID\"}}")
check "selling it gives a profit"             '4263.0100'   "$(json "$SOLD" 'd.gain')"
check "a charge under a sale stays put"       'Undo the sale first'  "$(api POST "/assets/depreciation/$(json "$DRUN" 'd.id')/undo")"
check "the sale can be undone"                'JV/25-26/'   "$(api POST "/assets/$LAPTOP_ID/undo-disposal")"
check "and then the charge"                   'DP/25-26/'   "$(api POST "/assets/depreciation/$(json "$DRUN" 'd.id')/undo")"
check "the balance sheet still balances"      'true'        "$(json "$(api GET '/reports/balance-sheet?to=2026-06-30')" 'd.summary.balanced')"
echo

# --- GST returns -------------------------------------------------------------
# July 2025 already holds the asset bill: 10,800 of credit, and 90,000 the law
# blocks on the car. One sale beside it makes both forms worth reading.
echo "GST returns"
RINV=$(api POST /invoices "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-07-20\", \"partyId\": \"$PARTY_ID\", \"placeOfSupply\": \"27\",
  \"lines\": [{\"lineNo\": 1, \"description\": \"Cloth\", \"hsnCode\": \"5208\", \"uqc\": \"MTR\", \"quantity\": \"10\", \"rate\": \"1000\", \"gstRate\": \"5\"}],
  \"post\": true}")
check "a July sale posts"                     '"status":"posted"'  "$RINV"
RET=$(api GET '/returns/gst?month=2025-07')
check "the month is worked out"               'July 2025'     "$(json "$RET" 'd.period.label')"
check "the sale is in table 4"                '10000.0000'    "$(json "$RET" 'd.gstr1.find(t => t.id === "b2b").rows.at(-1).taxable')"
check "blocked credit is claimed, then reversed" '"cgst":"45000.0000"' "$(json "$RET" 'JSON.stringify(d.gstr3b.tables.find(t => t.id === "4").rows[2])')"
check "a table downloads as CSV"              'HSN or SAC'    "$(api GET '/returns/gst/gstr1/hsn-b2b.csv?month=2025-07')"
check "a month that is not one is refused"    '422'           "$(status GET '/returns/gst?month=2025-13')"
check "the period can be closed"              '"id"'          "$(api POST /returns/closed-periods '{"from": "2025-07-01", "to": "2025-07-31"}')"
check "after which nothing posts into it"     '2025-07-21 is closed'  "$(api POST /invoices "{
  \"financialYearId\": \"$FY_ID\", \"voucherDate\": \"2025-07-21\", \"partyId\": \"$PARTY_ID\", \"placeOfSupply\": \"27\",
  \"lines\": [{\"lineNo\": 1, \"description\": \"Late\", \"quantity\": \"1\", \"rate\": \"1\", \"gstRate\": \"5\"}], \"post\": true}")"
RCLOSED=$(json "$(api GET '/returns/gst?month=2025-07')" 'd.closed.id')
check "reopening needs a reason"              'Say why'       "$(api POST "/returns/closed-periods/$RCLOSED/reopen" '{"reason": ""}')"
check "and then opens it"                     '"id"'          "$(api POST "/returns/closed-periods/$RCLOSED/reopen" '{"reason": "Missed a bill"}')"
RREG=$(json "$RET" 'd.registration.id')
check "a GSTIN can file quarterly"            'qrmp'          "$(api PATCH "/companies/$COMPANY_ID/gst-registrations/$RREG" '{"filingFrequency": "qrmp"}')"
check "and the return covers the quarter"     'July to September 2025' "$(json "$(api GET '/returns/gst?month=2025-08')" 'd.period.label')"
echo

# --- session -----------------------------------------------------------------
echo "Session"
check "refresh rotates the token"    '"ok":true' "$(api POST /auth/refresh)"
check "logout clears the session"    '204'       "$(status POST /auth/logout)"
check "protected routes close again" '401'       "$(status GET /companies)"
echo

rm -f "$JAR"
echo "─────────────────────────────────────────"
printf '  %d passed, %d failed\n' "$PASS" "$FAIL"
echo
[[ "$FAIL" -eq 0 ]] || exit 1
