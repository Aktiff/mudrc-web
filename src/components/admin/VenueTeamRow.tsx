"use client";

import { useState } from "react";
import { Phone, Trash2 } from "lucide-react";
import { teamKey } from "@/lib/poll";
import {
  formatTeamPhone,
  hasUnifiablePhones,
  type VenueTeam,
} from "@/lib/venue-team-contact";

export function attendanceLabel(count: number): string {
  return `${count}× na kvíze`;
}

export function teamCountLabel(count: number): string {
  if (count === 1) return "1 tím";
  if (count >= 2 && count <= 4) return `${count} tímy`;
  return `${count} tímov`;
}

export function contactCountLabel(count: number): string {
  if (count === 1) return "1 kontakt";
  if (count >= 2 && count <= 4) return `${count} kontakty`;
  return `${count} kontaktov`;
}

export function venueCountLabel(count: number): string {
  if (count === 1) return "1 podnik";
  if (count >= 2 && count <= 4) return `${count} podniky`;
  return `${count} podnikov`;
}

export function leagueRowLabel(team: VenueTeam, aliases: VenueTeam[]): string | null {
  if (!team.leagueMerge) return null;
  const names = [team, ...aliases].filter((entry) => entry.leagueMerge);
  const stored = team.leagueName?.trim() ?? "";
  const primary =
    names.find((entry) => teamKey(entry.teamName) === teamKey(stored))?.teamName ?? (stored || team.teamName);
  const extras = names
    .map((entry) => entry.teamName)
    .filter(
      (name, index, all) =>
        teamKey(name) !== teamKey(primary) && all.findIndex((item) => teamKey(item) === teamKey(name)) === index
    );
  return extras.length ? `${primary}. Body z ${extras.join(", ")} sa pripočítajú sem` : primary;
}

