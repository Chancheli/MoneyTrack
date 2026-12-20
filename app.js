import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, addDoc, deleteDoc, updateDoc, doc, onSnapshot, query, orderBy } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBRYBUiavLrRJ-XpdpiEJjKlItbVR4uq0Y",
  authDomain: "moneytrack-c8a79.firebaseapp.com",
  projectId: "moneytrack-c8a79",
  storageBucket: "moneytrack-c8a79.firebasestorage.app",
  messagingSenderId: "931291294560",
  appId: "1:931291294560:web:265bec5b28996df4ed4c05"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Κατηγορίες
const INCOME_CATS = ["Δουλειά / Μισθός", "Ενοίκια", "Τυχερά Παιχνίδια", "Πώληση Μεταχειρισμένων", "Μερίσματα", "Τόκοι Revolut", "Κέρδος από Πώληση Μετοχής", "Άλλο Έσοδο"];
const EXPENSE_CATS = ["Σούπερ Μάρκετ", "Σπίτι / Λογαριασμοί", "Ενοίκιο", "Καφές / Φαγητό", "Μεταφορές / Βενζίνη", "Υγεία", "Διασκέδαση", "Αγορές", "Άλλο Έξοδο"];
const ACC_LABELS = { me: "Εσύ", konstantinos: "Κωνσταντίνος", joint: "Κοινός Κουμπαράς", revolut: "Revolut Savings" };

let transactions = [];
let recurring = [];
let assets = [];

const fmt = (n) => Number(n || 0).toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";

// Auth State
onAuthStateChanged(auth, (user) => {
  if (user) {
    document.getElementById("login-screen").classList.remove("active");
    document.getElementById("app-screen").classList.add("active");
    document.getElementById("user-badge").textContent = user.email;
    startListeners();
  } else {
    document.getElementById("login-screen").classList.add("active");
    document.getElementById("app-screen").classList.remove("active");
  }
});

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("login-email").value.trim();
  const pass = document.getElementById("login-password").value;
  try {
    await signInWithEmailAndPassword(auth, email, pass);
    document.getElementById("login-error").textContent = "";
  } catch (err) {
    document.getElementById("login-error").textContent = "Λάθος email ή κωδικός.";
  }
});

document.getElementById("logout-btn").addEventListener("click", () => signOut(auth));

// Real-time Listeners
function startListeners() {
  onSnapshot(query(collection(db, "transactions"), orderBy("date", "desc")), (snap) => {
    transactions = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderAll();
  });
  onSnapshot(collection(db, "recurring"), (snap) => {
    recurring = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderRecurring();
  });
  onSnapshot(collection(db, "assets"), (snap) => {
    assets = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderInvestments();
  });
}

function renderAll() {
  const balances = { me: 0, konstantinos: 0, joint: 0, revolut: 0 };
  const now = new Date();
  const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  let mIncome = 0, mExpense = 0;

  transactions.forEach(tx => {
    const amt = Number(tx.amount);
    if (tx.type === "income") {
      balances[tx.account] = (balances[tx.account] || 0) + amt;
      if (tx.date?.startsWith(curMonth)) mIncome += amt;
    } else if (tx.type === "expense") {
      balances[tx.account] = (balances[tx.account] || 0) - amt;
      if (tx.date?.startsWith(curMonth)) mExpense += amt;
    } else if (tx.type === "transfer") {
      balances[tx.from] = (balances[tx.from] || 0) - amt;
      balances[tx.to] = (balances[tx.to] || 0) + amt;
    }
  });

  const totalCash = balances.me + balances.konstantinos + balances.joint + balances.revolut;
  const totalInv = assets.reduce((s, a) => s + (Number(a.qty) * Number(a.currentPrice)), 0);

  document.getElementById("bal-me").textContent = fmt(balances.me);
  document.getElementById("bal-konstantinos").textContent = fmt(balances.konstantinos);
  document.getElementById("bal-joint").textContent = fmt(balances.joint);
  document.getElementById("bal-revolut").textContent = fmt(balances.revolut);
  document.getElementById("total-cash").textContent = fmt(totalCash);
  document.getElementById("total-investments").textContent = fmt(totalInv);
  document.getElementById("total-net-worth").textContent = fmt(totalCash + totalInv);
  document.getElementById("month-income").textContent = fmt(mIncome);
  document.getElementById("month-expense").textContent = fmt(mExpense);

  renderTxList(transactions.slice(0, 5), "recent-list");
  applyTxFilters();
  renderPassiveIncome();
}

