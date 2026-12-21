import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  onSnapshot,
  query,
  orderBy
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBRYBUiavLrRJ-XpdpiEJjKlItbVR4uq0Y",
  authDomain: "moneytrack-c8a79.firebaseapp.com",
  projectId: "moneytrack-c8a79",
  storageBucket: "moneytrack-c8a79.firebasestorage.app",
  messagingSenderId: "931291294560",
  appId: "1:931291294560:web:265bec5b28996df4ed4c05"
};

const TWELVE_DATA_API_KEY = "05340a3104a24140b1c202e5e78e7f65";

// Το Gemini API Key αποθηκεύεται ΜΟΝΟ τοπικά στη συσκευή (localStorage) και ποτέ στο GitHub
function getGeminiApiKey() {
  let key = localStorage.getItem("moneytrack_gemini_key");
  if (!key) {
    key = prompt("Επικόλλησε το Gemini API Key σου (θα αποθηκευτεί μόνο σε αυτή τη συσκευή):");
    if (key && key.trim()) {
      localStorage.setItem("moneytrack_gemini_key", key.trim());
    } else {
      return null;
    }
  }
  return key.trim();
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Λίστα νομισμάτων: EUR, GBP, USD πρώτα και μετά τα υπόλοιπα
const CURRENCY_LIST = [
  { code: "EUR", label: "EUR (€)" },
  { code: "GBP", label: "GBP (£)" },
  { code: "USD", label: "USD ($)" },
  { code: "CHF", label: "CHF (Fr)" },
  { code: "CAD", label: "CAD ($)" },
  { code: "AUD", label: "AUD ($)" },
  { code: "JPY", label: "JPY (¥)" },
  { code: "RON", label: "RON (lei)" },
  { code: "PLN", label: "PLN (zł)" },
  { code: "SEK", label: "SEK (kr)" },
  { code: "NOK", label: "NOK (kr)" },
  { code: "DKK", label: "DKK (kr)" },
  { code: "BGN", label: "BGN (лв)" },
  { code: "TRY", label: "TRY (₺)" },
  { code: "CZK", label: "CZK (Kč)" },
  { code: "HUF", label: "HUF (Ft)" }
];

function populateCurrencyDropdowns() {
  document.querySelectorAll("select.currency-select").forEach((sel) => {
    const current = sel.value;
    sel.innerHTML = CURRENCY_LIST.map(
      (c) => `<option value="${c.code}">${c.label}</option>`
    ).join("");
    if (current) {
      sel.value = current;
    } else if (sel.id === "rev-you-currency" || sel.id === "rev-kon-currency") {
      sel.value = "GBP";
    } else {
      sel.value = "EUR";
    }
  });
}

// State
let state = {
  transactions: [],
  recurring: [],
  assets: [],
  deposits: [],
  portfolioHistory: [],
  fxRates: {
    EUR: 1,
    GBP: 1.19,
    USD: 0.92,
    CHF: 1.04,
    CAD: 0.67,
    AUD: 0.60,
    JPY: 0.006,
    RON: 0.20,
    PLN: 0.23,
    SEK: 0.088,
    NOK: 0.085,
    DKK: 0.134,
    BGN: 0.511,
    TRY: 0.027,
    CZK: 0.04,
    HUF: 0.0025
  },
  settings: {
    lastRecurringMonth: "",
    goalTitle: "Αποταμίευση",
    goalTarget: 1000,
    revYouAmount: 0,
    revYouCurrency: "GBP",
    revYouApy: 0,
    revKonAmount: 0,
    revKonCurrency: "GBP",
    revKonApy: 0
  }
};

let allocationChartInstance = null;
let profitsChartInstance = null;
let currentTab = "dashboard";

// Μετάφραση παλιών εγγραφών "Εσύ" / "me" σε "Αϊσέα"
const normalizeAccount = (acc) => {
  if (!acc) return "Κοινός Κουμπαράς";
  const low = String(acc).toLowerCase().trim();
  if (low === "me" || low === "εσύ" || low === "εσυ" || low === "αϊσέα" || low === "αισεα") return "Αϊσέα";
  if (low === "konstantinos" || low === "κωνσταντίνος" || low === "κωνσταντινος") return "Κωνσταντίνος";
  if (low === "joint" || low === "κοινός κουμπαράς" || low === "κοινος κουμπαρας") return "Κοινός Κουμπαράς";
  return acc;
};

const fmtEUR = (n) =>
  new Intl.NumberFormat("el-GR", { style: "currency", currency: "EUR" }).format(Number(n || 0));

const fmtCurrency = (n, curr = "EUR") => {
  try {
    return new Intl.NumberFormat("el-GR", { style: "currency", currency: curr }).format(Number(n || 0));
  } catch {
    return `${Number(n || 0).toFixed(2)} ${curr}`;
  }
};

const toEUR = (amount, currency = "EUR") => {
  const rate = state.fxRates[currency] ?? 1;
  return Number(amount || 0) * rate;
};

const currentYearMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const todayISO = () => new Date().toISOString().split("T")[0];

// Live FX Rates (all supported currencies to EUR) via Frankfurter
async function fetchFxRates() {
  try {
    const res = await fetch("https://api.frankfurter.app/latest?from=EUR");
    const data = await res.json();
    if (data?.rates) {
      state.fxRates.EUR = 1;
      for (const [code, ratePerEur] of Object.entries(data.rates)) {
        if (ratePerEur > 0) {
          state.fxRates[code] = 1 / Number(ratePerEur);
        }
      }
    }
  } catch (e) {
    console.warn("FX rates fallback active", e);
  }
  const badge = document.getElementById("fx-rate-badge");
  if (badge) {
    badge.textContent = `1 GBP = ${state.fxRates.GBP.toFixed(2).replace(".", ",")} € • 1 USD = ${state.fxRates.USD.toFixed(2).replace(".", ",")} €`;
  }
  syncSettingsInputs();
  renderAll();
}

// Init dropdowns on load
populateCurrencyDropdowns();

// DOM Refs
const loginScreen = document.getElementById("login-screen");
const appScreen = document.getElementById("app-screen");
const fabAdd = document.getElementById("fab-add");

// Auth
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-password").value;
  try {
    await signInWithEmailAndPassword(auth, email, password);
    document.getElementById("login-error").textContent = "";
  } catch (err) {
    document.getElementById("login-error").textContent = "Λάθος email ή κωδικός.";
  }
});

