const PICK_COUNT = 3;

const els = {
  message: document.getElementById("message"),
  settled: document.getElementById("settled"),
  settledText: document.getElementById("settled-text"),
  authGuest: document.getElementById("auth-guest"),
  authUser: document.getElementById("auth-user"),
  appMain: document.getElementById("app-main"),
  userEmail: document.getElementById("user-email"),
  nickForm: document.getElementById("nick-form"),
  nickInput: document.getElementById("nick-input"),
  nickBtn: document.getElementById("nick-btn"),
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
  contestTitle: document.getElementById("contest-title"),
  picksHint: document.getElementById("picks-hint"),
  saveBtn: document.getElementById("save-btn"),
  lockBtn: document.getElementById("lock-btn"),
  pickFields: document.getElementById("pick-fields"),
  board: document.getElementById("board"),
};

/** @type {Array<{wikidataId:string,name:string,age:?number,birthDate:?string}|null>} */
let picks = [null, null, null];
/** @type {Array<{q:string,results:array,open:bool,timer:?number}>} */
let slots = [];
let state = null;
let busy = false;
let fieldsBuilt = false;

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

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function filledCount() {
  return picks.filter(Boolean).length;
}

function takenSet() {
  return new Set(state?.takenWikidataIds || []);
}

function ensureSlots() {
  if (fieldsBuilt) return;
  fieldsBuilt = true;
  els.pickFields.innerHTML = "";
  slots = [];
  for (let i = 0; i < PICK_COUNT; i++) {
    const wrap = document.createElement("div");
    wrap.className = "ac-field";
    wrap.dataset.slot = String(i);
    wrap.innerHTML = `
      <label>Tip ${i + 1}
        <input class="ac-input" type="text" autocomplete="off" spellcheck="false"
          placeholder="Začni písať meno celebrity…" />
      </label>
      <div class="ac-meta muted" hidden></div>
      <ul class="ac-list" hidden></ul>
    `;
    const input = wrap.querySelector(".ac-input");
    const list = wrap.querySelector(".ac-list");
    const meta = wrap.querySelector(".ac-meta");
    const slot = { q: "", results: [], open: false, timer: null, input, list, meta, wrap };
    slots.push(slot);

    input.addEventListener("input", () => onType(i));
    input.addEventListener("focus", () => {
      if (slot.results.length) openList(i);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeList(i);
      if (e.key === "Backspace" && picks[i] && input.value === picks[i].name) {
        // allow clear
      }
    });
    els.pickFields.appendChild(wrap);
  }
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".ac-field")) {
      for (let i = 0; i < PICK_COUNT; i++) closeList(i);
    }
  });
}

function onType(i) {
  const slot = slots[i];
  const val = slot.input.value.trim();
  if (picks[i] && val !== picks[i].name) {
    picks[i] = null;
    slot.meta.hidden = true;
    updateActions();
  }
  clearTimeout(slot.timer);
  if (val.length < 2) {
    slot.results = [];
    closeList(i);
    return;
  }
  slot.timer = setTimeout(() => searchSlot(i, val), 280);
}

async function searchSlot(i, q) {
  const slot = slots[i];
  slot.q = q;
  try {
    const data = await api(`/api/celebrity-search.php?q=${encodeURIComponent(q)}`);
    if (slot.q !== q) return;
    slot.results = data.results || [];
    renderList(i);
  } catch (e) {
    slot.results = [];
    closeList(i);
    setMessage(e.message);
  }
}

function openList(i) {
  slots[i].open = true;
  slots[i].list.hidden = false;
}

function closeList(i) {
  slots[i].open = false;
  slots[i].list.hidden = true;
}

function renderList(i) {
  const slot = slots[i];
  const taken = takenSet();
  const chosen = new Set(picks.filter(Boolean).map((p) => p.wikidataId));
  slot.list.innerHTML = "";
  if (!slot.results.length) {
    slot.list.innerHTML = `<li class="ac-empty muted">Nič nenájdené (alebo vyfiltrované).</li>`;
    openList(i);
    return;
  }
  for (const r of slot.results) {
    const li = document.createElement("li");
    const occ = r.occupied || taken.has(r.wikidataId);
    const mine = chosen.has(r.wikidataId) && picks[i]?.wikidataId !== r.wikidataId;
    li.className = "ac-item" + (occ || mine ? " disabled" : "");
    const age = r.age != null ? `${r.age} r.` : "vek ?";
    const badge = occ ? `<span class="badge-occ">už obsadené</span>` : mine ? `<span class="badge-occ">už v tipoch</span>` : "";
    li.innerHTML = `<span class="ac-name">${escapeHtml(r.name)}</span>
      <span class="ac-sub muted">${escapeHtml(age)}${r.description ? " · " + escapeHtml(r.description) : ""}</span>
      ${badge}`;
    if (!occ && !mine) {
      li.addEventListener("click", () => selectPick(i, r));
    }
    slot.list.appendChild(li);
  }
  openList(i);
}

function selectPick(i, r) {
  picks[i] = {
    wikidataId: r.wikidataId,
    name: r.name,
    age: r.age ?? null,
    birthDate: r.birthDate ?? null,
  };
  const slot = slots[i];
  slot.input.value = r.name;
  slot.meta.hidden = false;
  const age = r.age != null ? `${r.age} rokov` : "vek neznámy";
  slot.meta.textContent = `${age} · ${r.wikidataId}`;
  closeList(i);
  updateActions();
}