function renderTxList(list, elId) {
  const el = document.getElementById(elId);
  if (!list.length) { el.innerHTML = `<p class="subtitle" style="text-align:center;">Δεν υπάρχουν κινήσεις ακόμα.</p>`; return; }
  el.innerHTML = list.map(tx => {
    const sign = tx.type === "income" ? "+" : tx.type === "expense" ? "-" : "⇄";
    const sub = tx.type === "transfer"
      ? `${ACC_LABELS[tx.from]} → ${ACC_LABELS[tx.to]} • ${tx.date}`
      : `${tx.category} • ${ACC_LABELS[tx.account]} • ${tx.date}`;
    return `
      <div class="tx-item">
        <div class="tx-info">
          <strong>${tx.desc || tx.category || "Μεταφορά"}</strong>
          <small>${sub}</small>
        </div>
        <div>
          <span class="tx-amount ${tx.type}">${sign}${fmt(tx.amount)}</span>
          <button class="del-btn" onclick="window.deleteTx('${tx.id}')">🗑️</button>
        </div>
      </div>`;
  }).join("");
}

window.deleteTx = async (id) => { if (confirm("Διαγραφή κίνησης;")) await deleteDoc(doc(db, "transactions", id)); };
window.deleteRec = async (id) => { if (confirm("Διαγραφή παγίου;")) await deleteDoc(doc(db, "recurring", id)); };
window.deleteAsset = async (id) => { if (confirm("Διαγραφή θέσης;")) await deleteDoc(doc(db, "assets", id)); };
window.updateAssetPrice = async (id, oldPrice) => {
  const np = prompt("Νέα τρέχουσα τιμή (€):", oldPrice);
  if (np !== null && !isNaN(parseFloat(np))) {
    await updateDoc(doc(db, "assets", id), { currentPrice: parseFloat(np) });
  }
};

function applyTxFilters() {
  const acc = document.getElementById("filter-account").value;
  const typ = document.getElementById("filter-type").value;
  const filtered = transactions.filter(t => {
    const okAcc = acc === "all" || t.account === acc || t.from === acc || t.to === acc;
    const okTyp = typ === "all" || t.type === typ;
    return okAcc && okTyp;
  });
  renderTxList(filtered, "all-tx-list");
}
document.getElementById("filter-account").addEventListener("change", applyTxFilters);
document.getElementById("filter-type").addEventListener("change", applyTxFilters);

function renderRecurring() {
  const el = document.getElementById("recurring-list");
  if (!recurring.length) { el.innerHTML = `<p class="subtitle" style="text-align:center;">Δεν έχετε προσθέσει πάγια.</p>`; return; }
  el.innerHTML = recurring.map(r => `
    <div class="tx-item">
      <div class="tx-info">
        <strong>${r.title}</strong>
        <small>${r.category} • ${ACC_LABELS[r.account]}</small>
      </div>
      <div>
        <span class="tx-amount ${r.type}">${r.type === "income" ? "+" : "-"}${fmt(r.amount)}</span>
        <button class="del-btn" onclick="window.deleteRec('${r.id}')">🗑️</button>
      </div>
    </div>`).join("");
}

