"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { TIPY_PICK_COUNT } from "@/lib/tipy-config";

type Celebrity = {
  id: string;
  name: string;
  note: string | null;
  imageUrl: string | null;
  alive: boolean;
  deathDate: string | null;
  hasWikidata: boolean;
};

type BoardRow = {
  userId: string;
  name: string;
  email: string | null;
  picture: string | null;
  locked: boolean;
  lockedAt: string | null;
  celebrityIds: string[];
  pickCount: number;
};

type Contest = {
  status: "open" | "settled";
  winnerCelebrityId?: string | null;
  winnerUserIds: string[];
  settledAt?: string | null;
  announcementSentAt?: string | null;
  lastPollAt?: string | null;
};

type StatePayload = {
  pickCount: number;
  contest: Contest;
  celebrities: Celebrity[];
  me: null | {
    userId: string;
    email: string;
    name: string;
    picture?: string | null;
    entry: null | {
      celebrityIds: string[];
      locked: boolean;
      lockedAt?: string | null;
    };
  };
  board: BoardRow[];
  auth: { googleConfigured: boolean; allowDevLogin: boolean; sessionSecretSet: boolean };
  smtp: { configured: boolean; host: string; from: string | null };
};

export default function TipyApp({
  basePath,
  authError,
  preferDevLogin,
}: {
  basePath: "" | "/tipy";
  authError?: string | null;
  preferDevLogin?: boolean;
}) {
  const [state, setState] = useState<StatePayload | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(authError || null);
  const [devName, setDevName] = useState("Dev Tipér");
  const [devEmail, setDevEmail] = useState("dev@tipy.local");

  const api = useCallback((path: string) => `/api/tipy${path}`, []);

  const reload = useCallback(async () => {
    const res = await fetch(api("/state"), { cache: "no-store" });
    const data = (await res.json()) as StatePayload;
    setState(data);
    if (data.me?.entry?.celebrityIds?.length) {
      setSelected(data.me.entry.celebrityIds.slice(0, TIPY_PICK_COUNT));
    }
  }, [api]);

  useEffect(() => {
    reload().catch((e) => setMessage(e instanceof Error ? e.message : "Načítanie zlyhalo"));
  }, [reload]);

  const celebById = useMemo(() => {
    const map = new Map<string, Celebrity>();
    for (const c of state?.celebrities ?? []) map.set(c.id, c);
    return map;
  }, [state]);

  const locked = !!state?.me?.entry?.locked;
  const settled = state?.contest.status === "settled";

  function toggle(id: string) {
    if (locked || settled || busy) return;
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= TIPY_PICK_COUNT) return prev;
      return [...prev, id];
    });
  }

  async function savePicks() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(api("/picks"), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ celebrityIds: selected }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Uloženie zlyhalo");
      setMessage("Tipy uložené (ešte nie sú zamknuté).");
      await reload();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Chyba");
    } finally {
      setBusy(false);
    }
  }

  async function lockPicks() {
    if (
      !window.confirm(
        `Naozaj zamknúť ${TIPY_PICK_COUNT} tipy? Potom ich už nejde zmeniť.`
      )
    ) {
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      if (selected.length === TIPY_PICK_COUNT) {
        const saveRes = await fetch(api("/picks"), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ celebrityIds: selected }),
        });
        const saveData = await saveRes.json();
        if (!saveRes.ok) throw new Error(saveData.error || "Uloženie zlyhalo");
      }
      const res = await fetch(api("/lock"), { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Zámok zlyhal");
      setMessage("Zamknuté. Držime palce (a gin v chlade).");
      await reload();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Chyba");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch(api("/auth/logout"), { method: "POST" });
    setSelected([]);
    await reload();
  }

  async function devLogin() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(api("/auth/dev-login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: devName, email: devEmail }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Dev login zlyhal");
      await reload();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Chyba");
    } finally {
      setBusy(false);
    }
  }

  async function simulateDeath(celebrityId: string) {
    if (!state?.auth.allowDevLogin) return;
    if (!window.confirm("Simulovať úmrtie (dev)?")) return;
    setBusy(true);
    try {
      const res = await fetch(api("/dev/simulate-death"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ celebrityId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Simulácia zlyhala");
      setMessage(
        data.mail?.skipped
          ? "Settled — e-mail skipped (SMTP secrets chýbajú)."
          : `Settled — e-mail sent: ${data.mail?.sent ?? 0}`
      );
      await reload();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Chyba");
    } finally {
      setBusy(false);
    }
  }

  const winnerNames =
    state?.board
      .filter((b) => state.contest.winnerUserIds.includes(b.userId))
      .map((b) => b.name)
      .join(", ") || "—";
  const winnerCeleb = state?.contest.winnerCelebrityId
    ? celebById.get(state.contest.winnerCelebrityId)?.name
    : null;

  return (
    <div className="tipy-root relative isolate overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(ellipse 80% 50% at 20% -10%, rgba(240,200,0,0.35), transparent 55%), radial-gradient(ellipse 60% 40% at 100% 0%, rgba(224,88,0,0.18), transparent 50%), linear-gradient(180deg, var(--warm) 0%, var(--bg) 45%, var(--bg) 100%)",
        }}
      />

      <header className="mx-auto max-w-4xl px-4 pt-10 pb-6 sm:pt-14 text-center sm:text-left">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-brand-orange-readable">
          tipy.mudrc.sk
        </p>
        <h1 className="font-display text-6xl sm:text-7xl md:text-8xl text-brand-text tracking-wide uppercase leading-[0.9] mt-2">
          Tipovačka
        </h1>
        <p className="mt-4 max-w-xl text-brand-muted text-base sm:text-lg">
          Tipni, ktorá celebrita odíde prvá. Presne 3 tipy, potom zámok. Výhra:{" "}
          <strong className="text-brand-text">fľaša ginu</strong>.
        </p>
      </header>

      <div className="mx-auto max-w-4xl px-4 pb-16 space-y-10">
        {message ? (
          <p
            className="rounded-xl border border-brand-tint-border bg-brand-tint px-4 py-3 text-sm text-brand-text"
            role="status"
          >
            {message}
          </p>
        ) : null}

        {settled ? (
          <section className="rounded-2xl border border-brand-border bg-brand-card px-5 py-6 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-orange-readable">
              Súťaž uzavretá
            </p>
            <h2 className="font-display text-4xl uppercase mt-1 text-brand-text">
              Gin putuje k: {winnerNames}
            </h2>
            <p className="mt-2 text-brand-muted">
              Prvá zo zamknutých tipov: <strong className="text-brand-text">{winnerCeleb}</strong>
            </p>
          </section>
        ) : null}

        {/* Auth */}
        <section className="space-y-4">
          {!state?.me ? (
            <div className="flex flex-col sm:flex-row sm:items-end gap-4">
              <a
                href="/api/tipy/auth/google"
                className="btn-primary justify-center sm:justify-start"
              >
                Prihlásiť sa cez Gmail
              </a>
              {(state?.auth.allowDevLogin || preferDevLogin) && (
                <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                  <label className="text-sm text-brand-muted">
                    Meno
                    <input
                      className="mt-1 block w-full rounded-lg border border-brand-border bg-brand-card px-3 py-2 text-brand-text"
                      value={devName}
                      onChange={(e) => setDevName(e.target.value)}
                    />
                  </label>
                  <label className="text-sm text-brand-muted">
                    E-mail
                    <input
                      className="mt-1 block w-full rounded-lg border border-brand-border bg-brand-card px-3 py-2 text-brand-text"
                      value={devEmail}
                      onChange={(e) => setDevEmail(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn-outline"
                    disabled={busy}
                    onClick={devLogin}
                  >
                    Dev login
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 justify-between">
              <div className="flex items-center gap-3">
                {state.me.picture ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={state.me.picture}
                    alt=""
                    className="h-10 w-10 rounded-full border border-brand-border"
                  />
                ) : (
                  <div className="h-10 w-10 rounded-full bg-brand-orange text-brand-btn-fg flex items-center justify-center font-bold">
                    {state.me.name.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="font-semibold text-brand-text">{state.me.name}</div>
                  <div className="text-sm text-brand-muted">{state.me.email}</div>
                </div>
              </div>
              <button type="button" className="btn-outline text-sm px-4 py-2" onClick={logout}>
                Odhlásiť
              </button>
            </div>
          )}
          {state && !state.auth.googleConfigured ? (
            <p className="text-xs text-brand-muted">
              Google OAuth ešte nie je nastavené na Verceli — lokálne použi Dev login.
              SMTP: {state.smtp.configured ? `OK (${state.smtp.host})` : "čaká na secrets"}.
            </p>
          ) : null}
        </section>

        {/* Picks */}
        {state?.me ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-4xl uppercase text-brand-text">Tvoje tipy</h2>
                <p className="text-sm text-brand-muted mt-1">
                  Vybrané {selected.length}/{TIPY_PICK_COUNT}
                  {locked ? " · zamknuté" : " · odomknuté"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-outline text-sm px-4 py-2"
                  disabled={busy || locked || settled || selected.length !== TIPY_PICK_COUNT}
                  onClick={savePicks}
                >
                  Uložiť
                </button>
                <button
                  type="button"
                  className="btn-primary text-sm px-4 py-2"
                  disabled={busy || locked || settled || selected.length !== TIPY_PICK_COUNT}
                  onClick={lockPicks}
                >
                  Zamknúť tipy
                </button>
              </div>
            </div>

            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {state.celebrities.map((c) => {
                const isOn = selected.includes(c.id);
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => toggle(c.id)}
                      disabled={locked || settled || (!isOn && selected.length >= TIPY_PICK_COUNT) || !c.alive}
                      className={[
                        "w-full text-left rounded-2xl border px-4 py-4 transition-colors",
                        isOn
                          ? "border-brand-orange bg-brand-tint"
                          : "border-brand-border bg-brand-card hover:bg-brand-hover",
                        !c.alive ? "opacity-60" : "",
                      ].join(" ")}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-semibold text-brand-text">{c.name}</div>
                          <div className="text-xs text-brand-muted mt-1">
                            {c.alive
                              ? c.hasWikidata
                                ? "Wikidata watch OK"
                                : "bez Wikidata ID (placeholder)"
                              : `† ${c.deathDate || "?"}`}
                          </div>
                        </div>
                        <span
                          className={[
                            "mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold",
                            isOn
                              ? "bg-brand-orange text-brand-btn-fg"
                              : "border border-brand-border text-brand-muted",
                          ].join(" ")}
                        >
                          {isOn ? "✓" : ""}
                        </span>
                      </div>
                      {state.auth.allowDevLogin && c.alive ? (
                        <span
                          role="button"
                          tabIndex={0}
                          className="mt-3 inline-block text-xs underline text-brand-muted"
                          onClick={(e) => {
                            e.stopPropagation();
                            simulateDeath(c.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.stopPropagation();
                              simulateDeath(c.id);
                            }
                          }}
                        >
                          [dev] simulovať úmrtie
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          <p className="text-brand-muted">Po prihlásení vyberieš 3 celebrity a tipy zamkneš.</p>
        )}

        {/* Board */}
        <section className="space-y-3">
          <h2 className="font-display text-4xl uppercase text-brand-text">Partia</h2>
          <p className="text-sm text-brand-muted">
            Zamknuté tipy sú viditeľné medzi kamarátmi. Pred zámkom sa tipy nezverejňujú.
          </p>
          {!state?.board.length ? (
            <p className="text-brand-muted text-sm">Zatiaľ nikto netipol.</p>
          ) : (
            <ul className="space-y-2">
              {state.board.map((row) => (
                <li
                  key={row.userId}
                  className="rounded-xl border border-brand-border bg-brand-card px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="font-medium text-brand-text">
                    {row.name}
                    <span className="text-brand-muted font-normal text-sm">
                      {" "}
                      · {row.locked ? "zamknuté" : "ešte odomknuté"}
                    </span>
                  </div>
                  <div className="text-sm text-brand-muted">
                    {row.locked
                      ? row.celebrityIds
                          .map((id) => celebById.get(id)?.name || id)
                          .join(" · ")
                      : `${row.pickCount}/${state.pickCount} tipov (skryté)`}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <p className="text-xs text-brand-muted pt-4 border-t border-brand-border">
          Death watch: Wikidata P570 cez cron každých 6 h. Cesta v monorepe:{" "}
          <code className="text-brand-text">{basePath || "/"}</code>
          {" · "}
          lokálne aj <code className="text-brand-text">/tipy</code>.
        </p>
      </div>
    </div>
  );
}