function syncFieldsFromPicks() {
  ensureSlots();
  for (let i = 0; i < PICK_COUNT; i++) {
    const p = picks[i];
    const slot = slots[i];
    const locked = !!state?.me?.entry?.locked;
    const settled = state?.contest?.status === "settled";
    slot.input.disabled = locked || settled || busy;
    if (p) {
      slot.input.value = p.name;
      slot.meta.hidden = false;
      const age = p.age != null ? `${p.age} rokov` : "vek neznámy";
      const death = p.deathDate ? ` · † ${p.deathDate}` : "";
      slot.meta.textContent = `${age} · ${p.wikidataId}${death}`;
      if (takenSet().has(p.wikidataId) && !locked) {
        slot.meta.textContent += " · už obsadené";
        slot.wrap.classList.add("occ");
      } else {
        slot.wrap.classList.remove("occ");
      }
    } else {
      if (document.activeElement !== slot.input) {
        slot.input.value = "";
      }
      slot.meta.hidden = true;
      slot.wrap.classList.remove("occ");
    }
  }
}

function updateActions() {
  const me = state?.me;
  const locked = !!me?.entry?.locked;
  const settled = state?.contest?.status === "settled";
  const n = filledCount();
  els.picksHint.textContent = locked
    ? "Tipy sú zamknuté."
    : settled
      ? "Súťaž uzavretá."
      : `Vybrané ${n}/${PICK_COUNT} — po zámku už nejde meniť.`;
  els.saveBtn.disabled = busy || locked || settled || n === 0;
  els.lockBtn.disabled = busy || locked || settled || n !== PICK_COUNT;
}

function render() {
  if (!state) return;
  const me = state.me;
  const locked = !!me?.entry?.locked;
  const settled = state.contest?.status === "settled";

  els.contestTitle.textContent = state.contest?.title || "Ktorá celebrita umrie prvá?";

  if (settled) {
    const winners = (state.board || [])
      .filter((b) => (state.contest.winnerUserIds || []).includes(b.userId))
      .map((b) => b.name)
      .join(", ") || "—";
    const celeb = state.contest.winnerName || state.contest.winnerWikidataId || "?";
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
    els.nickInput.value = me.name || "";
    els.nickInput.disabled = busy;
    els.nickBtn.disabled = busy;
    els.userEmail.textContent = me.email || "";
    ensureSlots();
    syncFieldsFromPicks();
    updateActions();
  }

  els.board.innerHTML = "";
  const rows = state.board || [];
  if (!rows.length) {
    els.board.innerHTML = `<p class="muted" style="text-align:center">Zatiaľ nikto netipol.</p>`;
  } else {
    for (const row of rows) {
      const item = document.createElement("div");
      item.className = "card board-item";
      let tipsHtml;
      if (row.picks && row.picks.length) {
        tipsHtml = row.picks
          .map((p) => {
            const age = p.age != null ? ` (${p.age})` : "";
            const dead = p.deathDate ? ` †${p.deathDate}` : "";
            return escapeHtml(p.name + age + dead);
          })
          .join(" · ");
      } else if (row.locked) {
        tipsHtml = "—";
      } else {
        tipsHtml = `${row.pickCount}/${state.pickCount} tipov (skryté do zámku)`;
      }
      item.innerHTML = `<div><strong>${escapeHtml(row.name)}</strong>
        <span class="muted"> · ${row.locked ? "zamknuté" : "odomknuté"}</span></div>
        <div class="muted">${tipsHtml}</div>`;
      els.board.appendChild(item);
    }
  }
}

function picksPayload() {
  return picks.filter(Boolean);
}

async function reload() {
  state = await api("/api/state.php");
  if (state.me?.entry?.picks?.length) {
    const next = [null, null, null];
    state.me.entry.picks.slice(0, PICK_COUNT).forEach((p, i) => {
      next[i] = {
        wikidataId: p.wikidataId,
        name: p.name,
        age: p.age ?? null,
        birthDate: p.birthDate ?? null,
        deathDate: p.deathDate ?? null,
      };
    });
    picks = next;
  } else if (!state.me) {
    picks = [null, null, null];
  }
  render();
}

async function savePicks() {
  busy = true;
  render();
  try {
    await api("/api/picks.php", { method: "PUT", body: JSON.stringify({ picks: picksPayload() }) });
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
    await api("/api/lock.php", {
      method: "POST",
      body: JSON.stringify({ picks: picksPayload() }),
    });
    setMessage("Zamknuté. Držime palce (a gin v chlade).");
    await reload();
  } catch (e) {
    setMessage(e.message);
    await reload().catch(() => {});
  } finally {
    busy = false;
    render();
  }
}

async function saveNick(e) {
  e.preventDefault();
  busy = true;
  render();
  try {
    const data = await api("/api/nickname.php", {
      method: "POST",
      body: JSON.stringify({ name: els.nickInput.value }),
    });
    if (state?.me) state.me.name = data.user?.name || els.nickInput.value;
    setMessage("Prezývka uložená.");
    await reload();
  } catch (err) {
    setMessage(err.message);
  } finally {
    busy = false;
    render();
  }
}

async function logout() {
  await api("/api/auth-logout.php", { method: "POST", body: "{}" });
  picks = [null, null, null];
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

els.registerForm.addEventListener("submit", register);
els.loginForm.addEventListener("submit", login);
els.nickForm.addEventListener("submit", saveNick);
els.logoutBtn.addEventListener("click", logout);
els.saveBtn.addEventListener("click", savePicks);
els.lockBtn.addEventListener("click", lockPicks);

reload().catch((e) => setMessage(e.message));