document.getElementById("logout-btn").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, (user) => {
  if (user) {
    loginScreen.classList.add("hidden");
    appScreen.classList.remove("hidden");
    fetchFxRates();
    subscribeData();
  } else {
    loginScreen.classList.remove("hidden");
    appScreen.classList.add("hidden");
  }
});

// Firestore Listeners
function subscribeData() {
  onSnapshot(
    query(collection(db, "transactions"), orderBy("date", "desc")),
    (snap) => {
      state.transactions = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderAll();
    }
  );

  onSnapshot(collection(db, "recurring"), (snap) => {
    state.recurring = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderRecurring();
    renderBanner();
  });

  onSnapshot(collection(db, "assets"), (snap) => {
    state.assets = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderInvestments();
    renderDashboard();
    calculateProjection();
  });

  onSnapshot(collection(db, "deposits"), (snap) => {
    state.deposits = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderDeposits();
    renderDashboard();
    if (currentTab === "investments") renderCharts();
    calculateProjection();
  });

  onSnapshot(
    query(collection(db, "portfolioHistory"), orderBy("date", "asc")),
    (snap) => {
      state.portfolioHistory = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (currentTab === "investments") renderCharts();
    }
  );

  onSnapshot(doc(db, "settings", "app"), (snap) => {
    if (snap.exists()) {
      state.settings = { ...state.settings, ...snap.data() };
    }
    syncSettingsInputs();
    renderAll();
    calculateProjection();
  });
}

async function saveSettings(partial) {
  state.settings = { ...state.settings, ...partial };
  await setDoc(doc(db, "settings", "app"), state.settings, { merge: true });
}

function getRevolutTotalEUR() {
  const youEur = toEUR(state.settings.revYouAmount, state.settings.revYouCurrency || "GBP");
  const konEur = toEUR(state.settings.revKonAmount, state.settings.revKonCurrency || "GBP");
  return youEur + konEur;
}

function getDepositsTotalEUR() {
  return state.deposits.reduce((sum, d) => sum + toEUR(d.amount, d.currency || "EUR"), 0);
}

function getAssetsTotalEUR() {
  return state.assets.reduce((sum, i) => {
    const curr = i.currency || "EUR";
    const price = Number(i.currentPrice ?? i.avgPrice ?? 0);
    return sum + toEUR(Number(i.qty || 0) * price, curr);
  }, 0);
}

async function recordPortfolioSnapshot() {
  const today = todayISO();
  const revTotal = getRevolutTotalEUR();
  const depTotal = getDepositsTotalEUR();
  const invTotal = getAssetsTotalEUR();
  const invProfit = state.assets.reduce((sum, i) => {
    const curr = i.currency || "EUR";
    const diff = (Number(i.currentPrice ?? i.avgPrice ?? 0) - Number(i.avgPrice ?? 0)) * Number(i.qty || 0);
    return sum + toEUR(diff, curr);
  }, 0);
  await setDoc(doc(db, "portfolioHistory", today), {
    date: today,
    totalValue: Number((revTotal + depTotal + invTotal).toFixed(2)),
    invValue: Number(invTotal.toFixed(2)),
    revValue: Number(revTotal.toFixed(2)),
    depValue: Number(depTotal.toFixed(2)),
    profit: Number(invProfit.toFixed(2))
  }, { merge: true });
}