export function VenueTeamRow({
  team,
  aliases = [],
  attendance = 0,
  registered = false,
  deleting,
  linking = false,
  linkingFull = false,
  onDelete,
  onLink,
  onFullLink,
  onMergeLeague,
  onUseLeagueName,
  onUnlink,
  onRename,
  onAddPhone,
  onUnifyPhones,
  showVenue = false,
  venuesLabel,
  showAttendance = true,
}: {
  team: VenueTeam;
  aliases?: VenueTeam[];
  attendance?: number;
  registered?: boolean;
  deleting: boolean;
  linking?: boolean;
  linkingFull?: boolean;
  onDelete?: () => void;
  onLink?: () => void;
  onFullLink?: () => void;
  onMergeLeague?: () => void;
  onUseLeagueName?: () => void;
  onUnlink?: () => void;
  onRename?: (nextName: string) => Promise<string | null>;
  onAddPhone?: (phone: string) => Promise<string | null>;
  onUnifyPhones?: () => Promise<string | null>;
  showVenue?: boolean;
  /** Secondary venues line (flat Tímy list). */
  venuesLabel?: string;
  showAttendance?: boolean;
}) {
  const [phoneDraft, setPhoneDraft] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [savingPhone, setSavingPhone] = useState(false);
  const [unifyingPhones, setUnifyingPhones] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(team.teamName);
  const [renameError, setRenameError] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const leagueLabel = leagueRowLabel(team, aliases);
  const canUnify = onUnifyPhones && hasUnifiablePhones(team.phones);

  const savePhone = async () => {
    const value = phoneDraft.trim();
    if (!value) {
      setPhoneError("Zadaj telefónne číslo.");
      return;
    }
    if (!onAddPhone) return;
    setSavingPhone(true);
    setPhoneError("");
    const error = await onAddPhone(value);
    setSavingPhone(false);
    if (error) {
      setPhoneError(error);
      return;
    }
    setPhoneDraft("");
  };

  const runUnifyPhones = async () => {
    if (!onUnifyPhones) return;
    setUnifyingPhones(true);
    setPhoneError("");
    const error = await onUnifyPhones();
    setUnifyingPhones(false);
    if (error) setPhoneError(error);
  };

  return (
    <div
      className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
        registered
          ? "border-green-500/50 bg-green-50 dark:bg-green-950/30 dark:border-green-700/60"
          : "border-brand-border bg-brand-card"
      }`}
    >
      <div className="min-w-0">
        <div className="font-display text-xl text-brand-text flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span>{team.teamName}</span>
          {showAttendance ? (
            <span className="font-body text-sm font-semibold text-brand-muted">{attendanceLabel(attendance)}</span>
          ) : null}
          {registered ? (
            <span className="font-body text-xs font-semibold text-green-700 dark:text-green-300">
              Prihlásení na najbližší kvíz
            </span>
          ) : null}
        </div>
        {renaming ? (
          <form
            className="mt-3 space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              const next = nameDraft.trim().replace(/\s+/g, " ");
              if (!next) {
                setRenameError("Názov nemôže byť prázdny.");
                return;
              }
              if (teamKey(next) === teamKey(team.teamName)) {
                setRenameError("Nový názov je rovnaký.");
                return;
              }
              if (
                !confirm(
                  `Premenovať „${team.teamName}“ na „${next}“ všade? Zmení sa liga, tabuľky, výsledky, registrácie aj zasadací poriadok.`
                )
              ) {
                return;
              }
              if (!onRename) return;
              setRenameBusy(true);
              setRenameError("");
              void onRename(next).then((error) => {
                setRenameBusy(false);
                if (error) {
                  setRenameError(error);
                  return;
                }
                setRenaming(false);
              });
            }}
          >
            <input
              className="input text-sm w-full max-w-xs"
              value={nameDraft}
              onChange={(event) => {
                setNameDraft(event.target.value);
                if (renameError) setRenameError("");
              }}
            />
            <p className="text-brand-muted text-xs leading-relaxed">
              Rovnaký názov sa prepíše v lige, tabuľkách, výsledkoch, registráciách aj na zasadacom poriadku.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={renameBusy}
                className="text-sm font-semibold px-3 py-2 rounded-xl bg-brand-orange text-black disabled:opacity-50"
              >
                {renameBusy ? "Ukladám..." : "Uložiť nový názov"}
              </button>
              <button
                type="button"
                disabled={renameBusy}
                onClick={() => {
                  setRenaming(false);
                  setNameDraft(team.teamName);
                  setRenameError("");
                }}
                className="text-sm font-semibold px-3 py-2 rounded-xl border border-brand-border text-brand-text disabled:opacity-50"
              >
                Zrušiť
              </button>
            </div>
            {renameError ? <p className="text-sm text-red-600">{renameError}</p> : null}
          </form>
        ) : null}
        {showVenue && <p className="text-brand-muted text-sm mt-1">{team.venue}</p>}
        {venuesLabel ? <p className="text-brand-muted text-sm mt-1">{venuesLabel}</p> : null}
        {aliases.length > 0 ? (
          <p className="text-sm text-brand-text mt-1">
            Rovnakí ľudia: {aliases.map((alias) => `${alias.teamName} (${alias.venue})`).join(", ")}
          </p>
        ) : null}
        {leagueLabel ? <p className="text-sm text-brand-text mt-1">V lige ako jeden tím: {leagueLabel}</p> : null}
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-sm text-brand-muted">
          {team.phones.length === 0 ? (
            <span>Bez telefónu</span>
          ) : (
            team.phones.map((phone) => {
              const digits = phone.replace(/\D/g, "");
              const dial = digits.startsWith("421") ? digits : digits.replace(/^0/, "421");
              return (
                <a
                  key={phone}
                  href={`tel:+${dial}`}
                  className="inline-flex items-center gap-1.5 hover:text-brand-text"
                >
                  <Phone className="w-3.5 h-3.5" />
                  {formatTeamPhone(phone)}
                </a>
              );
            })
          )}
        </div>
        {canUnify ? (
          <div className="mt-2">
            <button
              type="button"
              disabled={unifyingPhones}
              onClick={() => void runUnifyPhones()}
              className="text-sm font-semibold px-3 py-2 rounded-xl border border-brand-border text-brand-text disabled:opacity-50"
            >
              {unifyingPhones ? "Zjednocujem..." : "Zjednotiť čísla"}
            </button>
          </div>
        ) : null}
        {onAddPhone ? (
          <form
            className="mt-3 flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void savePhone();
            }}
          >
            <input
              className="input text-sm w-44"
              inputMode="tel"
              placeholder="Doplniť telefón"
              value={phoneDraft}
              onChange={(event) => {
                setPhoneDraft(event.target.value);
                if (phoneError) setPhoneError("");
              }}
            />
            <button
              type="submit"
              disabled={savingPhone}
              className="text-sm font-semibold px-3 py-2 rounded-xl border border-brand-border text-brand-text disabled:opacity-50"
            >
              {savingPhone ? "Ukladám..." : "Uložiť číslo"}
            </button>
            {phoneError ? <p className="text-sm text-red-600 w-full">{phoneError}</p> : null}
          </form>
        ) : phoneError ? (
          <p className="text-sm text-red-600 mt-2">{phoneError}</p>
        ) : null}
        <p className="text-brand-muted text-xs mt-2">
          {showAttendance ? `Absolvované: ${attendance} · ` : null}
          Naposledy {team.updatedAt}
        </p>
      </div>
      <div className="flex flex-wrap gap-2 shrink-0">
        {onLink ? (
          <button
            type="button"
            onClick={onLink}
            className={`text-sm font-semibold px-3 py-2 rounded-xl border ${
              linking ? "border-brand-orange text-brand-orange-readable" : "border-brand-border text-brand-text"
            }`}
          >
            {linking ? "Zavrieť" : "Prepojiť"}
          </button>
        ) : null}
        {onFullLink ? (
          <button
            type="button"
            onClick={onFullLink}
            className={`text-sm font-semibold px-3 py-2 rounded-xl border ${
              linkingFull ? "border-brand-orange text-brand-orange-readable" : "border-brand-border text-brand-text"
            }`}
          >
            {linkingFull ? "Zavrieť" : "Úplne prepojiť"}
          </button>
        ) : null}
        {onMergeLeague ? (
          <button
            type="button"
            onClick={onMergeLeague}
            className="text-sm font-semibold px-3 py-2 rounded-xl border border-brand-border text-brand-text"
          >
            Zlúčiť body v lige
          </button>
        ) : null}
        {onUseLeagueName ? (
          <button
            type="button"
            onClick={onUseLeagueName}
            className="text-sm font-semibold px-3 py-2 rounded-xl border border-brand-border text-brand-text"
          >
            Tento názov v lige
          </button>
        ) : null}
        {onRename ? (
          <button
            type="button"
            onClick={() => {
              setNameDraft(team.teamName);
              setRenameError("");
              setRenaming((open) => !open);
            }}
            className="text-sm font-semibold px-3 py-2 rounded-xl border border-brand-border text-brand-text"
          >
            {renaming ? "Zavrieť" : "Premenovať"}
          </button>
        ) : null}
        {aliases.length > 0 && onUnlink ? (
          <button
            type="button"
            onClick={onUnlink}
            className="text-sm font-semibold px-3 py-2 rounded-xl border border-brand-border text-brand-muted"
          >
            Zrušiť prepojenie
          </button>
        ) : null}
        {onDelete ? (
          <button
            type="button"
            onClick={onDelete}
            disabled={deleting}
            className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
            {deleting ? "..." : "Zmazať"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
