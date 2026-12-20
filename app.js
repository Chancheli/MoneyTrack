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

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// State
let state = {
  transactions: [],
  recurring: [],
  assets: [],
  portfolioHistory: [],
  settings: {
    lastRecurringMonth: "",
    goalTitle: "Αποταμίευση",
    goalTarget: 1000,
    revYouAmount: 0,
    revYouApy: 0,
    revKonAmount: 0,
    revKonApy: 0
  }
};

let allocationChartInstance = null;
let profitsChartInstance = null;
let currentTab = "dashboard";

// Μετατροπή παλιών αγγλικών ονομάτων σε ελληνικά
const normalizeAccount = (acc) => {
  if (!acc) return "Κοινός Κουμπαράς";
  const low = String(acc).toLowerCase().trim();
  if (low === "me" || low === "εσύ" || low === "εσυ") return "Εσύ";
  if (low === "konstantinos" || low === "κωνσταντίνος" || low === "κωνσταντινος") return "Κωνσταντίνος";
  if (low === "joint" || low === "κοινός κουμπαράς" || low === "κοινος κουμπαρας") return "Κοινός Κουμπαράς";
  return acc;
};

const fmtEUR = (n) =>
  new Intl.NumberFormat("el-GR", { style: "currency", currency: "EUR" }).format(Number(n || 0));

const currentYearMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const todayISO = () => new Date().toISOString().split("T")[0];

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

async function recordPortfolioSnapshot() {
  const today = todayISO();
  const revTotal = Number(state.settings.revYouAmount || 0) + Number(state.settings.revKonAmount || 0);
  const invTotal = state.assets.reduce(
    (sum, i) => sum + Number(i.qty || 0) * Number(i.currentPrice ?? i.avgPrice ?? 0),
    0
  );
  const invProfit = state.assets.reduce(
    (sum, i) => sum + (Number(i.currentPrice ?? i.avgPrice ?? 0) - Number(i.avgPrice ?? 0)) * Number(i.qty || 0),
    0
  );
  await setDoc(doc(db, "portfolioHistory", today), {
    date: today,
    totalValue: Number((revTotal + invTotal).toFixed(2)),
    invValue: Number(invTotal.toFixed(2)),
    revValue: Number(revTotal.toFixed(2)),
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
    "Εσύ": 0,
    "Κωνσταντίνος": 0,
    "Κοινός Κουμπαράς": 0
  };

  for (const tx of state.transactions) {
    const acc = normalizeAccount(tx.account);
    const val = tx.type === "income" ? Number(tx.amount) : -Number(tx.amount);
    if (balances[acc] !== undefined) {
      balances[acc] += val;
    }
  }

  const revTotal = Number(state.settings.revYouAmount || 0) + Number(state.settings.revKonAmount || 0);
  const invTotal = state.assets.reduce(
    (sum, i) => sum + Number(i.qty || 0) * Number(i.currentPrice ?? i.avgPrice ?? 0),
    0
  );
  const cashTotal = balances["Εσύ"] + balances["Κωνσταντίνος"] + balances["Κοινός Κουμπαράς"];
  const netWorth = cashTotal + revTotal + invTotal;

  document.getElementById("total-net-worth").textContent = fmtEUR(netWorth);
  document.getElementById("bal-you").textContent = fmtEUR(balances["Εσύ"]);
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
    const tag = tx.type === "income" ? (tx.incomeSource || tx.category || "Έσοδο") : (tx.category || "Άλλο");
    const row = document.createElement("div");
    row.className = "list-item";
    row.innerHTML = `
      <div class="item-main">
        <div class="item-title">${tx.desc || tag}</div>
        <div class="item-sub">${tx.date} • ${accLabel} • ${tag}</div>
      </div>
      <div class="item-right">
        <span class="${tx.type === "income" ? "amount-pos" : "amount-neg"}">
          ${tx.type === "income" ? "+" : "-"}${fmtEUR(tx.amount)}
        </span>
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
  document.getElementById("tx-account").value = tx ? normalizeAccount(tx.account) : "Εσύ";
  document.getElementById("tx-income-source").value = tx?.incomeSource || "Μισθός";
  document.getElementById("tx-category").value = tx?.category || "Σούπερ Μάρκετ";
  document.getElementById("tx-desc").value = tx ? (tx.desc || "") : "";
  document.getElementById("tx-amount").value = tx ? tx.amount : "";
  document.getElementById("tx-date").value = tx ? tx.date : todayISO();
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
    date: document.getElementById("tx-date").value
  };
  if (id) {
    await updateDoc(doc(db, "transactions", id), data);
  } else {
    await addDoc(collection(db, "transactions"), data);
  }
  txModal.classList.add("hidden");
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
    type: document.getElementById("rec-type").value
  });
  e.target.reset();
});

function renderRecurring() {
  const el = document.getElementById("recurring-list");
  if (!state.recurring.length) {
    el.innerHTML = `<div class="item-sub">Δεν υπάρχουν πάγια.</div>`;
    return;
  }
  el.innerHTML = "";
  for (const r of state.recurring) {
    const row = document.createElement("div");
    row.className = "list-item";
    row.innerHTML = `
      <div class="item-main">
        <div class="item-title">${r.title}</div>
      </div>
      <div class="item-right">
        <span class="${r.type === "income" ? "amount-pos" : "amount-neg"}">
          ${r.type === "income" ? "+" : "-"}${fmtEUR(r.amount)}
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
      date
    });
  }
  await saveSettings({ lastRecurringMonth: currentYearMonth() });
}