// Navigation
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentTab = btn.dataset.tab;
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".tab-section").forEach((s) => s.classList.remove("active"));
    document.getElementById(`tab-${currentTab}`).classList.add("active");

    if (currentTab === "dashboard" || currentTab === "transactions") {
      fabAdd.classList.remove("hidden");
    } else {
      fabAdd.classList.add("hidden");
    }

    if (currentTab === "investments") {
      renderCharts();
      calculateProjection();
    }
  });
});

function renderAll() {
  renderDashboard();
  renderTransactions();
  renderRecurring();
  renderDeposits();
  renderInvestments();
  renderBanner();
}

function renderBanner() {
  const banner = document.getElementById("recurring-banner");
  const appliedThisMonth = state.settings.lastRecurringMonth === currentYearMonth();
  if (state.recurring.length > 0 && !appliedThisMonth) {
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
  }
}

function renderDashboard() {
  const balances = {
    "Αϊσέα": 0,
    "Κωνσταντίνος": 0,
    "Κοινός Κουμπαράς": 0
  };

  for (const tx of state.transactions) {
    const acc = normalizeAccount(tx.account);
    const eurAmount = toEUR(tx.amount, tx.currency || "EUR");
    const val = tx.type === "income" ? eurAmount : -eurAmount;
    if (balances[acc] !== undefined) {
      balances[acc] += val;
    }
  }

  const revTotal = getRevolutTotalEUR();
  const depTotal = getDepositsTotalEUR();
  const invTotal = getAssetsTotalEUR();
  const cashTotal = balances["Αϊσέα"] + balances["Κωνσταντίνος"] + balances["Κοινός Κουμπαράς"];
  const netWorth = cashTotal + revTotal + depTotal + invTotal;

  document.getElementById("total-net-worth").textContent = fmtEUR(netWorth);
  document.getElementById("bal-you").textContent = fmtEUR(balances["Αϊσέα"]);
  document.getElementById("bal-konstantinos").textContent = fmtEUR(balances["Κωνσταντίνος"]);
  document.getElementById("bal-shared").textContent = fmtEUR(balances["Κοινός Κουμπαράς"]);

  // Goal
  const goalTarget = Math.max(1, Number(state.settings.goalTarget || 1000));
  const shared = Math.max(0, balances["Κοινός Κουμπαράς"]);
  const pct = Math.min(100, (shared / goalTarget) * 100);
  document.getElementById("goal-title-display").textContent = state.settings.goalTitle || "Αποταμίευση";
  document.getElementById("goal-amount-display").textContent = `${fmtEUR(shared)} / ${fmtEUR(goalTarget)}`;
  document.getElementById("goal-progress-fill").style.width = `${pct}%`;

  renderTxList(state.transactions.slice(0, 5), "recent-transactions-list");
}

function renderTransactions() {
  const monthFilter = document.getElementById("tx-month-filter").value;
  const filtered = monthFilter
    ? state.transactions.filter((tx) => (tx.date || "").startsWith(monthFilter))
    : state.transactions;
  renderTxList(filtered, "all-transactions-list");
}

document.getElementById("tx-month-filter").addEventListener("change", renderTransactions);
document.getElementById("tx-month-all").addEventListener("click", () => {
  document.getElementById("tx-month-filter").value = "";
  renderTransactions();
});

function renderTxList(items, containerId) {
  const el = document.getElementById(containerId);
  if (!items.length) {
    el.innerHTML = `<div class="item-sub">Δεν υπάρχουν κινήσεις.</div>`;
    return;
  }
  el.innerHTML = "";
  for (const tx of items) {
    const accLabel = normalizeAccount(tx.account);
    const curr = tx.currency || "EUR";
    const eurVal = toEUR(tx.amount, curr);
    const tag = tx.type === "income" ? (tx.incomeSource || tx.category || "Έσοδο") : (tx.category || "Άλλο");
    const row = document.createElement("div");
    row.className = "list-item";
    row.innerHTML = `
      <div class="item-main">
        <div class="item-title">${tx.desc || tag}</div>
        <div class="item-sub">${tx.date} • ${accLabel} • ${tag}</div>
      </div>
      <div class="item-right">
        <div style="text-align:right">
          <span class="${tx.type === "income" ? "amount-pos" : "amount-neg"}">
            ${tx.type === "income" ? "+" : "-"}${fmtCurrency(tx.amount, curr)}
          </span>
          ${curr !== "EUR" ? `<div class="item-sub">(${fmtEUR(eurVal)})</div>` : ""}
        </div>
        <button class="icon-btn" title="Επεξεργασία" data-edit="${tx.id}">✏️</button>
        <button class="icon-btn danger" title="Διαγραφή" data-del="${tx.id}">🗑️</button>
      </div>
    `;
    row.querySelector(`[data-edit="${tx.id}"]`).addEventListener("click", () => openTxModal(tx));
    row.querySelector(`[data-del="${tx.id}"]`).addEventListener("click", () => deleteTx(tx.id));
    el.appendChild(row);
  }
}

