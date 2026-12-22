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
  oddsHint: $("odds-hint"),
  saveBtn: $("save-btn"),
  lockBtn: $("lock-btn"),
  pickFields: $("pick-fields"),
  board: $("board"),
  userCredits: $("user-credits"),
  creditsValue: $("credits-value"),
  sugOverallForm: $("sug-overall-form"),
  sugContestForm: $("sug-contest-form"),
  sugOverallText: $("sug-overall-text"),
  sugContestText: $("sug-contest-text"),
  sugOverallList: $("sug-overall-list"),
  sugContestList: $("sug-contest-list"),
  adminSection: $("admin-section"),
  adminOddsForm: $("admin-odds-form"),
  adminUsers: $("admin-users"),
  lockStake: $("lock-stake"),
  adminSettleMode: $("admin-settle-mode"),
  adminSettleForm: $("admin-settle-form"),
  adminSettleWinner: $("admin-settle-winner"),
  adminPollBtn: $("admin-poll-btn"),
  adminTestMailBtn: $("admin-test-mail-btn"),
  adminSmtpNote: $("admin-smtp-note"),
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

function contestOdds() {
  const o = state?.contest?.odds;
  if (Array.isArray(o) && o.length) return o.map((x) => Number(x) || 2);
  return [2, 3.5, 5];
}

function lockStake() {
  return Number(state?.contest?.lockStake) > 0 ? Number(state.contest.lockStake) : PICK_COUNT;
}

function updateActions() {
  const me = state?.me;
  const locked = !!me?.entry?.locked;
  const settled = state?.contest?.status === "settled";
  const n = filledCount();
  const stake = lockStake();
  const credits = Number(me?.credits ?? 0);
  setText(
    els.picksHint,
    locked
      ? `Tipy sú zamknuté${me?.entry?.stake != null ? ` (stávka ${me.entry.stake} kr.)` : ""}.`
      : settled
        ? "Súťaž uzavretá."
        : `Vybrané ${n}/${PICK_COUNT} — zámok stojí ${stake} kreditov (máš ${credits}).`
  );
  const odds = contestOdds();
  for (let i = 0; i < PICK_COUNT; i++) {
    const el = $("kurz-" + i);
    if (el) el.textContent = odds[i] != null ? `· kurz ${odds[i]}` : "";
  }
  if (els.oddsHint) {
    els.oddsHint.textContent = locked
      ? "Kurzy boli zamknuté spolu s tipmi."
      : `Pri výhre tipu dostaneš (stávka/${PICK_COUNT}) × kurz. Stávka pri zámku: ${stake} kr.`;
  }
  if (els.saveBtn) els.saveBtn.disabled = busy || locked || settled || n === 0;
  if (els.lockBtn) {
    els.lockBtn.disabled = busy || locked || settled || n !== PICK_COUNT || credits < stake;
  }
}

function renderSuggestions() {
  const rows = state?.suggestions || [];
  const meId = state?.me?.userId || "";
  const contest = rows.filter((s) => s.scope === "new_contest" || s.scope === "contest");
  const overall = rows.filter((s) => s.scope !== "new_contest" && s.scope !== "contest");
  const paint = (el, list) => {
    if (!el) return;
    if (!list.length) {
      el.innerHTML = `<p class="muted">Zatiaľ žiadne návrhy.</p>`;
      return;
    }
    el.innerHTML = list
      .slice()
      .reverse()
      .map((s) => {
        const mine = meId && s.userId === meId;
        const actions = mine
          ? `<div class="sug-actions">
              <button type="button" class="linkish" data-sug-edit="${escapeHtml(s.id)}">Upraviť</button>
              <button type="button" class="linkish" data-sug-del="${escapeHtml(s.id)}">Zmazať</button>
            </div>`
          : "";
        return `<article class="sug-item" data-sug-id="${escapeHtml(s.id)}">
        <div class="sug-head"><strong>${escapeHtml(s.authorName || "Tipér")}</strong>
          <span class="muted"> · ${escapeHtml((s.createdAt || "").slice(0, 10))}</span>
          ${actions}</div>
        <p class="sug-text">${escapeHtml(s.text)}</p>
      </article>`;
      })
      .join("");
  };
  paint(els.sugOverallList, overall);
  paint(els.sugContestList, contest);
}