function renderInvestments() {
  let curTotal = 0, costTotal = 0;
  assets.forEach(a => {
    curTotal += Number(a.qty) * Number(a.currentPrice);
    costTotal += Number(a.qty) * Number(a.avgPrice);
  });
  const pnl = curTotal - costTotal;
  const pct = costTotal > 0 ? (pnl / costTotal) * 100 : 0;

  document.getElementById("inv-current-val").textContent = fmt(curTotal);
  document.getElementById("inv-cost-val").textContent = fmt(costTotal);
  document.getElementById("inv-pnl-val").textContent = `${pnl >= 0 ? "+" : ""}${fmt(pnl)} (${pct.toFixed(1)}%)`;

  const el = document.getElementById("assets-list");
  if (!assets.length) { el.innerHTML = `<p class="subtitle" style="text-align:center;">Προσθέστε την πρώτη σας μετοχή, ETF ή crypto.</p>`; return; }
  el.innerHTML = assets.map(a => {
    const val = Number(a.qty) * Number(a.currentPrice);
    const p = val - (Number(a.qty) * Number(a.avgPrice));
    return `
      <div class="tx-item">
        <div class="tx-info">
          <strong>${a.ticker.toUpperCase()} <small>(${a.market})</small></strong>
          <small>${a.qty} τεμ. • Τιμή: ${fmt(a.currentPrice)} • ${ACC_LABELS[a.owner] || "Κοινό"}</small>
        </div>
        <div style="text-align:right;">
          <span class="tx-amount ${p >= 0 ? "income" : "expense"}">${fmt(val)}</span>
          <div>
            <button class="del-btn" onclick="window.updateAssetPrice('${a.id}', ${a.currentPrice})" title="Ενημέρωση Τιμής">✏️</button>
            <button class="del-btn" onclick="window.deleteAsset('${a.id}')">🗑️</button>
          </div>
        </div>
      </div>`;
  }).join("");
  renderAll();
}

function renderPassiveIncome() {
  const passiveCats = ["Μερίσματα", "Τόκοι Revolut", "Κέρδος από Πώληση Μετοχής"];
  const list = transactions.filter(t => t.type === "income" && passiveCats.includes(t.category));
  let div = 0, rev = 0, sal = 0;
  list.forEach(t => {
    const a = Number(t.amount);
    if (t.category === "Μερίσματα") div += a;
    if (t.category === "Τόκοι Revolut") rev += a;
    if (t.category === "Κέρδος από Πώληση Μετοχής") sal += a;
  });
  document.getElementById("sum-dividends").textContent = fmt(div);
  document.getElementById("sum-revolut").textContent = fmt(rev);
  document.getElementById("sum-sales").textContent = fmt(sal);
  document.getElementById("passive-total").textContent = fmt(div + rev + sal);
  renderTxList(list, "passive-list");
}