async function deleteTx(id) {
  await deleteDoc(doc(db, "transactions", id));
}

// Transaction Modal
const txModal = document.getElementById("tx-modal");
const txTypeEl = document.getElementById("tx-type");
const incomeSourceGroup = document.getElementById("income-source-group");
const expenseCategoryGroup = document.getElementById("expense-category-group");
const scanStatus = document.getElementById("scan-status");

txTypeEl.addEventListener("change", updateTxTypeFields);

function updateTxTypeFields() {
  if (txTypeEl.value === "income") {
    incomeSourceGroup.classList.remove("hidden");
    expenseCategoryGroup.classList.add("hidden");
  } else {
    incomeSourceGroup.classList.add("hidden");
    expenseCategoryGroup.classList.remove("hidden");
  }
}

function openTxModal(tx = null) {
  document.getElementById("tx-modal-title").textContent = tx ? "Επεξεργασία Κίνησης" : "Νέα Κίνηση";
  document.getElementById("tx-id").value = tx ? tx.id : "";
  document.getElementById("tx-type").value = tx ? tx.type : "expense";
  document.getElementById("tx-account").value = tx ? normalizeAccount(tx.account) : "Αϊσέα";
  document.getElementById("tx-income-source").value = tx?.incomeSource || "Μισθός";
  document.getElementById("tx-category").value = tx?.category || "Σούπερ Μάρκετ";
  document.getElementById("tx-desc").value = tx ? (tx.desc || "") : "";
  document.getElementById("tx-amount").value = tx ? tx.amount : "";
  document.getElementById("tx-currency").value = tx?.currency || "EUR";
  document.getElementById("tx-date").value = tx ? tx.date : todayISO();
  scanStatus.textContent = "";
  updateTxTypeFields();
  txModal.classList.remove("hidden");
}

fabAdd.addEventListener("click", () => openTxModal(null));
document.getElementById("tx-modal-close").addEventListener("click", () => txModal.classList.add("hidden"));

document.getElementById("tx-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("tx-id").value;
  const type = document.getElementById("tx-type").value;
  const data = {
    type,
    account: document.getElementById("tx-account").value,
    incomeSource: type === "income" ? document.getElementById("tx-income-source").value : "",
    category: type === "expense" ? document.getElementById("tx-category").value : "",
    desc: document.getElementById("tx-desc").value.trim(),
    amount: Number(document.getElementById("tx-amount").value),
    currency: document.getElementById("tx-currency").value,
    date: document.getElementById("tx-date").value
  };
  if (id) {
    await updateDoc(doc(db, "transactions", id), data);
  } else {
    await addDoc(collection(db, "transactions"), data);
  }
  txModal.classList.add("hidden");
});

// Receipt Scanning via Gemini API (με κλειδί από localStorage + ακριβές μήνυμα λάθους)
const receiptInput = document.getElementById("receipt-input");

document.getElementById("reset-api-key-btn")?.addEventListener("click", () => {
  localStorage.removeItem("moneytrack_gemini_key");
  const newKey = prompt("Επικόλλησε το νέο Gemini API Key σου (θα αποθηκευτεί μόνο σε αυτή τη συσκευή):");
  if (newKey && newKey.trim()) {
    localStorage.setItem("moneytrack_gemini_key", newKey.trim());
    scanStatus.textContent = "✅ Το νέο API Key αποθηκεύτηκε.";
  } else {
    scanStatus.textContent = "Δεν αποθηκεύτηκε νέο API Key.";
  }
});

document.getElementById("scan-receipt-btn").addEventListener("click", () => {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    scanStatus.textContent = "Δεν δόθηκε API Key. Η σάρωση ακυρώθηκε.";
    return;
  }
  receiptInput.value = "";
  receiptInput.click();
});

receiptInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    scanStatus.textContent = "Δεν δόθηκε API Key. Η σάρωση ακυρώθηκε.";
    return;
  }

  scanStatus.textContent = "Ανάλυση απόδειξης...";

  try {
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    const prompt = `Διάβασε αυτή την απόδειξη και επέστρεψε ΜΟΝΟ ένα έγκυρο JSON object (χωρίς markdown) με τα εξής 4 πεδία:
{
  "amount": αριθμός (συνολικό ποσό, π.χ. 24.50),
  "currency": "EUR" ή "GBP" ή "USD" κ.λπ. (κωδικός 3 γραμμάτων),
  "date": "YYYY-MM-DD",
  "category": μία από τις: "Δάνειο Σπιτιού", "Σούπερ Μάρκετ", "Λογαριασμοί", "Missu", "Μετακινήσεις", "Διασκέδαση", "Υγεία", "Αγορές", "Άλλο"
}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: file.type || "image/jpeg", data: base64 } }
              ]
            }
          ]
        })
      }
    );

    const json = await res.json();

    if (!res.ok || json.error) {
      const errMsg = json?.error?.message || `HTTP ${res.status}`;
      console.error("Gemini API error:", json);
      scanStatus.textContent = `❌ Σφάλμα Google API: ${errMsg}`;
      return;
    }

    const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    if (!rawText) {
      scanStatus.textContent = "❌ Δεν επέστρεψε κείμενο το Gemini API.";
      return;
    }

    const cleaned = rawText.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(cleaned);

    document.getElementById("tx-type").value = "expense";
    updateTxTypeFields();
    if (parsed.amount) document.getElementById("tx-amount").value = Number(parsed.amount);
    if (parsed.currency) document.getElementById("tx-currency").value = parsed.currency;
    if (parsed.date) document.getElementById("tx-date").value = parsed.date;
    if (parsed.category) document.getElementById("tx-category").value = parsed.category;
    if (!document.getElementById("tx-desc").value) {
      document.getElementById("tx-desc").value = parsed.category || "Απόδειξη";
    }
    scanStatus.textContent = "✅ Έγινε! Έλεγξε τα πεδία και πάτα Αποθήκευση.";
  } catch (err) {
    console.error("Receipt scan error:", err);
    scanStatus.textContent = `❌ Σφάλμα: ${err.message || err}`;
  }
});

// Goal Modal
const goalModal = document.getElementById("goal-modal");
document.getElementById("edit-goal-btn").addEventListener("click", () => {
  document.getElementById("goal-name-input").value = state.settings.goalTitle || "Αποταμίευση";
  document.getElementById("goal-target-input").value = state.settings.goalTarget || 1000;
  goalModal.classList.remove("hidden");
});
document.getElementById("goal-modal-close").addEventListener("click", () => goalModal.classList.add("hidden"));
document.getElementById("goal-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  await saveSettings({
    goalTitle: document.getElementById("goal-name-input").value.trim(),
    goalTarget: Number(document.getElementById("goal-target-input").value)
  });
  goalModal.classList.add("hidden");
});

// Recurring
document.getElementById("recurring-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  await addDoc(collection(db, "recurring"), {
    title: document.getElementById("rec-title").value.trim(),
    amount: Number(document.getElementById("rec-amount").value),
    currency: document.getElementById("rec-currency").value,
    type: document.getElementById("rec-type").value
  });
  e.target.reset();
  document.getElementById("rec-currency").value = "EUR";
});

function renderRecurring() {
  const el = document.getElementById("recurring-list");
  if (!state.recurring.length) {
    el.innerHTML = `<div class="item-sub">Δεν υπάρχουν πάγια.</div>`;
    return;
  }
  el.innerHTML = "";
  for (const r of state.recurring) {
    const curr = r.currency || "EUR";
    const row = document.createElement("div");
    row.className = "list-item";
    row.innerHTML = `
      <div class="item-main">
        <div class="item-title">${r.title}</div>
      </div>
      <div class="item-right">
        <span class="${r.type === "income" ? "amount-pos" : "amount-neg"}">
          ${r.type === "income" ? "+" : "-"}${fmtCurrency(r.amount, curr)}
        </span>
        <button class="icon-btn danger" data-del-rec="${r.id}">🗑️</button>
      </div>
    `;
    row.querySelector(`[data-del-rec="${r.id}"]`).addEventListener("click", async () => {
      await deleteDoc(doc(db, "recurring", r.id));
    });
    el.appendChild(row);
  }
}

async function applyRecurringForMonth() {
  if (!state.recurring.length) return;
  const date = todayISO();
  for (const r of state.recurring) {
    await addDoc(collection(db, "transactions"), {
      type: r.type,
      account: "Κοινός Κουμπαράς",
      incomeSource: r.type === "income" ? "Άλλο" : "",
      category: r.type === "expense" ? "Λογαριασμοί" : "",
      desc: r.title,
      amount: Number(r.amount),
      currency: r.currency || "EUR",
      date
    });
  }
  await saveSettings({ lastRecurringMonth: currentYearMonth() });
}

document.getElementById("apply-recurring-btn").addEventListener("click", applyRecurringForMonth);
document.getElementById("banner-apply-btn").addEventListener("click", applyRecurringForMonth);

// Revolut Savings (Multi-currency)
function syncSettingsInputs() {
  const ya = Number(state.settings.revYouAmount || 0);
  const yc = state.settings.revYouCurrency || "GBP";
  const yapy = Number(state.settings.revYouApy || 0);
  const youEur = toEUR(ya, yc);

  const ka = Number(state.settings.revKonAmount || 0);
  const kc = state.settings.revKonCurrency || "GBP";
  const kapy = Number(state.settings.revKonApy || 0);
  const konEur = toEUR(ka, kc);

  document.getElementById("rev-you-amount").value = ya;
  document.getElementById("rev-you-currency").value = yc;
  document.getElementById("rev-you-apy").value = yapy;
  document.getElementById("rev-you-eur").textContent = fmtEUR(youEur);
  document.getElementById("rev-you-daily").textContent = fmtEUR((youEur * (yapy / 100)) / 365);
  document.getElementById("rev-you-monthly").textContent = fmtEUR((youEur * (yapy / 100)) / 12);

  document.getElementById("rev-kon-amount").value = ka;
  document.getElementById("rev-kon-currency").value = kc;
  document.getElementById("rev-kon-apy").value = kapy;
  document.getElementById("rev-kon-eur").textContent = fmtEUR(konEur);
  document.getElementById("rev-kon-daily").textContent = fmtEUR((konEur * (kapy / 100)) / 365);
  document.getElementById("rev-kon-monthly").textContent = fmtEUR((konEur * (kapy / 100)) / 12);
}

document.getElementById("save-rev-you").addEventListener("click", async () => {
  await saveSettings({
    revYouAmount: Number(document.getElementById("rev-you-amount").value || 0),
    revYouCurrency: document.getElementById("rev-you-currency").value,
    revYouApy: Number(document.getElementById("rev-you-apy").value || 0)
  });
  await recordPortfolioSnapshot();
});

document.getElementById("save-rev-kon").addEventListener("click", async () => {
  await saveSettings({
    revKonAmount: Number(document.getElementById("rev-kon-amount").value || 0),
    revKonCurrency: document.getElementById("rev-kon-currency").value,
    revKonApy: Number(document.getElementById("rev-kon-apy").value || 0)
  });
  await recordPortfolioSnapshot();
});

// Term Deposits (Προθεσμιακές Καταθέσεις)
document.getElementById("deposit-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  await addDoc(collection(db, "deposits"), {
    bank: document.getElementById("dep-bank").value.trim(),
    owner: document.getElementById("dep-owner").value,
    amount: Number(document.getElementById("dep-amount").value),
    currency: document.getElementById("dep-currency").value,
    apy: Number(document.getElementById("dep-apy").value),
    maturityDate: document.getElementById("dep-maturity").value
  });
  e.target.reset();
  document.getElementById("dep-currency").value = "EUR";
  await recordPortfolioSnapshot();
});

function renderDeposits() {
  const el = document.getElementById("deposits-list");
  if (!el) return;
  if (!state.deposits.length) {
    el.innerHTML = `<div class="item-sub">Δεν υπάρχουν προθεσμιακές καταθέσεις.</div>`;
    return;
  }
  el.innerHTML = "";
  for (const d of state.deposits) {
    const curr = d.currency || "EUR";
    const eurVal = toEUR(d.amount, curr);
    const ownerLabel = normalizeAccount(d.owner);

    const row = document.createElement("div");
    row.className = "list-item";
    row.innerHTML = `
      <div class="item-main">
        <div class="item-title">${d.bank} • ${d.apy}% ετήσιο</div>
        <div class="item-sub">${ownerLabel} • Λήξη: ${d.maturityDate}</div>
      </div>
      <div class="item-right">
        <div style="text-align:right">
          <div><strong>${fmtCurrency(d.amount, curr)}</strong></div>
          ${curr !== "EUR" ? `<div class="item-sub">(${fmtEUR(eurVal)})</div>` : ""}
        </div>
        <button class="btn-small" data-int-dep="${d.id}">+ Καταχώρηση Τόκου</button>
        <button class="icon-btn danger" data-del-dep="${d.id}">🗑️</button>
      </div>
    `;
    row.querySelector(`[data-int-dep="${d.id}"]`).addEventListener("click", () => openInterestModal(d));
    row.querySelector(`[data-del-dep="${d.id}"]`).addEventListener("click", async () => {
      await deleteDoc(doc(db, "deposits", d.id));
    });
    el.appendChild(row);
  }
}

// Deposit Interest Modal
const interestModal = document.getElementById("interest-modal");
let activeDeposit = null;

function openInterestModal(dep) {
  activeDeposit = dep;
  document.getElementById("int-dep-id").value = dep.id;
  document.getElementById("int-dep-label").textContent = `${dep.bank} • ${normalizeAccount(dep.owner)}`;
  document.getElementById("int-amount").value = "";
  document.getElementById("int-currency").value = dep.currency || "EUR";
  document.getElementById("int-account").value = normalizeAccount(dep.owner);
  document.getElementById("int-date").value = todayISO();
  interestModal.classList.remove("hidden");
}

document.getElementById("interest-modal-close").addEventListener("click", () => interestModal.classList.add("hidden"));

document.getElementById("interest-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeDeposit) return;
  await addDoc(collection(db, "transactions"), {
    type: "income",
    account: document.getElementById("int-account").value,
    incomeSource: "Τόκος Προθεσμιακής",
    category: "",
    desc: `Τόκος Προθεσμιακής (${activeDeposit.bank})`,
    amount: Number(document.getElementById("int-amount").value),
    currency: document.getElementById("int-currency").value,
    date: document.getElementById("int-date").value
  });
  interestModal.classList.add("hidden");
});

// Investments
document.getElementById("investment-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const avgPrice = Number(document.getElementById("inv-buy-price").value);
  await addDoc(collection(db, "assets"), {
    ticker: document.getElementById("inv-symbol").value.trim().toUpperCase(),
    market: document.getElementById("inv-kind").value,
    owner: document.getElementById("inv-owner").value,
    qty: Number(document.getElementById("inv-qty").value),
    avgPrice,
    currentPrice: avgPrice,
    currency: document.getElementById("inv-currency").value
  });
  e.target.reset();
  document.getElementById("inv-currency").value = "EUR";
});

function renderInvestments() {
  const el = document.getElementById("investments-list");
  if (!state.assets.length) {
    el.innerHTML = `<div class="item-sub">Δεν υπάρχουν επενδύσεις.</div>`;
    if (currentTab === "investments") renderCharts();
    return;
  }
  el.innerHTML = "";
  for (const inv of state.assets) {
    const qty = Number(inv.qty || 0);
    const curr = inv.currency || "EUR";
    const cur = Number(inv.currentPrice ?? inv.avgPrice ?? 0);
    const buy = Number(inv.avgPrice ?? 0);
    const totalVal = qty * cur;
    const totalValEur = toEUR(totalVal, curr);
    const profit = (cur - buy) * qty;
    const ownerLabel = normalizeAccount(inv.owner);

    const row = document.createElement("div");
    row.className = "list-item";
    row.innerHTML = `
      <div class="item-main">
        <div class="item-title">${inv.ticker} • ${inv.market || "ETF"}</div>
        <div class="item-sub">${ownerLabel} • ${qty} τεμ. • Αγορά: ${fmtCurrency(buy, curr)} • Τώρα: ${fmtCurrency(cur, curr)}</div>
      </div>
      <div class="item-right">
        <div style="text-align:right">
          <div><strong>${fmtCurrency(totalVal, curr)}</strong>${curr !== "EUR" ? ` <span class="item-sub">(${fmtEUR(totalValEur)})</span>` : ""}</div>
          <div class="${profit >= 0 ? "amount-pos" : "amount-neg"}" style="font-size:0.8rem">
            ${profit >= 0 ? "+" : ""}${fmtCurrency(profit, curr)}
          </div>
        </div>
        <button class="btn-small" data-sell="${inv.id}">Πώληση</button>
        <button class="icon-btn danger" data-del-inv="${inv.id}">🗑️</button>
      </div>
    `;
    row.querySelector(`[data-sell="${inv.id}"]`).addEventListener("click", () => openSellModal(inv));
    row.querySelector(`[data-del-inv="${inv.id}"]`).addEventListener("click", async () => {
      await deleteDoc(doc(db, "assets", inv.id));
    });
    el.appendChild(row);
  }
  if (currentTab === "investments") renderCharts();
}

// Refresh Prices & FX Rates & Save Snapshot
document.getElementById("refresh-prices-btn").addEventListener("click", async () => {
  const btn = document.getElementById("refresh-prices-btn");
  btn.textContent = "Ενημέρωση...";
  await fetchFxRates();
  for (const inv of state.assets) {
    try {
      let price = null;
      if ((inv.market || "").toLowerCase() === "crypto") {
        const coinId = (inv.ticker || "").toLowerCase();
        const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${coinId}&vs_currencies=eur`);
        const data = await res.json();
        if (data[coinId]?.eur) price = Number(data[coinId].eur);
      } else {
        const res = await fetch(
          `https://api.twelvedata.com/price?symbol=${encodeURIComponent(inv.ticker)}&apikey=${TWELVE_DATA_API_KEY}`
        );
        const data = await res.json();
        if (data.price) price = Number(data.price);
      }
      if (price && !Number.isNaN(price)) {
        await updateDoc(doc(db, "assets", inv.id), { currentPrice: price });
      }
    } catch (err) {
      console.error("Αποτυχία ενημέρωσης τιμής για", inv.ticker, err);
    }
  }
  await recordPortfolioSnapshot();
  btn.textContent = "🔄 Ανανέωση Τιμών & Ισοτιμιών";
});

