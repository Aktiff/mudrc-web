const PICK_COUNT = 3;

function $(id) {
  return document.getElementById(id);
}

function setText(el, text) {
  if (el) el.textContent = text;
}

function setHidden(el, hidden) {
  if (!el) return;
  el.hidden = !!hidden;
}

const els = {
  message: $("message"),
  settled: $("settled"),
  settledText: $("settled-text"),
  authGuest: $("auth-guest"),
  authUser: $("auth-user"),
  appMain: $("app-main"),
  userName: $("user-name"),
  userEmail: $("user-email"),
  nickToggle: $("nick-toggle"),
  nickForm: $("nick-form"),
  nickInput: $("nick-input"),
  nickBtn: $("nick-btn"),
  nickCancel: $("nick-cancel"),
  logoutWrap: $("logout-wrap"),
  logoutBtn: $("logout-btn"),
  authNote: $("auth-note"),
  googleLoginBtn: $("google-login-btn"),
  devBox: $("dev-box"),
  devName: $("dev-name"),
  devEmail: $("dev-email"),
  devLoginBtn: $("dev-login-btn"),
  contestTitle: $("contest-title"),
  contestPrize: $("contest-prize"),
  picksHint: $("picks-hint"),
  saveBtn: $("save-btn"),
  lockBtn: $("lock-btn"),
  pickFields: $("pick-fields"),
  board: $("board"),
};

/** @type {Array<{wikidataId:string,name:string,age:?number,birthDate:?string,deathDate?:?string}|null>} */
let picks = [null, null, null];
/** @type {Array<{q:string,results:array,open:bool,timer:?number,input:HTMLInputElement,list:HTMLElement,meta:HTMLElement,wrap:HTMLElement}>} */
let slots = [];
let state = null;
let busy = false;
let nickOpen = false;

function setMessage(text) {
  if (!els.message) return;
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

function bindSlots() {
  if (slots.length) return;
  for (let i = 0; i < PICK_COUNT; i++) {
    const wrap = document.querySelector(`.ac-field[data-slot="${i}"]`);
    const input = $("tip-" + i) || wrap?.querySelector(".ac-input");
    const list = $("tip-" + i + "-list") || wrap?.querySelector(".ac-list");
    const meta = $("tip-" + i + "-meta") || wrap?.querySelector(".ac-meta");
    if (!wrap || !input || !list || !meta) {
      console.error("Missing tip DOM for slot", i);
      continue;
    }
    const slot = { q: "", results: [], open: false, timer: null, abort: null, input, list, meta, wrap };
    slots[i] = slot;
    input.addEventListener("input", () => onType(i));
    input.addEventListener("focus", () => {
      if (slot.results.length) openList(i);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeList(i);
    });
  }
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".ac-field")) {
      for (let i = 0; i < PICK_COUNT; i++) closeList(i);
    }
  });
}

function onType(i) {
  const slot = slots[i];
  if (!slot) return;
  const val = slot.input.value.trim();
  if (picks[i] && val !== picks[i].name) {
    picks[i] = null;
    slot.meta.hidden = true;
    updateActions();
  }
  clearTimeout(slot.timer);
  if (val.length < 2) {
    if (slot.abort) {
      try { slot.abort.abort(); } catch (_) {}
      slot.abort = null;
    }
    slot.results = [];
    closeList(i);
    return;
  }
  // Debounce: wait until typing pauses (~sub-1s feel with fast API)
  slot.timer = setTimeout(() => searchSlot(i, val), 400);
}