// Live Crypto Prices (CoinGecko - 100% Free)
document.getElementById("btn-refresh-prices").addEventListener("click", async () => {
  const cryptos = assets.filter(a => a.market === "CRYPTO");
  if (!cryptos.length) return alert("Δεν υπάρχουν crypto στο χαρτοφυλάκιο.");
  const ids = cryptos.map(c => c.ticker.toLowerCase()).join(",");
  try {
    const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=eur`);
    const data = await res.json();
    for (const c of cryptos) {
      const price = data[c.ticker.toLowerCase()]?.eur;
      if (price) await updateDoc(doc(db, "assets", c.id), { currentPrice: price });
    }
    alert("Οι τιμές Crypto ενημερώθηκαν!");
  } catch {
    alert("Αποτυχία σύνδεσης με CoinGecko.");
  }
});

// UI Navigation & Modals
document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-pane").forEach(p => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.add("active");
  });
});

document.querySelectorAll(".sub-tab").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".sub-tab").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".sub-pane").forEach(p => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`sub-${btn.dataset.sub}`).classList.add("active");
  });
});

function populateCats(type) {
  const sel = document.getElementById("tx-category");
  const cats = type === "income" ? INCOME_CATS : EXPENSE_CATS;
  sel.innerHTML = cats.map(c => `<option value="${c}">${c}</option>`).join("");
}
populateCats("expense");
document.getElementById("tx-date").valueAsDate = new Date();

document.querySelectorAll(".t-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".t-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    const t = btn.dataset.type;
    document.getElementById("tx-type").value = t;
    document.getElementById("tx-account-wrapper").style.display = t === "transfer" ? "none" : "block";
    document.getElementById("tx-category-wrapper").style.display = t === "transfer" ? "none" : "block";
    document.getElementById("tx-transfer-wrapper").style.display = t === "transfer" ? "block" : "none";
    if (t !== "transfer") populateCats(t);
  });
});

document.getElementById("fab-add").addEventListener("click", () => document.getElementById("modal-tx").classList.add("open"));
document.getElementById("btn-add-recurring").addEventListener("click", () => document.getElementById("modal-recurring").classList.add("open"));
document.getElementById("btn-add-asset").addEventListener("click", () => document.getElementById("modal-asset").classList.add("open"));
document.querySelectorAll(".close-modal").forEach(btn => {
  btn.addEventListener("click", () => document.getElementById(btn.dataset.close).classList.remove("open"));
});

// Forms Submit
document.getElementById("form-tx").addEventListener("submit", async (e) => {
  e.preventDefault();
  const type = document.getElementById("tx-type").value;
  const data = {
    type,
    amount: parseFloat(document.getElementById("tx-amount").value),
    desc: document.getElementById("tx-desc").value.trim(),
    date: document.getElementById("tx-date").value,
    createdBy: auth.currentUser?.email || ""
  };
  if (type === "transfer") {
    data.from = document.getElementById("tx-from").value;
    data.to = document.getElementById("tx-to").value;
  } else {
    data.account = document.getElementById("tx-account").value;
    data.category = document.getElementById("tx-category").value;
  }
  await addDoc(collection(db, "transactions"), data);
  e.target.reset();
  document.getElementById("tx-date").valueAsDate = new Date();
  document.getElementById("modal-tx").classList.remove("open");
});

document.getElementById("form-recurring").addEventListener("submit", async (e) => {
  e.preventDefault();
  await addDoc(collection(db, "recurring"), {
    type: document.getElementById("rec-type").value,
    title: document.getElementById("rec-title").value.trim(),
    amount: parseFloat(document.getElementById("rec-amount").value),
    account: document.getElementById("rec-account").value,
    category: document.getElementById("rec-category").value.trim()
  });
  e.target.reset();
  document.getElementById("modal-recurring").classList.remove("open");
});

document.getElementById("btn-apply-recurring").addEventListener("click", async () => {
  if (!recurring.length) return alert("Δεν υπάρχουν πάγια.");
  if (!confirm(`Να καταχωρηθούν και τα ${recurring.length} πάγια με σημερινή ημερομηνία;`)) return;
  const today = new Date().toISOString().split("T")[0];
  for (const r of recurring) {
    await addDoc(collection(db, "transactions"), {
      type: r.type, amount: r.amount, account: r.account,
      category: r.category, desc: `[Πάγιο] ${r.title}`, date: today
    });
  }
  alert("Όλα τα πάγια καταχωρήθηκαν!");
});

document.getElementById("form-asset").addEventListener("submit", async (e) => {
  e.preventDefault();
  await addDoc(collection(db, "assets"), {
    market: document.getElementById("asset-market").value,
    ticker: document.getElementById("asset-ticker").value.trim(),
    qty: parseFloat(document.getElementById("asset-qty").value),
    avgPrice: parseFloat(document.getElementById("asset-avg").value),
    currentPrice: parseFloat(document.getElementById("asset-cur").value),
    owner: document.getElementById("asset-owner").value
  });
  e.target.reset();
  document.getElementById("modal-asset").classList.remove("open");
});

// Export Backup JSON
document.getElementById("export-btn").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ transactions, recurring, assets }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `moneytrack-backup-${new Date().toISOString().split("T")[0]}.json`;
  a.click();
});
