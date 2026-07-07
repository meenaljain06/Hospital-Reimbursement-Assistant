// ============================================================
// Hospital Reimbursement Assistant — application logic
// ============================================================

// ---------- Reimbursement rules ----------
// Each category: what % is covered, and an optional maximum cap in rupees.
// These are defaults; staff can edit them and the changes are remembered.
const DEFAULT_RULES = {
  "Consultation": { pct: 100, cap: null },
  "Medicines":    { pct: 80,  cap: null },
  "Lab Tests":    { pct: 90,  cap: null },
  "Room Charges": { pct: 100, cap: 5000 },
  "Procedure":    { pct: 100, cap: null },
  "Other":        { pct: 50,  cap: null },
};

let rules = loadRules();
let documents = []; // { name, type, dataUrl, docType }

// ---------- Policy settings ----------
// The written policy, expressed as checkable rules. Editable in the UI and remembered.
const DOC_TYPES = ["Bill", "Prescription", "Discharge Summary", "ID Proof", "Other"];

const DEFAULT_POLICY = {
  maxDays: 30,        // claim must be filed within N days of discharge (null = no check)
  maxTotal: null,     // maximum payable total (null = no limit)
  requireBill: true,  // a document tagged "Bill" must be attached
  requireRx: true,    // a "Prescription" doc needed when medicines are claimed
};

let policy = loadPolicy();

function loadPolicy() {
  try {
    const saved = JSON.parse(localStorage.getItem("reimb_policy"));
    if (saved) return saved;
  } catch (e) { /* fall through to defaults */ }
  return structuredClone(DEFAULT_POLICY);
}

function savePolicy() {
  localStorage.setItem("reimb_policy", JSON.stringify(policy));
}

// Shorthand for document.getElementById
const $ = (id) => document.getElementById(id);