async function searchSlot(i, q) {
  const slot = slots[i];
  if (!slot) return;
  slot.q = q;
  if (slot.abort) {
    try { slot.abort.abort(); } catch (_) {}
  }
  slot.abort = typeof AbortController !== "undefined" ? new AbortController() : null;
  try {
    const res = await fetch(`/api/celebrity-search.php?q=${encodeURIComponent(q)}`, {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
      signal: slot.abort ? slot.abort.signal : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (slot.q !== q) return;
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    slot.results = data.results || [];
    renderList(i);
  } catch (e) {
    if (e && e.name === "AbortError") return;
    if (slot.q !== q) return;
    slot.results = [];
    closeList(i);
    setMessage(e.message || String(e));
  }
}

function openList(i) {
  const slot = slots[i];
  if (!slot) return;
  slot.open = true;
  slot.list.hidden = false;
}

function closeList(i) {
  const slot = slots[i];
  if (!slot) return;
  slot.open = false;
  slot.list.hidden = true;
}

function renderList(i) {
  const slot = slots[i];
  if (!slot) return;
  const taken = takenSet();
  const chosen = new Set(picks.filter(Boolean).map((p) => p.wikidataId));
  slot.list.innerHTML = "";
  if (!slot.results.length) {
    slot.list.innerHTML = `<li class="ac-empty muted">Nič nenájdené (alebo vyfiltrované ako choré / nežijúce).</li>`;
    openList(i);
    return;
  }
  for (const r of slot.results) {
    const li = document.createElement("li");
    const occ = r.occupied || taken.has(r.wikidataId);
    const mine = chosen.has(r.wikidataId) && picks[i]?.wikidataId !== r.wikidataId;
    li.className = "ac-item" + (occ || mine ? " disabled" : "");
    const age = r.age != null ? `${r.age} rokov` : "vek neznámy";
    const badge = occ
      ? `<span class="badge-occ">už obsadené</span>`
      : mine
        ? `<span class="badge-occ">už v tipoch</span>`
        : "";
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
  if (!slot) return;
  slot.input.value = r.name;
  slot.meta.hidden = false;
  const age = r.age != null ? `${r.age} rokov` : "vek neznámy";
  slot.meta.textContent = `${age} · ${r.wikidataId}`;
  closeList(i);
  updateActions();
}

function syncFieldsFromPicks() {
  bindSlots();
  for (let i = 0; i < PICK_COUNT; i++) {
    const p = picks[i];
    const slot = slots[i];
    if (!slot) continue;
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
  setText(
    els.picksHint,
    locked
      ? "Tipy sú zamknuté."
      : settled
        ? "Súťaž uzavretá."
        : `Vybrané ${n}/${PICK_COUNT} — po zámku už nejde meniť.`
  );
  if (els.saveBtn) els.saveBtn.disabled = busy || locked || settled || n === 0;
  if (els.lockBtn) els.lockBtn.disabled = busy || locked || settled || n !== PICK_COUNT;
}

function setNickOpen(open) {
  nickOpen = !!open;
  setHidden(els.nickForm, !nickOpen);
  setHidden(els.nickToggle, nickOpen);
  if (nickOpen && els.nickInput && state?.me) {
    els.nickInput.value = state.me.name || "";
    els.nickInput.focus();
  }
}

function showLoggedInChrome(me) {
  setHidden(els.authGuest, true);
  setHidden(els.authUser, false);
  setHidden(els.appMain, false);
  setHidden(els.logoutWrap, false);
  setText(els.userName, me?.name || "");
  setText(els.userEmail, me?.email || "");
}

function showLoggedOutChrome() {
  setHidden(els.authGuest, false);
  setHidden(els.authUser, true);
  setHidden(els.appMain, true);
  setHidden(els.logoutWrap, true);
  nickOpen = false;
}

/** Apply auth payload immediately so UI switches even before full state reload. */
function applyAuthMe(me, opts = {}) {
  if (!me || !me.userId) return;
  if (!state) {
    state = {
      pickCount: PICK_COUNT,
      contest: {
        id: "contest-1",
        title: "Ktorá celebrita umrie prvá?",
        status: "open",
        winnerUserIds: [],
      },
      board: [],
      takenWikidataIds: [],
      me: null,
    };
  }
  state.me = {
    userId: me.userId,
    email: me.email || "",
    name: me.name || "",
    entry: me.entry ?? state.me?.entry ?? null,
  };
  if (opts.forceOpenContest) {
    state.contest = state.contest || {};
    if (state.contest.status !== "settled" || !state.contest.winnerWikidataId) {
      state.contest.status = "open";
    }
  }
  showLoggedInChrome(state.me);
  render();
}

function render() {
  if (!state) return;
  const me = state.me;
  const settled = state.contest?.status === "settled";

  setText(els.contestTitle, state.contest?.title || "Ktorá celebrita umrie prvá?");
  setText(els.contestPrize, state.contest?.prize || "fľaša ginu");

  if (settled) {
    const winners =
      (state.board || [])
        .filter((b) => (state.contest.winnerUserIds || []).includes(b.userId))
        .map((b) => b.name)
        .join(", ") || "—";
    const celeb = state.contest.winnerName || state.contest.winnerWikidataId || "?";
    setHidden(els.settled, false);
    setText(els.settledText, `Fľaša ginu putuje k: ${winners}. Prvá zo zamknutých tipov: ${celeb}.`);
  } else {
    setHidden(els.settled, true);
  }

  if (!me || !me.userId) {
    showLoggedOutChrome();
    const auth = state.auth || {};
    const googleOk = !!auth.googleConfigured;
    if (els.googleLoginBtn) {
      els.googleLoginBtn.hidden = !googleOk && !auth.allowDevLogin;
      if (!googleOk) {
        els.googleLoginBtn.removeAttribute("href");
        els.googleLoginBtn.classList.add("is-disabled");
        els.googleLoginBtn.setAttribute("aria-disabled", "true");
      }
    }
    if (els.authNote) {
      if (!googleOk) {
        els.authNote.hidden = false;
        els.authNote.textContent =
          "Google OAuth nie je nastavené (tipy-config.php). Bez Google je tipovačka nedostupná.";
      } else if (!els.authNote.dataset.fromQuery) {
        els.authNote.hidden = true;
      }
    }
    setHidden(els.devBox, !auth.allowDevLogin);
  } else {
    showLoggedInChrome(me);
    if (els.nickInput) {
      els.nickInput.disabled = busy;
      if (!nickOpen) els.nickInput.value = me.name || "";
    }
    if (els.nickBtn) els.nickBtn.disabled = busy;
    setNickOpen(nickOpen);
    bindSlots();
    syncFieldsFromPicks();
    updateActions();
  }

  if (!els.board) return;
  els.board.innerHTML = "";
  const rows = state.board || [];
  if (!rows.length) {
    els.board.innerHTML = `<p class="muted" style="text-align:center">Zatiaľ nikto netipol.</p>`;
  } else {
    for (const row of rows) {
      const item = document.createElement("div");
      item.className = "card board-item";
      let tipsHtml = "";
      if (row.picks && row.picks.length) {
        tipsHtml = row.picks
          .map((p) => {
            const age = p.age != null ? ` (${p.age})` : "";
            const dead = p.deathDate ? ` †${p.deathDate}` : "";
            return escapeHtml(p.name + age + dead);
          })
          .join(" · ");
      } else if (!row.locked) {
        tipsHtml = "tipy skryté do zámku";
      }
      // Locked others before my lock: only „zamknuté“, no celebrity names.
      item.innerHTML = `<div><strong>${escapeHtml(row.name)}</strong>
        <span class="muted"> · ${row.locked ? "zamknuté" : "odomknuté"}</span></div>
        ${tipsHtml ? `<div class="muted">${tipsHtml}</div>` : ""}`;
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
  if (!els.nickInput) return;
  busy = true;
  render();
  try {
    const data = await api("/api/nickname.php", {
      method: "POST",
      body: JSON.stringify({ name: els.nickInput.value }),
    });
    if (state?.me) state.me.name = data.user?.name || els.nickInput.value;
    nickOpen = false;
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
  nickOpen = false;
  setMessage(null);
  await reload();
}

async function devLogin() {
  busy = true;
  render();
  try {
    const data = await api("/api/auth-dev-login.php", {
      method: "POST",
      body: JSON.stringify({
        name: els.devName?.value || "Dev Tipér",
        email: els.devEmail?.value || "dev@tipy.local",
      }),
    });
    setMessage("Dev login OK.");
    applyAuthMe(data.me || {
      userId: data.user?.id,
      email: data.user?.email,
      name: data.user?.name,
      googleId: data.user?.googleId,
      entry: null,
    }, { forceOpenContest: true });
    await reload();
  } catch (err) {
    setMessage(err.message);
  } finally {
    busy = false;
    render();
  }
}

function consumeAuthQuery() {
  const params = new URLSearchParams(window.location.search);
  const err = params.get("authError");
  if (err) {
    setMessage(err);
    if (els.authNote) {
      els.authNote.hidden = false;
      els.authNote.textContent = err;
      els.authNote.dataset.fromQuery = "1";
    }
  }
  if (params.get("devLogin") === "1" && els.devBox) {
    els.devBox.hidden = false;
  }
  if (err || params.has("devLogin")) {
    params.delete("authError");
    params.delete("devLogin");
    const qs = params.toString();
    window.history.replaceState({}, "", qs ? `/?${qs}` : "/");
  }
}

function onReady(fn) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", fn);
  } else {
    fn();
  }
}

onReady(() => {
  bindSlots();
  consumeAuthQuery();
  els.nickForm?.addEventListener("submit", saveNick);
  els.nickToggle?.addEventListener("click", () => setNickOpen(true));
  els.nickCancel?.addEventListener("click", () => setNickOpen(false));
  els.logoutBtn?.addEventListener("click", logout);
  els.saveBtn?.addEventListener("click", savePicks);
  els.lockBtn?.addEventListener("click", lockPicks);
  els.devLoginBtn?.addEventListener("click", devLogin);
  els.googleLoginBtn?.addEventListener("click", (e) => {
    if (els.googleLoginBtn.classList.contains("is-disabled")) {
      e.preventDefault();
      setMessage("Google OAuth nie je nastavené v tipy-config.php.");
    }
  });
  reload().catch((e) => setMessage(e.message));
});
