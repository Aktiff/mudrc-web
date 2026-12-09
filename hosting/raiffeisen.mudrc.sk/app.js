(() => {
  const STORAGE_KEY = "raiffeisen.mudrc.sk.v1";
  const AUTH_KEY = "raiffeisen.mudrc.sk.auth";
  const EXPECTED_ACCOUNT = "1596321";
  const EXPECTED_PASSWORD = "42537586";

  const loginGate = document.getElementById("login-gate");
  const appShell = document.getElementById("app-shell");
  const loginForm = document.getElementById("login-form");
  const loginError = document.getElementById("login-error");

  const isAuthed = () => {
    try {
      return localStorage.getItem(AUTH_KEY) === "1" || sessionStorage.getItem(AUTH_KEY) === "1";
    } catch {
      return false;
    }
  };

  const setAuthed = (value) => {
    try {
      if (value) {
        localStorage.setItem(AUTH_KEY, "1");
        sessionStorage.setItem(AUTH_KEY, "1");
      } else {
        localStorage.removeItem(AUTH_KEY);
        sessionStorage.removeItem(AUTH_KEY);
      }
    } catch {
      /* ignore storage failures */
    }
  };

  const showLoginError = (msg) => {
    if (!loginError) return;
    loginError.hidden = !msg;
    loginError.textContent = msg || "";
  };

  const viewOverview = document.getElementById("view-overview");
  const viewSettings = document.getElementById("nastavenia");
  const OVERVIEW_HASHES = new Set(["", "#", "#prehľad", "#ucty", "#prevody", "#pohyby"]);

  const setNavActive = (hash) => {
    const nav = document.querySelector(".topbar__nav");
    if (!nav) return;
    const normalized = !hash || hash === "#" ? "#prehľad" : hash;
    nav.querySelectorAll("a[href^='#']").forEach((a) => {
      const href = a.getAttribute("href") || "";
      const active = href === normalized;
      a.classList.toggle("is-active", active);
      if (active) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  };

  const applyRoute = (opts = {}) => {
    const { scroll = true, replace = false } = opts;
    let hash = window.location.hash || "#prehľad";
    if (!OVERVIEW_HASHES.has(hash) && hash !== "#nastavenia") {
      hash = "#prehľad";
      if (replace) {
        history.replaceState(null, "", window.location.pathname + window.location.search + hash);
      }
    }
    const settings = hash === "#nastavenia";
    if (viewOverview) viewOverview.hidden = settings;
    if (viewSettings) viewSettings.hidden = !settings;
    setNavActive(hash);
    if (!scroll) return;
    if (settings) {
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    const id = decodeURIComponent(hash.replace(/^#/, "")) || "prehľad";
    const panel = document.getElementById(id) || document.getElementById("prehľad");
    if (panel && typeof panel.scrollIntoView === "function") {
      panel.scrollIntoView({ block: "start" });
    }
  };

  const goToOverview = () => {
    const target = "#prehľad";
    if (window.location.hash !== target) {
      history.replaceState(null, "", window.location.pathname + window.location.search + target);
    }
    applyRoute({ scroll: true, replace: true });
  };

  const showApp = () => {
    if (loginGate) loginGate.hidden = true;
    if (appShell) appShell.hidden = false;
    if (window.location.hash === "#nastavenia") {
      applyRoute({ scroll: true });
      return;
    }
    goToOverview();
  };

  window.addEventListener("hashchange", () => applyRoute({ scroll: true }));

  const showLogin = () => {
    if (appShell) appShell.hidden = true;
    if (loginGate) loginGate.hidden = false;
    showLoginError("");
    if (loginForm) {
      loginForm.reset();
      const accountInput = loginForm.elements.namedItem("account");
      if (accountInput && typeof accountInput.focus === "function") {
        accountInput.focus();
      }
    }
  };

  const logout = () => {
    setAuthed(false);
    showLogin();
    if (window.location.hash) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  };

  let appReady = false;
  let bootApp = () => {};

  if (loginForm) {
    loginForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(loginForm);
      const account = String(fd.get("account") || "").trim();
      const password = String(fd.get("password") || "");
      if (account === EXPECTED_ACCOUNT && password === EXPECTED_PASSWORD) {
        setAuthed(true);
        showLoginError("");
        showApp();
        if (!appReady) bootApp();
        return;
      }
      showLoginError("Nespr\u00e1vne \u010d\u00edslo \u00fa\u010dtu alebo heslo.");
    });
  }

  document.getElementById("logout-btn-header")?.addEventListener("click", logout);
  document.getElementById("logout-btn-settings")?.addEventListener("click", logout);

  if (!isAuthed()) {
    showLogin();
  } else {
    showApp();
  }

  bootApp = () => {
    if (appReady) return;
    appReady = true;

  // Stable seed IDs — also used to merge into existing localStorage without duplicates.
  const SEED_ACCOUNT_ID = "seed-account-bezny";
  const SEED_TRANSACTIONS = [
    {
      id: "seed-tx-2026-12-09-43540",
      description: "Príjem",
      amount: 435.4,
      date: "2026-12-09",
      category: "Príjem",
      accountId: SEED_ACCOUNT_ID,
    },
    {
      id: "seed-tx-2026-12-09-54850",
      description: "Príjem",
      amount: 548.5,
      date: "2026-12-09",
      category: "Príjem",
      accountId: SEED_ACCOUNT_ID,
    },
  ];
  const SEED_INCOME_TOTAL = SEED_TRANSACTIONS.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

  const seedAccount = (balance = SEED_INCOME_TOTAL) => ({
    id: SEED_ACCOUNT_ID,
    name: "Bežný účet",
    type: "bezny",
    iban: "",
    balance: Number(balance) || 0,
  });

  const defaultState = () => ({
    settings: {
      displayName: "Zita Koprlová",
      holderName: "Zita Koprlová",
      iban: "",
      bankLabel: "Raiffeisen Bank",
      currency: "EUR",
      note: "",
    },
    accounts: [seedAccount(SEED_INCOME_TOTAL)],
    standingOrders: [],
    transactions: SEED_TRANSACTIONS.map((t) => ({ ...t })),
    cards: [],
  });

  const uid = () =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  const money = (value, currency = "EUR") => {
    const n = Number(value) || 0;
    try {
      return new Intl.NumberFormat("sk-SK", {
        style: "currency",
        currency,
        maximumFractionDigits: 2,
      }).format(n);
    } catch {
      return `${n.toFixed(2)} ${currency}`;
    }
  };

  const dateSk = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString("sk-SK");
  };

  /** Merge missing seed príjmy into persisted state; bump account balance only for newly inserted rows. */
  const applySeedMigrations = (incoming) => {
    const next = {
      ...incoming,
      accounts: Array.isArray(incoming.accounts) ? [...incoming.accounts] : [],
      transactions: Array.isArray(incoming.transactions) ? [...incoming.transactions] : [],
    };
    const existingIds = new Set(next.transactions.map((t) => t.id));
    const missing = SEED_TRANSACTIONS.filter((t) => !existingIds.has(t.id));
    if (!missing.length) return { state: next, changed: false };

    let target =
      next.accounts.find((a) => a.id === SEED_ACCOUNT_ID) ||
      next.accounts.find((a) => a.type !== "sporenie") ||
      next.accounts[0];

    if (!target) {
      target = seedAccount(0);
      next.accounts = [target];
    }

    const bump = missing.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
    next.accounts = next.accounts.map((a) =>
      a.id === target.id
        ? { ...a, balance: Math.round(((Number(a.balance) || 0) + bump) * 100) / 100 }
        : a
    );

    next.transactions = [
      ...missing.map((t) => ({ ...t, accountId: target.id })),
      ...next.transactions,
    ];
    return { state: next, changed: true };
  };

  const load = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { state: defaultState(), seeded: true };
      const parsed = JSON.parse(raw);
      const base = {
        ...defaultState(),
        ...parsed,
        settings: { ...defaultState().settings, ...(parsed.settings || {}) },
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        standingOrders: Array.isArray(parsed.standingOrders) ? parsed.standingOrders : [],
        // Existing localStorage rows win; seed merge below only fills missing stable IDs.
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
        cards: Array.isArray(parsed.cards) ? parsed.cards : [],
      };
      const migrated = applySeedMigrations(base);
      return { state: migrated.state, seeded: migrated.changed };
    } catch {
      return { state: defaultState(), seeded: true };
    }
  };

  const loaded = load();
  let state = loaded.state;

  const save = () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  };

  // Fresh install or newly merged seed príjmy → persist so Pohyby survive reload.
  if (loaded.seeded) save();

  const els = {
    summary: document.getElementById("summary-grid"),
    accounts: document.getElementById("accounts-list"),
    standing: document.getElementById("standing-list"),
    txs: document.getElementById("tx-list"),
    cards: document.getElementById("cards-list"),
    manageAccounts: document.getElementById("manage-accounts"),
    manageStanding: document.getElementById("manage-standing"),
    manageTx: document.getElementById("manage-tx"),
    manageCards: document.getElementById("manage-cards"),
    settingsForm: document.getElementById("settings-form"),
    settingsStatus: document.getElementById("settings-status"),
    exportBtn: document.getElementById("export-btn"),
    importBtn: document.getElementById("import-btn"),
    importFile: document.getElementById("import-file"),
    resetBtn: document.getElementById("reset-btn"),
    dialog: document.getElementById("editor"),
    editorForm: document.getElementById("editor-form"),
    editorTitle: document.getElementById("editor-title"),
    editorFields: document.getElementById("editor-fields"),
  };

  let editorCtx = null;

  const setStatus = (msg, isError = false) => {
    els.settingsStatus.textContent = msg;
    els.settingsStatus.classList.toggle("is-error", isError);
  };

  const fillSettingsForm = () => {
    const f = els.settingsForm;
    f.displayName.value = state.settings.displayName || "";
    f.holderName.value = state.settings.holderName || "";
    f.iban.value = state.settings.iban || "";
    f.bankLabel.value = state.settings.bankLabel || "";
    f.currency.value = state.settings.currency || "EUR";
    f.note.value = state.settings.note || "";
  };

  const renderTitle = () => {
    const s = state.settings;
    document.title = `Raiffeisen · ${s.displayName || "Prehľad účtu"}`;
  };

  const totalBalance = () =>
    state.accounts.reduce((sum, a) => sum + (Number(a.balance) || 0), 0);

  const monthlyStanding = () =>
    state.standingOrders
      .filter((o) => o.active !== false)
      .reduce((sum, o) => {
        const amount = Number(o.amount) || 0;
        if (o.frequency === "tyzdenne") return sum + amount * 4.333;
        if (o.frequency === "stvrtrocne") return sum + amount / 3;
        if (o.frequency === "rocne") return sum + amount / 12;
        return sum + amount;
      }, 0);

  const renderSummary = () => {
    const cur = state.settings.currency || "EUR";
    const latest = [...state.transactions].sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    const items = [
      { label: "Súčet zostatkov", value: money(totalBalance(), cur) },
      { label: "Účty", value: String(state.accounts.length) },
      { label: "Trvalé prevody / mes.", value: money(monthlyStanding(), cur) },
      {
        label: "Posledný pohyb",
        value: latest ? `${dateSk(latest.date)} · ${money(latest.amount, cur)}` : "—",
      },
    ];
    els.summary.innerHTML = items
      .map(
        (item) => `
      <article class="stat">
        <p class="stat__label">${escapeHtml(item.label)}</p>
        <p class="stat__value">${escapeHtml(item.value)}</p>
      </article>`
      )
      .join("");
  };

  const emptyHtml = (text) => `<div class="empty">${escapeHtml(text)}</div>`;

  const actionsHtml = (kind, id) => `
    <div class="row__actions">
      <button type="button" class="btn btn--ghost btn--small" data-edit="${kind}" data-id="${id}">Upraviť</button>
      <button type="button" class="btn btn--danger btn--small" data-del="${kind}" data-id="${id}">Zmazať</button>
    </div>`;

  const freqLabel = (f) =>
    ({
      mesacne: "mesačne",
      tyzdenne: "týždenne",
      stvrtrocne: "štvrťročne",
      rocne: "ročne",
    })[f] || "mesačne";

  const accountRowHtml = (a, cur, editable) => {
    const typeLabel = a.type === "sporenie" ? "Sporenie" : "Bežný účet";
    return `
      <article class="row${editable ? " row--manage" : ""}">
        <div>
          <p class="row__title">${escapeHtml(a.name || "Účet")}</p>
          <p class="row__sub">${escapeHtml(typeLabel)}${a.iban ? ` · ${escapeHtml(a.iban)}` : ""}</p>
        </div>
        <p class="row__amount">${escapeHtml(money(a.balance, cur))}</p>
        ${editable ? actionsHtml("account", a.id) : ""}
      </article>`;
  };

  const standingRowHtml = (o, cur, editable) => {
    const status = o.active === false ? "neaktívny" : "aktívny";
    return `
      <article class="row${editable ? " row--manage" : ""}">
        <div>
          <p class="row__title">${escapeHtml(o.name || "Prevod")}</p>
          <p class="row__sub">${escapeHtml(freqLabel(o.frequency))} · ďalší ${escapeHtml(dateSk(o.nextDate))} · ${escapeHtml(status)}${o.toAccount ? ` · ${escapeHtml(o.toAccount)}` : ""}</p>
        </div>
        <p class="row__amount is-out">${escapeHtml(money(o.amount, cur))}</p>
        ${editable ? actionsHtml("standing", o.id) : ""}
      </article>`;
  };

  const txRowHtml = (t, cur, editable) => {
    const amount = Number(t.amount) || 0;
    const cls = amount >= 0 ? "is-in" : "is-out";
    const account = state.accounts.find((a) => a.id === t.accountId);
    return `
      <article class="row${editable ? " row--manage" : ""}">
        <div>
          <p class="row__title">${escapeHtml(t.description || "Pohyb")}</p>
          <p class="row__sub">${escapeHtml(dateSk(t.date))}${t.category ? ` · ${escapeHtml(t.category)}` : ""}${account ? ` · ${escapeHtml(account.name)}` : ""}</p>
        </div>
        <p class="row__amount ${cls}">${escapeHtml(money(amount, cur))}</p>
        ${editable ? actionsHtml("tx", t.id) : ""}
      </article>`;
  };

  const cardHtml = (c, editable) => {
    const type = c.type === "credit" ? "Kreditná" : "Debetná";
    const status = c.status === "blocked" ? "Blokovaná" : "Aktívna";
    const last4 = (c.last4 || "••••").toString().slice(-4).padStart(4, "•");
    return `
      <article class="pay-card">
        <p class="pay-card__label">${escapeHtml(c.label || "Karta")}</p>
        <p class="pay-card__digits">•••• •••• •••• ${escapeHtml(last4)}</p>
        <div class="pay-card__meta">
          <span>${escapeHtml(type)}</span>
          <span>${escapeHtml(c.expiry || "—")}</span>
          <span>${escapeHtml(status)}</span>
        </div>
        ${
          editable
            ? `<div class="pay-card__actions">
          <button type="button" class="btn btn--ghost btn--small" data-edit="card" data-id="${c.id}">Upraviť</button>
          <button type="button" class="btn btn--danger btn--small" data-del="card" data-id="${c.id}">Zmazať</button>
        </div>`
            : ""
        }
      </article>`;
  };

  const renderAccounts = () => {
    const cur = state.settings.currency || "EUR";
    if (!state.accounts.length) {
      els.accounts.innerHTML = emptyHtml("Zatiaľ žiadne účty.");
      if (els.manageAccounts) {
        els.manageAccounts.innerHTML = emptyHtml("Žiadne účty. Použite Pridať účet.");
      }
      return;
    }
    els.accounts.innerHTML = state.accounts.map((a) => accountRowHtml(a, cur, false)).join("");
    if (els.manageAccounts) {
      els.manageAccounts.innerHTML = state.accounts.map((a) => accountRowHtml(a, cur, true)).join("");
    }
  };

  const renderStanding = () => {
    const cur = state.settings.currency || "EUR";
    if (!state.standingOrders.length) {
      els.standing.innerHTML = emptyHtml("Žiadne trvalé prevody.");
      if (els.manageStanding) {
        els.manageStanding.innerHTML = emptyHtml("Žiadne prevody. Pridajte nájom, sporenie alebo inkaso.");
      }
      return;
    }
    els.standing.innerHTML = state.standingOrders.map((o) => standingRowHtml(o, cur, false)).join("");
    if (els.manageStanding) {
      els.manageStanding.innerHTML = state.standingOrders.map((o) => standingRowHtml(o, cur, true)).join("");
    }
  };

  const renderTx = () => {
    const cur = state.settings.currency || "EUR";
    if (!state.transactions.length) {
      els.txs.innerHTML = emptyHtml("Žiadne pohyby.");
      if (els.manageTx) {
        els.manageTx.innerHTML = emptyHtml("Žiadne pohyby na správu.");
      }
      return;
    }
    const sorted = [...state.transactions].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    els.txs.innerHTML = sorted.map((t) => txRowHtml(t, cur, false)).join("");
    if (els.manageTx) {
      els.manageTx.innerHTML = sorted.map((t) => txRowHtml(t, cur, true)).join("");
    }
  };

  const renderAll = () => {
    renderTitle();
    renderSummary();
    renderAccounts();
    renderStanding();
    renderTx();
    fillSettingsForm();
  };

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const field = (label, html) =>
    `<label><span>${escapeHtml(label)}</span>${html}</label>`;

  const accountOptions = (selected) =>
    `<option value="">—</option>` +
    state.accounts
      .map(
        (a) =>
          `<option value="${escapeHtml(a.id)}" ${a.id === selected ? "selected" : ""}>${escapeHtml(a.name)}</option>`
      )
      .join("");

  const schemas = {
    account: {
      title: "Účet",
      fields: (item = {}) =>
        [
          field("Názov", `<input name="name" required maxlength="80" value="${escapeHtml(item.name || "")}" />`),
          field(
            "Typ",
            `<select name="type">
              <option value="bezny" ${item.type !== "sporenie" ? "selected" : ""}>Bežný</option>
              <option value="sporenie" ${item.type === "sporenie" ? "selected" : ""}>Sporenie</option>
            </select>`
          ),
          field("IBAN", `<input name="iban" maxlength="34" value="${escapeHtml(item.iban || "")}" />`),
          field(
            "Zostatok",
            `<input name="balance" type="number" step="0.01" value="${escapeHtml(item.balance ?? 0)}" />`
          ),
        ].join(""),
      parse: (fd) => ({
        name: String(fd.get("name") || "").trim(),
        type: fd.get("type") === "sporenie" ? "sporenie" : "bezny",
        iban: String(fd.get("iban") || "").trim(),
        balance: Number(fd.get("balance")) || 0,
      }),
    },
    standing: {
      title: "Trvalý prevod",
      fields: (item = {}) =>
        [
          field("Názov", `<input name="name" required maxlength="80" value="${escapeHtml(item.name || "")}" />`),
          field(
            "Suma",
            `<input name="amount" type="number" step="0.01" min="0" required value="${escapeHtml(item.amount ?? "")}" />`
          ),
          field(
            "Frekvencia",
            `<select name="frequency">
              ${["mesacne", "tyzdenne", "stvrtrocne", "rocne"]
                .map(
                  (f) =>
                    `<option value="${f}" ${item.frequency === f || (!item.frequency && f === "mesacne") ? "selected" : ""}>${freqLabel(f)}</option>`
                )
                .join("")}
            </select>`
          ),
          field(
            "Ďalší dátum",
            `<input name="nextDate" type="date" value="${escapeHtml(item.nextDate || "")}" />`
          ),
          field(
            "Cieľ / IBAN / poznámka",
            `<input name="toAccount" maxlength="120" value="${escapeHtml(item.toAccount || "")}" />`
          ),
          field(
            "Stav",
            `<select name="active">
              <option value="1" ${item.active !== false ? "selected" : ""}>Aktívny</option>
              <option value="0" ${item.active === false ? "selected" : ""}>Neaktívny</option>
            </select>`
          ),
        ].join(""),
      parse: (fd) => ({
        name: String(fd.get("name") || "").trim(),
        amount: Number(fd.get("amount")) || 0,
        frequency: String(fd.get("frequency") || "mesacne"),
        nextDate: String(fd.get("nextDate") || ""),
        toAccount: String(fd.get("toAccount") || "").trim(),
        active: fd.get("active") !== "0",
      }),
    },
    tx: {
      title: "Pohyb",
      fields: (item = {}) =>
        [
          field(
            "Popis",
            `<input name="description" required maxlength="120" value="${escapeHtml(item.description || "")}" />`
          ),
          field(
            "Suma (+ príjem / − výdavok)",
            `<input name="amount" type="number" step="0.01" required value="${escapeHtml(item.amount ?? "")}" />`
          ),
          field(
            "Dátum",
            `<input name="date" type="date" required value="${escapeHtml(item.date || new Date().toISOString().slice(0, 10))}" />`
          ),
          field(
            "Kategória",
            `<input name="category" maxlength="60" value="${escapeHtml(item.category || "")}" placeholder="napr. potraviny" />`
          ),
          field("Účet", `<select name="accountId">${accountOptions(item.accountId)}</select>`),
        ].join(""),
      parse: (fd) => ({
        description: String(fd.get("description") || "").trim(),
        amount: Number(fd.get("amount")) || 0,
        date: String(fd.get("date") || ""),
        category: String(fd.get("category") || "").trim(),
        accountId: String(fd.get("accountId") || ""),
      }),
    },
    card: {
      title: "Platobná karta",
      fields: (item = {}) =>
        [
          field("Názov karty", `<input name="label" required maxlength="60" value="${escapeHtml(item.label || "")}" />`),
          field(
            "Posledné 4 číslice",
            `<input name="last4" maxlength="4" pattern="[0-9]{0,4}" value="${escapeHtml(item.last4 || "")}" />`
          ),
          field(
            "Platnosť (MM/RR)",
            `<input name="expiry" maxlength="5" placeholder="12/28" value="${escapeHtml(item.expiry || "")}" />`
          ),
          field(
            "Typ",
            `<select name="type">
              <option value="debit" ${item.type !== "credit" ? "selected" : ""}>Debetná</option>
              <option value="credit" ${item.type === "credit" ? "selected" : ""}>Kreditná</option>
            </select>`
          ),
          field(
            "Stav",
            `<select name="status">
              <option value="active" ${item.status !== "blocked" ? "selected" : ""}>Aktívna</option>
              <option value="blocked" ${item.status === "blocked" ? "selected" : ""}>Blokovaná</option>
            </select>`
          ),
        ].join(""),
      parse: (fd) => ({
        label: String(fd.get("label") || "").trim(),
        last4: String(fd.get("last4") || "").replace(/\D/g, "").slice(-4),
        expiry: String(fd.get("expiry") || "").trim(),
        type: fd.get("type") === "credit" ? "credit" : "debit",
        status: fd.get("status") === "blocked" ? "blocked" : "active",
      }),
    },
  };

  const collectionKey = {
    account: "accounts",
    standing: "standingOrders",
    tx: "transactions",
    card: "cards",
  };

  const openEditor = (kind, id = null) => {
    const schema = schemas[kind];
    if (!schema) return;
    const list = state[collectionKey[kind]];
    const item = id ? list.find((x) => x.id === id) : null;
    editorCtx = { kind, id };
    els.editorTitle.textContent = item ? `Upraviť: ${schema.title}` : `Pridať: ${schema.title}`;
    els.editorFields.innerHTML = schema.fields(item || {});
    if (typeof els.dialog.showModal === "function") {
      els.dialog.showModal();
    } else {
      els.dialog.setAttribute("open", "");
    }
  };

  const closeEditor = () => {
    if (typeof els.dialog.close === "function") els.dialog.close();
    else els.dialog.removeAttribute("open");
    editorCtx = null;
  };

  const cancelEditor = (e) => {
    if (e) e.preventDefault();
    closeEditor();
  };

  document.querySelectorAll("[data-open]").forEach((btn) => {
    btn.addEventListener("click", () => openEditor(btn.getAttribute("data-open")));
  });

  document.body.addEventListener("click", (e) => {
    const edit = e.target.closest("[data-edit]");
    if (edit) {
      openEditor(edit.getAttribute("data-edit"), edit.getAttribute("data-id"));
      return;
    }
    const del = e.target.closest("[data-del]");
    if (del) {
      const kind = del.getAttribute("data-del");
      const id = del.getAttribute("data-id");
      const key = collectionKey[kind];
      if (!key) return;
      if (!confirm("Naozaj zmazať tento záznam?")) return;
      state[key] = state[key].filter((x) => x.id !== id);
      save();
      renderAll();
    }
  });

  const cancelBtn = document.getElementById("editor-cancel");
  if (cancelBtn) {
    cancelBtn.addEventListener("click", cancelEditor);
  }

  // Backdrop / overlay click closes without validating required fields.
  els.dialog.addEventListener("click", (e) => {
    if (e.target === els.dialog) cancelEditor(e);
  });

  // Escape (dialog cancel) and native close: clear editor context.
  els.dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    closeEditor();
  });
  els.dialog.addEventListener("close", () => {
    editorCtx = null;
  });

  els.editorForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!editorCtx) {
      closeEditor();
      return;
    }
    const schema = schemas[editorCtx.kind];
    const key = collectionKey[editorCtx.kind];
    const parsed = schema.parse(new FormData(els.editorForm));
    if (editorCtx.id) {
      state[key] = state[key].map((item) =>
        item.id === editorCtx.id ? { ...item, ...parsed } : item
      );
    } else {
      state[key] = [...state[key], { id: uid(), ...parsed }];
    }
    save();
    renderAll();
    closeEditor();
  });

  els.settingsForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(els.settingsForm);
    state.settings = {
      displayName: String(fd.get("displayName") || "").trim() || "Zita Koprlová",
      holderName: String(fd.get("holderName") || "").trim(),
      iban: String(fd.get("iban") || "").trim(),
      bankLabel: String(fd.get("bankLabel") || "").trim(),
      currency: String(fd.get("currency") || "EUR"),
      note: String(fd.get("note") || "").trim(),
    };
    save();
    renderAll();
    setStatus("Nastavenia uložené.");
  });

  els.exportBtn.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `raiffeisen-prehľad-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus("Export stiahnutý.");
  });

  els.importBtn.addEventListener("click", () => els.importFile.click());

  els.importFile.addEventListener("change", async () => {
    const file = els.importFile.files && els.importFile.files[0];
    els.importFile.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      state = {
        ...defaultState(),
        ...parsed,
        settings: { ...defaultState().settings, ...(parsed.settings || {}) },
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        standingOrders: Array.isArray(parsed.standingOrders) ? parsed.standingOrders : [],
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
        cards: Array.isArray(parsed.cards) ? parsed.cards : [],
      };
      save();
      renderAll();
      setStatus("Import dokončený.");
    } catch {
      setStatus("Import zlyhal — neplatný JSON.", true);
    }
  });

  els.resetBtn.addEventListener("click", () => {
    if (!confirm("Vymazať všetky lokálne údaje tohto prehľadu?")) return;
    state = defaultState();
    save();
    renderAll();
    setStatus("Údaje vymazané.", true);
  });

  renderAll();
  };

  if (isAuthed()) bootApp();
})();
