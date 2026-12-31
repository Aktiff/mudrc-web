"use client";

import { scoreRoundChoices, scoreRoundCount, scoreRoundLabel } from "@/lib/score-rounds";

type Props = {
  value: number;
  onChange: (rounds: number) => void;
  id?: string;
};

/** Voľba, koľko kôl má práve zapisovaný kvíz. Predvolene ostáva počet z podniku (zvyčajne 4). */
export default function ScoreRoundCountField({ value, onChange, id = "score-round-count" }: Props) {
  const rounds = scoreRoundCount(value);
  return (
    <div>
      <label className="label" htmlFor={id}>
        Počet kôl
      </label>
      <select
        id={id}
        className="input"
        value={rounds}
        onChange={(event) => onChange(scoreRoundCount(event.target.value))}
      >
        {scoreRoundChoices(rounds).map((count) => (
          <option key={count} value={count}>
            {scoreRoundLabel(count)}
          </option>
        ))}
      </select>
    </div>
  );
}