document.getElementById("apply-recurring-btn").addEventListener("click", applyRecurringForMonth);
document.getElementById("banner-apply-btn").addEventListener("click", applyRecurringForMonth);

// Revolut Savings
function syncSettingsInputs() {
  const ya = Number(state.settings.revYouAmount || 0);
  const yapy = Number(state.settings.revYouApy || 0);
  const ka = Number(state.settings.revKonAmount || 0);
  const kapy = Number(state.settings.revKonApy || 0);

  document.getElementById("rev-you-amount").value = ya;
  document.getElementById("rev-you-apy").value = yapy;
  document.getElementById("rev-you-daily").textContent = fmtEUR((ya * (yapy / 100)) / 365);
  document.getElementById("rev-you-monthly").textContent = fmtEUR((ya * (yapy / 100)) / 12);

  document.getElementById("rev-kon-amount").value = ka;
  document.getElementById("rev-kon-apy").value = kapy;
  document.getElementById("rev-kon-daily").textContent = fmtEUR((ka * (kapy / 100)) / 365);
  document.getElementById("rev-kon-monthly").textContent = fmtEUR((ka * (kapy / 100)) / 12);
}

document.getElementById("save-rev-you").addEventListener("click", async () => {
  await saveSettings({
    revYouAmount: Number(document.getElementById("rev-you-amount").value || 0),
    revYouApy: Number(document.getElementById("rev-you-apy").value || 0)
  });
  await recordPortfolioSnapshot();
});