// Sell Modal
const sellModal = document.getElementById("sell-modal");
let activeSellInv = null;

function openSellModal(inv) {
  activeSellInv = inv;
  document.getElementById("sell-inv-id").value = inv.id;
  document.getElementById("sell-inv-label").textContent = `${inv.ticker} • ${inv.qty} τεμάχια`;
  document.getElementById("sell-price").value = inv.currentPrice ?? inv.avgPrice ?? "";
  sellModal.classList.remove("hidden");
}

document.getElementById("sell-modal-close").addEventListener("click", () => sellModal.classList.add("hidden"));

document.getElementById("sell-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeSellInv) return;
  const sellPrice = Number(document.getElementById("sell-price").value);
  const qty = Number(activeSellInv.qty || 0);
  const profit = (sellPrice - Number(activeSellInv.avgPrice || 0)) * qty;
  const account = document.getElementById("sell-account").value;

  await addDoc(collection(db, "transactions"), {
    type: profit >= 0 ? "income" : "expense",
    account,
    incomeSource: profit >= 0 ? "Άλλο" : "",
    category: profit < 0 ? "Άλλο" : "",
    desc: `Πώληση ${activeSellInv.ticker}`,
    amount: Math.abs(profit),
    currency: activeSellInv.currency || "EUR",
    date: todayISO()
  });

  await deleteDoc(doc(db, "assets", activeSellInv.id));
  await recordPortfolioSnapshot();
  sellModal.classList.add("hidden");
});

