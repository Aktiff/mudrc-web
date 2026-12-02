const PICK_COUNT = 3;

const els = {
  message: document.getElementById("message"),
  settled: document.getElementById("settled"),
  settledText: document.getElementById("settled-text"),
  authGuest: document.getElementById("auth-guest"),
  authUser: document.getElementById("auth-user"),
  userName: document.getElementById("user-name"),
  userEmail: document.getElementById("user-email"),
  logoutBtn: document.getElementById("logout-btn"),
  devBox: document.getElementById("dev-box"),
  devName: document.getElementById("dev-name"),
  devEmail: document.getElementById("dev-email"),
  devLoginBtn: document.getElementById("dev-login-btn"),
  authNote: document.getElementById("auth-note"),
  picksSection: document.getElementById("picks-section"),
  picksHint: document.getElementById("picks-hint"),
  saveBtn: document.getElementById("save-btn"),
  lockBtn: document.getElementById("lock-btn"),
  grid: document.getElementById("celeb-grid"),
  board: document.getElementById("board"),
  guestHint: document.getElementById("guest-hint"),
};

let state = null;
let selected = [];
let busy = false;

function qs(name) {
  return new URLSearchParams(location.search).get(name);
}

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

function render() {
  if (!state) return;

  const me = state.me;
  const locked = !!me?.entry?.locked;
  const settled = state.contest?.status === "settled";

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
    els.picksSection.hidden = true;
    els.guestHint.hidden = false;
    els.devBox.hidden = !(state.auth?.allowDevLogin || qs("devLogin") === "1");
  } else {
    els.authGuest.hidden = true;
    els.authUser.hidden = false;
    els.picksSection.hidden = false;
    els.guestHint.hidden = true;
    els.userName.textContent = me.name;
    els.userEmail.textContent = me.email;
    els.picksHint.textContent = `Vybrané ${selected.length}/${PICK_COUNT}${locked ? " · zamknuté" : " · odomknuté"}`;
    els.saveBtn.disabled = busy || locked || settled || selected.length !== PICK_COUNT;
    els.lockBtn.disabled = busy || locked || settled || selected.length !== PICK_COUNT;
  }

  els.authNote.textContent = state.auth?.googleConfigured
    ? `SMTP: ${state.smtp?.configured ? "OK" : "čaká na mail-config.php"} · HostCreators`
    : `Google OAuth ešte nie je v tipy-config.php — použi Dev login. SMTP: ${
        state.smtp?.configured ? "OK" : "čaká na secrets"
      }.`;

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
    if (state.auth?.allowDevLogin && c.alive && me) {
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
    els.board.innerHTML = `<p class="muted">Zatiaľ nikto netipol.</p>`;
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

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
  await reload();
}

async function devLogin() {
  busy = true;
  render();
  try {
    await api("/api/auth-dev-login.php", {
      method: "POST",
      body: JSON.stringify({ name: els.devName.value, email: els.devEmail.value }),
    });
    await reload();
  } catch (e) {
    setMessage(e.message);
  } finally {
    busy = false;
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

els.logoutBtn.addEventListener("click", logout);
els.devLoginBtn.addEventListener("click", devLogin);
els.saveBtn.addEventListener("click", savePicks);
els.lockBtn.addEventListener("click", lockPicks);

if (qs("authError")) setMessage(decodeURIComponent(qs("authError")));

reload().catch((e) => setMessage(e.message));