document.getElementById("save-rev-kon").addEventListener("click", async () => {
  await saveSettings({
    revKonAmount: Number(document.getElementById("rev-kon-amount").value || 0),
    revKonApy: Number(document.getElementById("rev-kon-apy").value || 0)
  });
  await recordPortfolioSnapshot();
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
    currentPrice: avgPrice
  });
  e.target.reset();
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
    const cur = Number(inv.currentPrice ?? inv.avgPrice ?? 0);
    const buy = Number(inv.avgPrice ?? 0);
    const totalVal = qty * cur;
    const profit = (cur - buy) * qty;
    const ownerLabel = normalizeAccount(inv.owner);

    const row = document.createElement("div");
    row.className = "list-item";
    row.innerHTML = `
      <div class="item-main">
        <div class="item-title">${inv.ticker} • ${inv.market || "ETF"}</div>
        <div class="item-sub">${ownerLabel} • ${qty} τεμ. • Αγορά: ${fmtEUR(buy)} • Τώρα: ${fmtEUR(cur)}</div>
      </div>
      <div class="item-right">
        <div style="text-align:right">
          <div><strong>${fmtEUR(totalVal)}</strong></div>
          <div class="${profit >= 0 ? "amount-pos" : "amount-neg"}" style="font-size:0.8rem">
            ${profit >= 0 ? "+" : ""}${fmtEUR(profit)}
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

// Refresh Prices & Save Snapshot
document.getElementById("refresh-prices-btn").addEventListener("click", async () => {
  const btn = document.getElementById("refresh-prices-btn");
  btn.textContent = "Ενημέρωση...";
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
  btn.textContent = "🔄 Ανανέωση Τιμών";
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
    date: todayISO()
  });

  await deleteDoc(doc(db, "assets", activeSellInv.id));
  await recordPortfolioSnapshot();
  sellModal.classList.add("hidden");
});

// Charts (Allocation + Line Chart for Portfolio History)
function renderCharts() {
  const revTotal = Number(state.settings.revYouAmount || 0) + Number(state.settings.revKonAmount || 0);
  const stocksTotal = state.assets
    .filter((i) => (i.market || "").toLowerCase() !== "crypto")
    .reduce((s, i) => s + Number(i.qty || 0) * Number(i.currentPrice ?? i.avgPrice ?? 0), 0);
  const cryptoTotal = state.assets
    .filter((i) => (i.market || "").toLowerCase() === "crypto")
    .reduce((s, i) => s + Number(i.qty || 0) * Number(i.currentPrice ?? i.avgPrice ?? 0), 0);

  const allocCtx = document.getElementById("allocationChart").getContext("2d");
  if (allocationChartInstance) allocationChartInstance.destroy();
  allocationChartInstance = new Chart(allocCtx, {
    type: "doughnut",
    data: {
      labels: ["Revolut", "Μετοχές/ETF", "Κρυπτονομίσματα"],
      datasets: [
        {
          data: [revTotal, stocksTotal, cryptoTotal],
          backgroundColor: ["#38bdf8", "#22c55e", "#f59e0b"],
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

  // Γραμμικό γράφημα εξέλιξης χαρτοφυλακίου στον χρόνο
  const history = state.portfolioHistory || [];
  let labels = history.map((h) => h.date);
  let totalVals = history.map((h) => Number(h.totalValue || 0));
  let profitVals = history.map((h) => Number(h.profit || 0));

  if (!labels.length) {
    labels = [todayISO()];
    totalVals = [Number((revTotal + stocksTotal + cryptoTotal).toFixed(2))];
    const curProfit = state.assets.reduce(
      (sum, i) => sum + (Number(i.currentPrice ?? i.avgPrice ?? 0) - Number(i.avgPrice ?? 0)) * Number(i.qty || 0),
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

// Υπολογιστής Πρόβλεψης Κέρδους (1, 3, 5 έτη)
function calculateProjection() {
  const revTotal = Number(state.settings.revYouAmount || 0) + Number(state.settings.revKonAmount || 0);
  const invTotal = state.assets.reduce(
    (s, i) => s + Number(i.qty || 0) * Number(i.currentPrice ?? i.avgPrice ?? 0),
    0
  );
  const currentTotal = revTotal + invTotal;
  const monthlyAdd = Number(document.getElementById("proj-monthly")?.value || 0);
  const annualRate = Number(document.getElementById("proj-rate")?.value || 7) / 100;
  const r = annualRate / 12;

  const fv = (years) => {
    const n = years * 12;
    if (r === 0) return currentTotal + monthlyAdd * n;
    return currentTotal * Math.pow(1 + r, n) + monthlyAdd * ((Math.pow(1 + r, n) - 1) / r);
  };

  const el1 = document.getElementById("proj-1y");
  const el3 = document.getElementById("proj-3y");
  const el5 = document.getElementById("proj-5y");
  if (el1) el1.textContent = fmtEUR(fv(1));
  if (el3) el3.textContent = fmtEUR(fv(3));
  if (el5) el5.textContent = fmtEUR(fv(5));
}

document.getElementById("calc-proj-btn").addEventListener("click", calculateProjection);
