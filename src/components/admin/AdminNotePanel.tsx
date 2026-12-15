"use client";

type AdminNotePanelProps = {
  value: string;
  onChange: (value: string) => void;
};

/** Private venue note for admin only — never published, never a registrable term. */
export default function AdminNotePanel({ value, onChange }: AdminNotePanelProps) {
  return (
    <div className="rounded-xl border border-brand-border bg-brand-surface/40 p-4 space-y-3">
      <div>
        <p className="font-semibold text-brand-text text-sm">Súkromná poznámka</p>
        <p className="text-brand-muted text-xs mt-1 leading-relaxed">
          Len pre teba v admine (napr. „filmový kvíz 15.1“). Na webe sa nezobrazí a nevytvára registračný termín.
        </p>
      </div>
      <div>
        <label className="label" htmlFor="admin-venue-note">
          Poznámka
        </label>
        <textarea
          id="admin-venue-note"
          className="input min-h-[5rem] resize-y"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="filmový kvíz 15.1"
          maxLength={500}
        />
      </div>
    </div>
  );
}
