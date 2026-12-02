const PICK_COUNT = 3;

const els = {
  message: document.getElementById("message"),
  settled: document.getElementById("settled"),
  settledText: document.getElementById("settled-text"),
  authGuest: document.getElementById("auth-guest"),
  authUser: document.getElementById("auth-user"),
  appMain: document.getElementById("app-main"),
  userName: document.getElementById("user-name"),
  userEmail: document.getElementById("user-email"),
  logoutBtn: document.getElementById("logout-btn"),
  registerForm: document.getElementById("register-form"),
  loginForm: document.getElementById("login-form"),
  regName: document.getElementById("reg-name"),
  regEmail: document.getElementById("reg-email"),
  regPassword: document.getElementById("reg-password"),
  registerBtn: document.getElementById("register-btn"),
  loginEmail: document.getElementById("login-email"),
  loginPassword: document.getElementById("login-password"),
  loginBtn: document.getElementById("login-btn"),
  picksHint: document.getElementById("picks-hint"),
  saveBtn: document.getElementById("save-btn"),
  lockBtn: document.getElementById("lock-btn"),
  grid: document.getElementById("celeb-grid"),
  board: document.getElementById("board"),
};

let state = null;
let selected = [];
let busy = false;

function setMessage(text) {
  if (!text) {
    els.message.hidden = true;
    els.message.textContent = "";
    return;
  }
  els.message.hidden = false;
  els.message.textContent = text;
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { Accept: "application/json", ...(options.body ? { "Content-Type": "application/json" } : {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function celebName(id) {
  const c = (state?.celebrities || []).find((x) => x.id === id);
  return c?.name || id;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function render() {
  if (!state) return;

  const me = state.me;
  const locked = !!me?.entry?.locked;
  const settled = state.contest?.status === "settled";
  const allowDev = !!state.auth?.allowDevTools;

  if (settled) {
    const winners = (state.board || [])
      .filter((b) => (state.contest.winnerUserIds || []).includes(b.userId))
      .map((b) => b.name)
      .join(", ") || "—";
    const celeb = celebName(state.contest.winnerCelebrityId);
    els.settled.hidden = false;
    els.settledText.textContent = `Gin putuje k: ${winners}. Prvá zo zamknutých tipov: ${celeb}.`;
  } else {
    els.settled.hidden = true;
  }

  if (!me) {
    els.authGuest.hidden = false;
    els.authUser.hidden = true;
    els.appMain.hidden = true;
  } else {
    els.authGuest.hidden = true;
    els.authUser.hidden = false;
    els.appMain.hidden = false;
    els.userName.textContent = me.name;
    els.userEmail.textContent = me.email;
    els.picksHint.textContent = `Vybrané ${selected.length}/${PICK_COUNT}${locked ? " · zamknuté" : " · odomknuté"}`;
    els.saveBtn.disabled = busy || locked || settled || selected.length !== PICK_COUNT;
    els.lockBtn.disabled = busy || locked || settled || selected.length !== PICK_COUNT;
  }

  els.grid.innerHTML = "";
  for (const c of state.celebrities || []) {
    const on = selected.includes(c.id);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pick" + (on ? " on" : "");
    btn.disabled = !me || locked || settled || (!on && selected.length >= PICK_COUNT) || !c.alive;
    btn.innerHTML = `<div style="display:flex;justify-content:space-between;gap:1rem">
      <div>
        <div style="font-weight:600">${escapeHtml(c.name)}</div>
        <div class="muted">${c.alive ? (c.hasWikidata ? "Wikidata watch OK" : "bez Wikidata ID (placeholder)") : "† " + (c.deathDate || "?")}</div>
      </div>
      <span>${on ? "✓" : ""}</span>
    </div>`;
    btn.addEventListener("click", () => toggle(c.id));
    if (allowDev && c.alive && me) {
      const sim = document.createElement("div");
      sim.className = "muted";
      sim.style.marginTop = ".6rem";
      sim.style.textDecoration = "underline";
      sim.style.cursor = "pointer";
      sim.textContent = "[dev] simulovať úmrtie";
      sim.addEventListener("click", (e) => {
        e.stopPropagation();
        simulateDeath(c.id);
      });
      btn.appendChild(sim);
    }
    els.grid.appendChild(btn);
  }

  els.board.innerHTML = "";
  if (!(state.board || []).length) {
      els.board.innerHTML = `<p class="muted" style="text-align:center">Zatiaľ nikto netipol.</p>`;
  } else {
    for (const row of state.board) {
      const item = document.createElement("div");
      item.className = "card board-item";
      const tips = row.locked
        ? row.celebrityIds.map(celebName).join(" · ")
        : `${row.pickCount}/${state.pickCount} tipov (skryté)`;
      item.innerHTML = `<div><strong>${escapeHtml(row.name)}</strong>
        <span class="muted"> · ${row.locked ? "zamknuté" : "ešte odomknuté"}</span></div>
        <div class="muted">${escapeHtml(tips)}</div>`;
      els.board.appendChild(item);
    }
  }
}

function toggle(id) {
  if (busy || state?.me?.entry?.locked || state?.contest?.status === "settled") return;
  if (selected.includes(id)) selected = selected.filter((x) => x !== id);
  else if (selected.length < PICK_COUNT) selected = [...selected, id];
  render();
}

async function reload() {
  state = await api("/api/state.php");
  if (state.me?.entry?.celebrityIds?.length) {
    selected = state.me.entry.celebrityIds.slice(0, PICK_COUNT);
  } else if (!state.me) {
    selected = [];
  }
  render();
}

async function savePicks() {
  busy = true;
  render();
  try {
    await api("/api/picks.php", { method: "PUT", body: JSON.stringify({ celebrityIds: selected }) });
    setMessage("Tipy uložené (ešte nie sú zamknuté).");
    await reload();
  } catch (e) {
    setMessage(e.message);
  } finally {
    busy = false;
    render();
  }
}

async function lockPicks() {
  if (!confirm(`Naozaj zamknúť ${PICK_COUNT} tipy? Potom ich už nejde zmeniť.`)) return;
  busy = true;
  render();
  try {
    if (selected.length === PICK_COUNT) {
      await api("/api/picks.php", { method: "PUT", body: JSON.stringify({ celebrityIds: selected }) });
    }
    await api("/api/lock.php", { method: "POST", body: "{}" });
    setMessage("Zamknuté. Držime palce (a gin v chlade).");
    await reload();
  } catch (e) {
    setMessage(e.message);
  } finally {
    busy = false;
    render();
  }
}

async function logout() {
  await api("/api/auth-logout.php", { method: "POST", body: "{}" });
  selected = [];
  setMessage(null);
  await reload();
}

async function register(e) {
  e.preventDefault();
  busy = true;
  els.registerBtn.disabled = true;
  try {
    await api("/api/auth-register.php", {
      method: "POST",
      body: JSON.stringify({
        name: els.regName.value,
        email: els.regEmail.value,
        password: els.regPassword.value,
      }),
    });
    els.regPassword.value = "";
    setMessage("Účet vytvorený — si prihlásený. Tipuj!");
    await reload();
  } catch (err) {
    setMessage(err.message);
  } finally {
    busy = false;
    els.registerBtn.disabled = false;
    render();
  }
}

async function login(e) {
  e.preventDefault();
  busy = true;
  els.loginBtn.disabled = true;
  try {
    await api("/api/auth-login.php", {
      method: "POST",
      body: JSON.stringify({
        email: els.loginEmail.value,
        password: els.loginPassword.value,
      }),
    });
    els.loginPassword.value = "";
    setMessage(null);
    await reload();
  } catch (err) {
    setMessage(err.message);
  } finally {
    busy = false;
    els.loginBtn.disabled = false;
    render();
  }
}

async function simulateDeath(celebrityId) {
  if (!confirm("Simulovať úmrtie (dev)?")) return;
  busy = true;
  render();
  try {
    const data = await api("/api/simulate-death.php", {
      method: "POST",
      body: JSON.stringify({ celebrityId }),
    });
    setMessage(
      data.mail?.skipped
        ? "Settled — e-mail skipped (SMTP secrets chýbajú)."
        : `Settled — e-mail sent: ${data.mail?.sent ?? 0}`
    );
    await reload();
  } catch (e) {
    setMessage(e.message);
  } finally {
    busy = false;
    render();
  }
}

els.registerForm.addEventListener("submit", register);
els.loginForm.addEventListener("submit", login);
els.logoutBtn.addEventListener("click", logout);
els.saveBtn.addEventListener("click", savePicks);
els.lockBtn.addEventListener("click", lockPicks);

reload().catch((e) => setMessage(e.message));