// Charts
function renderCharts() {
  const revTotal = getRevolutTotalEUR();
  const depTotal = getDepositsTotalEUR();
  const stocksTotal = state.assets
    .filter((i) => (i.market || "").toLowerCase() !== "crypto")
    .reduce((s, i) => s + toEUR(Number(i.qty || 0) * Number(i.currentPrice ?? i.avgPrice ?? 0), i.currency || "EUR"), 0);
  const cryptoTotal = state.assets
    .filter((i) => (i.market || "").toLowerCase() === "crypto")
    .reduce((s, i) => s + toEUR(Number(i.qty || 0) * Number(i.currentPrice ?? i.avgPrice ?? 0), i.currency || "EUR"), 0);

  const allocCtx = document.getElementById("allocationChart").getContext("2d");
  if (allocationChartInstance) allocationChartInstance.destroy();
  allocationChartInstance = new Chart(allocCtx, {
    type: "doughnut",
    data: {
      labels: ["Revolut", "Προθεσμιακές", "Μετοχές/ETF", "Κρυπτονομίσματα"],
      datasets: [
        {
          data: [revTotal, depTotal, stocksTotal, cryptoTotal],
          backgroundColor: ["#38bdf8", "#a855f7", "#22c55e", "#f59e0b"],
          borderWidth: 0
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: "#f8fafc" } } }
    }
  });

  const history = state.portfolioHistory || [];
  let labels = history.map((h) => h.date);
  let totalVals = history.map((h) => Number(h.totalValue || 0));
  let profitVals = history.map((h) => Number(h.profit || 0));

  if (!labels.length) {
    labels = [todayISO()];
    totalVals = [Number((revTotal + depTotal + stocksTotal + cryptoTotal).toFixed(2))];
    const curProfit = state.assets.reduce(
      (sum, i) => sum + toEUR((Number(i.currentPrice ?? i.avgPrice ?? 0) - Number(i.avgPrice ?? 0)) * Number(i.qty || 0), i.currency || "EUR"),
      0
    );
    profitVals = [Number(curProfit.toFixed(2))];
  }

  const profCtx = document.getElementById("profitsChart").getContext("2d");
  if (profitsChartInstance) profitsChartInstance.destroy();
  profitsChartInstance = new Chart(profCtx, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "Συνολική Αξία (€)",
          data: totalVals,
          borderColor: "#38bdf8",
          backgroundColor: "rgba(56, 189, 248, 0.15)",
          tension: 0.3,
          fill: true
        },
        {
          label: "Κέρδος/Ζημιά Επενδύσεων (€)",
          data: profitVals,
          borderColor: "#22c55e",
          backgroundColor: "rgba(34, 197, 94, 0.15)",
          tension: 0.3,
          fill: false
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { ticks: { color: "#94a3b8" } },
        y: { ticks: { color: "#94a3b8" } }
      },
      plugins: { legend: { labels: { color: "#f8fafc" } } }
    }
  });
}

// Υπολογιστής Πρόβλεψης Κέρδους (1, 2, 3, 5, 10, 15, 20 έτη)
function calculateProjection() {
  const revTotal = getRevolutTotalEUR();
  const depTotal = getDepositsTotalEUR();
  const invTotal = getAssetsTotalEUR();
  const currentTotal = revTotal + depTotal + invTotal;
  const monthlyAdd = Number(document.getElementById("proj-monthly")?.value || 0);
  const annualRate = Number(document.getElementById("proj-rate")?.value || 7) / 100;
  const r = annualRate / 12;

  const fv = (years) => {
    const n = years * 12;
    if (r === 0) return currentTotal + monthlyAdd * n;
    return currentTotal * Math.pow(1 + r, n) + monthlyAdd * ((Math.pow(1 + r, n) - 1) / r);
  };

  for (const y of [1, 2, 3, 5, 10, 15, 20]) {
    const el = document.getElementById(`proj-${y}y`);
    if (el) el.textContent = fmtEUR(fv(y));
  }
}

document.getElementById("calc-proj-btn").addEventListener("click", calculateProjection);