// Format a number as rupees, e.g. 1234.5 -> "₹1,234.50"
function rupees(n) {
  return "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ---------- Rules table ----------
function loadRules() {
  try {
    const saved = JSON.parse(localStorage.getItem("reimb_rules"));
    if (saved) return saved;
  } catch (e) { /* fall through to defaults */ }
  return structuredClone(DEFAULT_RULES);
}

function saveRules() {
  localStorage.setItem("reimb_rules", JSON.stringify(rules));
}

function renderRulesTable() {
  const tbody = $("rulesTable").querySelector("tbody");
  tbody.innerHTML = "";
  for (const category of Object.keys(rules)) {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${category}</td>
      <td><input type="number" min="0" max="100" value="${rules[category].pct}" data-cat="${category}" data-field="pct" /></td>
      <td><input type="number" min="0" value="${rules[category].cap ?? ""}" placeholder="No cap" data-cat="${category}" data-field="cap" /></td>
    `;
    tbody.appendChild(row);
  }
  // When a rule changes: update it, save it, and recalculate everything.
  tbody.querySelectorAll("input").forEach((input) => {
    input.addEventListener("input", () => {
      const { cat, field } = input.dataset;
      const value = input.value === "" ? null : Number(input.value);
      rules[cat][field] = field === "pct" ? (value ?? 0) : value;
      saveRules();
      recalculate();
    });
  });
}

// ---------- Bill items ----------
function addItemRow(item = { category: "Consultation", description: "", amount: "" }) {
  const tbody = $("itemsTable").querySelector("tbody");
  const row = document.createElement("tr");

  const options = Object.keys(rules)
    .map((c) => `<option ${c === item.category ? "selected" : ""}>${c}</option>`)
    .join("");

  row.innerHTML = `
    <td><select class="item-cat">${options}</select></td>
    <td><input type="text" class="item-desc" value="${item.description}" placeholder="e.g. Blood test" /></td>
    <td><input type="number" class="item-amt" min="0" value="${item.amount}" placeholder="0" /></td>
    <td class="eligible-cell">₹0.00</td>
    <td><button class="danger-link" title="Remove item">✖</button></td>
  `;

  row.querySelector(".item-cat").addEventListener("change", recalculate);
  row.querySelector(".item-amt").addEventListener("input", recalculate);
  row.querySelector("button").addEventListener("click", () => {
    row.remove();
    recalculate();
  });

  tbody.appendChild(row);
  recalculate();
}

// Read the current items straight from the table rows.
function getItems() {
  return [...$("itemsTable").querySelectorAll("tbody tr")].map((row) => ({
    category: row.querySelector(".item-cat").value,
    description: row.querySelector(".item-desc").value,
    amount: Number(row.querySelector(".item-amt").value) || 0,
  }));
}

// The core calculation:
//   capped  = the billed amount, limited to the category's cap (if any)
//   eligible = capped × (% covered / 100)
function eligibleFor(item) {
  const rule = rules[item.category] || { pct: 0, cap: null };
  const capped = rule.cap != null ? Math.min(item.amount, rule.cap) : item.amount;
  return capped * (rule.pct / 100);
}

function recalculate() {
  const rows = [...$("itemsTable").querySelectorAll("tbody tr")];
  let totalBilled = 0;
  let totalPayable = 0;

  rows.forEach((row) => {
    const item = {
      category: row.querySelector(".item-cat").value,
      amount: Number(row.querySelector(".item-amt").value) || 0,
    };
    const eligible = eligibleFor(item);
    row.querySelector(".eligible-cell").textContent = rupees(eligible);
    totalBilled += item.amount;
    totalPayable += eligible;
  });

  $("totalBilled").textContent = rupees(totalBilled);
  $("totalPayable").textContent = rupees(totalPayable);
}

// ---------- Documents ----------
function renderDocs() {
  const box = $("docPreviews");
  box.innerHTML = "";
  documents.forEach((doc, i) => {
    const thumb = document.createElement("div");
    thumb.className = "doc-thumb";
    const preview = doc.type.startsWith("image/")
      ? `<img src="${doc.dataUrl}" alt="${doc.name}" />`
      : `<div class="pdf-icon">📄</div>`;
    const tagOptions = DOC_TYPES
      .map((t) => `<option ${t === doc.docType ? "selected" : ""}>${t}</option>`)
      .join("");
    thumb.innerHTML = `${preview}<div>${doc.name}</div>
      <select class="doc-tag" title="What is this document?">${tagOptions}</select>
      <button title="Remove">✖</button>`;
    thumb.querySelector(".doc-tag").addEventListener("change", (e) => {
      documents[i].docType = e.target.value;
    });
    thumb.querySelector("button").addEventListener("click", () => {
      documents.splice(i, 1);
      renderDocs();
    });
    box.appendChild(thumb);
  });
}

$("docInput").addEventListener("change", (event) => {
  for (const file of event.target.files) {
    const reader = new FileReader();
    reader.onload = () => {
      documents.push({ name: file.name, type: file.type, dataUrl: reader.result, docType: "Other" });
      renderDocs();
    };
    reader.readAsDataURL(file); // turns the file into text the browser can store
  }
  event.target.value = ""; // allow re-selecting the same file later
});

// ---------- Policy check ----------
// Runs every policy rule against the current claim.
// Each check: { label, pass, severity, note }
//   severity "reject" → a failure means the claim is REJECTED
//   severity "review" → a failure means a human should look (NEEDS REVIEW)
function evaluatePolicy() {
  const checks = [];
  const items = getItems().filter((it) => it.amount > 0);

  // 1. Filing window: days between discharge and claim date
  if (policy.maxDays != null) {
    const discharge = $("dischargeDate").value;
    const claim = $("claimDate").value;
    if (discharge && claim) {
      const days = Math.round((new Date(claim) - new Date(discharge)) / 86400000);
      checks.push({
        label: `Filed within ${policy.maxDays} days of discharge`,
        pass: days >= 0 && days <= policy.maxDays,
        severity: "reject",
        note: days < 0 ? "Claim date is before discharge date" : `${days} day(s) between discharge and claim`,
      });
    } else {
      checks.push({
        label: "Filing window",
        pass: false,
        severity: "review",
        note: "Enter both the discharge date and the claim date",
      });
    }
  }

  // 2. Required bill document
  if (policy.requireBill) {
    const hasBill = documents.some((d) => d.docType === "Bill");
    checks.push({
      label: "Hospital bill attached",
      pass: hasBill,
      severity: "reject",
      note: hasBill ? `${documents.length} document(s) attached` : "No document is tagged as 'Bill'",
    });
  }

  // 3. Prescription needed when medicines are claimed
  if (policy.requireRx && items.some((it) => it.category === "Medicines")) {
    const hasRx = documents.some((d) => d.docType === "Prescription");
    checks.push({
      label: "Prescription attached for medicine claim",
      pass: hasRx,
      severity: "reject",
      note: hasRx ? "" : "Medicines are claimed but no document is tagged 'Prescription'",
    });
  }

  // 4. Total within the claim limit
  const payable = items.reduce((sum, it) => sum + eligibleFor(it), 0);
  if (policy.maxTotal != null) {
    checks.push({
      label: `Total within claim limit of ${rupees(policy.maxTotal)}`,
      pass: payable <= policy.maxTotal,
      severity: "review",
      note: `Payable amount is ${rupees(payable)}`,
    });
  }

  // 5. Items exceeding their category cap (informational — amount is already capped)
  const overCap = items.filter((it) => {
    const rule = rules[it.category];
    return rule && rule.cap != null && it.amount > rule.cap;
  });
  if (items.length > 0) {
    checks.push({
      label: "Bill items within category caps",
      pass: overCap.length === 0,
      severity: "review",
      note: overCap.length ? overCap.map((it) => `${it.category} ${rupees(it.amount)} exceeds cap`).join("; ") : "",
    });
  }

  // 6. Patient details complete
  const complete = $("patientName").value.trim() !== "" && $("patientId").value.trim() !== "";
  checks.push({
    label: "Patient name and ID entered",
    pass: complete,
    severity: "review",
    note: complete ? "" : "Fill in the patient details in section 1",
  });

  // 7. At least one bill item
  checks.push({
    label: "At least one bill item entered",
    pass: items.length > 0,
    severity: "reject",
    note: items.length ? `${items.length} item(s), payable ${rupees(payable)}` : "Add bill items in section 4",
  });

  // Verdict: any rejected rule → REJECTED; any review rule → NEEDS REVIEW; else APPROVED
  let verdict = "APPROVED";
  if (checks.some((c) => !c.pass && c.severity === "review")) verdict = "NEEDS REVIEW";
  if (checks.some((c) => !c.pass && c.severity === "reject")) verdict = "REJECTED";

  return { checks, verdict, payable };
}

function renderPolicyResults(result) {
  const cls = { APPROVED: "verdict-approved", "NEEDS REVIEW": "verdict-review", REJECTED: "verdict-rejected" }[result.verdict];
  const icon = { APPROVED: "✅", "NEEDS REVIEW": "⚠️", REJECTED: "❌" }[result.verdict];
  const list = result.checks.map((c) => `
    <li class="${c.pass ? "check-pass" : "check-fail"}">
      ${c.pass ? "✔" : "✘"} ${c.label}
      ${c.note ? `<span class="check-note">— ${c.note}</span>` : ""}
      ${!c.pass ? `<span class="check-sev">${c.severity === "reject" ? "blocks approval" : "needs review"}</span>` : ""}
    </li>`).join("");

  $("checkResults").innerHTML = `
    <div class="verdict ${cls}">${icon} ${result.verdict}</div>
    <ul class="check-list">${list}</ul>
  `;
}

$("checkBtn").addEventListener("click", () => renderPolicyResults(evaluatePolicy()));

// Wire the policy inputs: show saved values, save on change.
function initPolicyInputs() {
  $("polMaxDays").value = policy.maxDays ?? "";
  $("polMaxTotal").value = policy.maxTotal ?? "";
  $("polRequireBill").checked = policy.requireBill;
  $("polRequireRx").checked = policy.requireRx;

  $("polMaxDays").addEventListener("input", (e) => {
    policy.maxDays = e.target.value === "" ? null : Number(e.target.value);
    savePolicy();
  });
  $("polMaxTotal").addEventListener("input", (e) => {
    policy.maxTotal = e.target.value === "" ? null : Number(e.target.value);
    savePolicy();
  });
  $("polRequireBill").addEventListener("change", (e) => {
    policy.requireBill = e.target.checked;
    savePolicy();
  });
  $("polRequireRx").addEventListener("change", (e) => {
    policy.requireRx = e.target.checked;
    savePolicy();
  });
}

// ---------- Saving & loading claims ----------
function getClaims() {
  try {
    return JSON.parse(localStorage.getItem("reimb_claims")) || [];
  } catch (e) {
    return [];
  }
}

function currentClaim() {
  return {
    id: Date.now(), // simple unique ID based on the current time
    patientName: $("patientName").value,
    patientId: $("patientId").value,
    scheme: $("scheme").value,
    claimDate: $("claimDate").value,
    dischargeDate: $("dischargeDate").value,
    items: getItems(),
    documents,
    verdict: evaluatePolicy().verdict, // re-checked at the moment of saving
    savedAt: new Date().toLocaleString(),
  };
}

$("saveBtn").addEventListener("click", () => {
  const claim = currentClaim();
  if (!claim.patientName) {
    alert("Please enter the patient's name before saving.");
    return;
  }
  const claims = getClaims();
  claims.unshift(claim); // newest first
  try {
    localStorage.setItem("reimb_claims", JSON.stringify(claims));
    renderClaimsList();
    alert("Claim saved ✔");
  } catch (e) {
    // Browser storage is limited (~5 MB). Large scans can exceed it.
    alert("Could not save — attached documents may be too large for browser storage. " +
          "Try removing some attachments and saving again.");
  }
});

function loadClaim(claim) {
  $("patientName").value = claim.patientName;
  $("patientId").value = claim.patientId;
  $("scheme").value = claim.scheme;
  $("claimDate").value = claim.claimDate;
  $("dischargeDate").value = claim.dischargeDate || "";
  $("checkResults").innerHTML = ""; // clear old verdict; re-run the check after loading
  documents = claim.documents || [];
  renderDocs();
  $("itemsTable").querySelector("tbody").innerHTML = "";
  (claim.items.length ? claim.items : [undefined]).forEach((it) => addItemRow(it));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderClaimsList() {
  const claims = getClaims();
  const box = $("claimsList");
  if (claims.length === 0) {
    box.innerHTML = `<p class="hint">No saved claims yet.</p>`;
    return;
  }
  box.innerHTML = "";
  claims.forEach((claim) => {
    const total = claim.items.reduce((sum, it) => sum + eligibleFor(it), 0);
    const row = document.createElement("div");
    row.className = "claim-row";
    const badge = { APPROVED: "badge-approved", "NEEDS REVIEW": "badge-review", REJECTED: "badge-rejected" }[claim.verdict] || "";
    row.innerHTML = `
      <span><strong>${claim.patientName}</strong> (${claim.patientId || "no ID"}) — ${rupees(total)}
        ${claim.verdict ? `<span class="badge ${badge}">${claim.verdict}</span>` : ""} · saved ${claim.savedAt}</span>
      <span class="claim-actions">
        <button class="load-btn secondary">Open</button>
        <button class="del-btn danger-link" title="Delete">✖</button>
      </span>
    `;
    row.querySelector(".load-btn").addEventListener("click", () => loadClaim(claim));
    row.querySelector(".del-btn").addEventListener("click", () => {
      if (!confirm(`Delete the claim for ${claim.patientName}?`)) return;
      localStorage.setItem("reimb_claims", JSON.stringify(getClaims().filter((c) => c.id !== claim.id)));
      renderClaimsList();
    });
    box.appendChild(row);
  });
}

// ---------- New claim ----------
$("newBtn").addEventListener("click", () => {
  $("patientName").value = "";
  $("patientId").value = "";
  $("scheme").value = "";
  $("claimDate").value = new Date().toISOString().slice(0, 10);
  $("dischargeDate").value = "";
  $("checkResults").innerHTML = "";
  documents = [];
  renderDocs();
  $("itemsTable").querySelector("tbody").innerHTML = "";
  addItemRow();
});

// ---------- Print summary ----------
$("printBtn").addEventListener("click", () => {
  const items = getItems().filter((it) => it.amount > 0);
  const rows = items.map((it) => {
    const rule = rules[it.category];
    return `<tr>
      <td>${it.category}</td>
      <td>${it.description || "—"}</td>
      <td>${rupees(it.amount)}</td>
      <td>${rule.pct}%${rule.cap != null ? ` (cap ${rupees(rule.cap)})` : ""}</td>
      <td>${rupees(eligibleFor(it))}</td>
    </tr>`;
  }).join("");

  const totalBilled = items.reduce((s, it) => s + it.amount, 0);
  const totalPayable = items.reduce((s, it) => s + eligibleFor(it), 0);

  const result = evaluatePolicy();
  const failedChecks = result.checks.filter((c) => !c.pass);
  const verdictHtml = `
    <p class="print-verdict"><strong>Policy check verdict: ${result.verdict}</strong></p>
    ${failedChecks.length ? `<ul>${failedChecks.map((c) => `<li>${c.label}${c.note ? ` — ${c.note}` : ""}</li>`).join("")}</ul>` : ""}
  `;

  $("printArea").innerHTML = `
    <h1>Reimbursement Claim Summary</h1>
    <p class="print-sub">Generated ${new Date().toLocaleString()}</p>
    <table>
      <tr><th>Patient Name</th><td>${$("patientName").value || "—"}</td>
          <th>Patient ID</th><td>${$("patientId").value || "—"}</td></tr>
      <tr><th>Scheme</th><td>${$("scheme").value || "—"}</td>
          <th>Claim Date</th><td>${$("claimDate").value || "—"}</td></tr>
    </table>
    <table>
      <tr><th>Category</th><th>Description</th><th>Billed</th><th>Rule Applied</th><th>Eligible</th></tr>
      ${rows || `<tr><td colspan="5">No bill items entered.</td></tr>`}
    </table>
    <p class="print-total">Total Billed: <strong>${rupees(totalBilled)}</strong><br/>
       Amount Payable: <strong>${rupees(totalPayable)}</strong></p>
    ${verdictHtml}
    <p>Documents attached: ${documents.length}${documents.length ? ` (${documents.map((d) => d.docType).join(", ")})` : ""}</p>
    <div class="sign-row">
      <div class="sign-box">Claimant Signature</div>
      <div class="sign-box">Approved By</div>
    </div>
  `;
  window.print(); // opens the browser's print dialog (can also "Save as PDF")
});

// ---------- Start the app ----------
$("addItemBtn").addEventListener("click", () => addItemRow());
$("claimDate").value = new Date().toISOString().slice(0, 10); // today's date
renderRulesTable();
initPolicyInputs();
renderClaimsList();
addItemRow(); // start with one empty bill row