function renderAdmin() {
  const isAdmin = !!state?.me?.isAdmin;
  setHidden(els.adminSection, !isAdmin);
  if (!isAdmin) return;
  const odds = contestOdds();
  for (let i = 0; i < PICK_COUNT; i++) {
    const inp = $("odds-" + i);
    if (inp && document.activeElement !== inp) inp.value = String(odds[i] ?? 2);
  }
  if (els.lockStake && document.activeElement !== els.lockStake) {
    els.lockStake.value = String(lockStake());
  }
  if (!els.adminUsers) return;
  const users = state.adminUsers || [];
  if (!users.length) {
    els.adminUsers.innerHTML = `<p class="muted">Žiadni hráči.</p>`;
    return;
  }
  els.adminUsers.innerHTML = users
    .map(
      (u) => `<div class="admin-user card" data-uid="${escapeHtml(u.id)}">
      <div><strong>${escapeHtml(u.name || "?")}</strong>
        <span class="muted"> · ${escapeHtml(u.email || "")}</span>
        <div>Kredity: <strong class="admin-cr">${u.credits}</strong></div>
      </div>
      <div class="admin-user-actions">
        <button type="button" class="btn btn-outline btn-sm" data-delta="1">+1</button>
        <button type="button" class="btn btn-outline btn-sm" data-delta="5">+5</button>
        <button type="button" class="btn btn-outline btn-sm" data-delta="-1">−1</button>
        <button type="button" class="btn btn-outline btn-sm" data-delta="-5">−5</button>
      </div>
    </div>`
    )
    .join("");

  const mode = state.contest?.settleMode || "wikidata_auto";
  const lastPoll = state.contest?.lastPollAt || "ešte nebežal";
  if (els.adminSettleMode) {
    els.adminSettleMode.textContent =
      mode === "wikidata_auto"
        ? `Súťaž #1: auto Wikidata P570. Posledný poll: ${lastPoll}. Ďalšie súťaže = manuálne uzavretie nižšie.`
        : `Manuálne vyhodnotenie. Posledný poll: ${lastPoll}.`;
  }
  if (els.adminSettleWinner && document.activeElement !== els.adminSettleWinner) {
    const opts = state.lockedPickOptions || [];
    const cur = els.adminSettleWinner.value;
    els.adminSettleWinner.innerHTML =
      `<option value="">— vyber zamknutý tip —</option>` +
      opts
        .map(
          (p) =>
            `<option value="${escapeHtml(p.wikidataId)}">${escapeHtml(p.name)} (${escapeHtml(p.wikidataId)})</option>`
        )
        .join("");
    if (cur) els.adminSettleWinner.value = cur;
  }
  if (els.adminSmtpNote) {
    const smtp = state.smtp || {};
    els.adminSmtpNote.textContent = smtp.configured
      ? "SMTP OK — testovací mail pôjde na valachlubo@gmail.com."
      : "SMTP blocker: mail-config.php má username, ale chýba password (doplň cez FTP).";
  }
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
  if (els.userCredits) {
    els.userCredits.hidden = false;
    setText(els.creditsValue, String(me?.credits ?? 0));
  }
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

  renderSuggestions();
  renderAdmin();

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
            const kurz = p.odds != null ? ` @${p.odds}` : "";
            return escapeHtml(p.name + age + dead + kurz);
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
  const stake = lockStake();
  if (!confirm(`Naozaj zamknúť ${PICK_COUNT} tipy za ${stake} kreditov? Potom ich už nejde zmeniť.`)) return;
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

async function submitSuggestion(scope, textEl, btn) {
  const text = (textEl?.value || "").trim();
  if (!text) return;
  busy = true;
  if (btn) btn.disabled = true;
  try {
    await api("/api/suggestions.php", {
      method: "POST",
      body: JSON.stringify({
        scope,
        text,
      }),
    });
    if (textEl) textEl.value = "";
    setMessage("Návrh odoslaný. Ďakujeme!");
    await reload();
  } catch (e) {
    setMessage(e.message);
  } finally {
    busy = false;
    if (btn) btn.disabled = false;
    render();
  }
}

function beginEditSuggestion(id) {
  const article = document.querySelector(`.sug-item[data-sug-id="${CSS.escape(id)}"]`);
  if (!article || article.querySelector(".sug-edit-form")) return;
  const p = article.querySelector(".sug-text");
  const current = p?.textContent || "";
  const form = document.createElement("form");
  form.className = "sug-edit-form";
  form.innerHTML = `<textarea rows="3" maxlength="1000" required></textarea>
    <div class="sug-edit-actions">
      <button type="submit" class="btn btn-outline btn-sm">Uložiť</button>
      <button type="button" class="btn btn-outline btn-sm" data-cancel>Zrušiť</button>
    </div>`;
  const ta = form.querySelector("textarea");
  ta.value = current;
  if (p) p.hidden = true;
  article.appendChild(form);
  ta.focus();
  form.querySelector("[data-cancel]")?.addEventListener("click", () => {
    form.remove();
    if (p) p.hidden = false;
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (!text) return;
    busy = true;
    try {
      await api("/api/suggestions.php", {
        method: "PUT",
        body: JSON.stringify({ id, text }),
      });
      setMessage("Návrh upravený.");
      await reload();
    } catch (err) {
      setMessage(err.message);
    } finally {
      busy = false;
      render();
    }
  });
}

async function deleteSuggestion(id) {
  if (!confirm("Naozaj zmazať tento návrh?")) return;
  busy = true;
  render();
  try {
    await api("/api/suggestions.php", {
      method: "DELETE",
      body: JSON.stringify({ id }),
    });
    setMessage("Návrh zmazaný.");
    await reload();
  } catch (err) {
    setMessage(err.message);
  } finally {
    busy = false;
    render();
  }
}

function onSugListClick(e) {
  const editBtn = e.target.closest("[data-sug-edit]");
  if (editBtn) {
    beginEditSuggestion(editBtn.getAttribute("data-sug-edit"));
    return;
  }
  const delBtn = e.target.closest("[data-sug-del]");
  if (delBtn) {
    deleteSuggestion(delBtn.getAttribute("data-sug-del"));
  }
}

async function saveOdds(e) {
  e.preventDefault();
  const odds = [0, 1, 2].map((i) => Number($("odds-" + i)?.value));
  const stake = Number(els.lockStake?.value);
  busy = true;
  render();
  try {
    await api("/api/admin-odds.php", {
      method: "POST",
      body: JSON.stringify({ odds, lockStake: stake }),
    });
    setMessage("Kurzy uložené.");
    await reload();
  } catch (err) {
    setMessage(err.message);
  } finally {
    busy = false;
    render();
  }
}

async function adjustCredits(userId, delta) {
  busy = true;
  render();
  try {
    await api("/api/admin-credits.php", {
      method: "POST",
      body: JSON.stringify({ userId, delta }),
    });
    setMessage(delta > 0 ? `+${delta} kreditov.` : `${delta} kreditov.`);
    await reload();
  } catch (err) {
    setMessage(err.message);
  } finally {
    busy = false;
    render();
  }
}

async function adminPollDeaths() {
  busy = true;
  render();
  try {
    const data = await api("/api/admin-poll-deaths.php", { method: "POST", body: "{}" });
    const n = (data.poll?.newlyDead || []).length;
    const r = (data.poll?.refreshed || []).length;
    setMessage(`Wikidata poll: checked ${data.poll?.checked ?? 0}, new ${n}, refreshed ${r}.`);
    await reload();
  } catch (err) {
    setMessage(err.message);
  } finally {
    busy = false;
    render();
  }
}

async function adminManualSettle(e) {
  e.preventDefault();
  const wid = els.adminSettleWinner?.value || "";
  if (!wid) return;
  if (!confirm("Naozaj uzavrieť súťaž s týmto tipom ako víťazom?")) return;
  busy = true;
  render();
  try {
    await api("/api/admin-settle.php", {
      method: "POST",
      body: JSON.stringify({ winnerWikidataId: wid }),
    });
    setMessage("Súťaž uzavretá.");
    await reload();
  } catch (err) {
    setMessage(err.message);
  } finally {
    busy = false;
    render();
  }
}

async function adminSendTestMail() {
  busy = true;
  render();
  try {
    const data = await api("/api/admin-send-test-mail.php", {
      method: "POST",
      body: JSON.stringify({ to: "valachlubo@gmail.com" }),
    });
    if (data.ok) {
      setMessage(`Testovací e-mail odoslaný na ${data.to}.`);
    } else {
      setMessage(data.error || "SMTP zlyhal.");
    }
  } catch (err) {
    setMessage(err.message);
  } finally {
    busy = false;
    render();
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
  els.sugOverallForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    submitSuggestion("overall", els.sugOverallText, $("sug-overall-btn"));
  });
  els.sugContestForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    submitSuggestion("new_contest", els.sugContestText, $("sug-contest-btn"));
  });
  els.sugOverallList?.addEventListener("click", onSugListClick);
  els.sugContestList?.addEventListener("click", onSugListClick);
  els.adminOddsForm?.addEventListener("submit", saveOdds);
  els.adminSettleForm?.addEventListener("submit", adminManualSettle);
  els.adminPollBtn?.addEventListener("click", adminPollDeaths);
  els.adminTestMailBtn?.addEventListener("click", adminSendTestMail);
  els.adminUsers?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-delta]");
    if (!btn) return;
    const wrap = btn.closest("[data-uid]");
    if (!wrap) return;
    adjustCredits(wrap.getAttribute("data-uid"), Number(btn.getAttribute("data-delta")));
  });
  els.googleLoginBtn?.addEventListener("click", (e) => {
    if (els.googleLoginBtn.classList.contains("is-disabled")) {
      e.preventDefault();
      setMessage("Google OAuth nie je nastavené v tipy-config.php.");
    }
  });
  reload().catch((e) => setMessage(e.message));
});
