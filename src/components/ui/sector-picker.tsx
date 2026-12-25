"use client";

import type { SectorFilter } from "@/lib/market/terrain";

export interface SectorChoice {
  id: SectorFilter;
  /** Full name, as screen readers hear it. */
  name: string;
  label: string;
}

interface Props {
  options: SectorChoice[];
  value: SectorFilter;
  onChange: (value: SectorFilter) => void;
}

/**
 * The sector filter. Wide screens show every sector in one row. Phones show them as a grid of
 * buttons, five to a line, so that none of them is ever out of sight.
 */
export function SectorPicker({ options, value, onChange }: Props) {
  return (
    <>
      <fieldset className="flex min-w-0 rounded-control border border-line bg-surface p-[3px] max-md:hidden">
        <legend className="sr-only">Sector</legend>
        {options.map((option) => (
          <Choice key={option.id} option={option} value={value} onChange={onChange} look="row" />
        ))}
      </fieldset>

      <fieldset className="min-w-0 max-md:w-full md:hidden">
        <legend className="sr-only">Sector</legend>
        <div className="grid grid-cols-5 gap-1.5 max-[21rem]:grid-cols-3">
          {options.map((option) => (
            <Choice key={option.id} option={option} value={value} onChange={onChange} look="tile" />
          ))}
        </div>
      </fieldset>
    </>
  );
}

const LOOKS = {
  row: "min-h-8 flex-1 rounded-[5px] px-3 text-sm whitespace-nowrap has-checked:bg-accent",
  tile: "h-10 min-w-0 rounded-control border border-line bg-surface px-1 text-sm whitespace-nowrap has-checked:border-accent has-checked:bg-accent",
};

interface ChoiceProps {
  option: SectorChoice;
  value: SectorFilter;
  onChange: (value: SectorFilter) => void;
  look: keyof typeof LOOKS;
}

function Choice({ option, value, onChange, look }: ChoiceProps) {
  return (
    <label
      className={`grid place-items-center text-ink-2 transition-colors select-none hover:text-ink has-checked:font-medium has-checked:text-accent-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent ${LOOKS[look]}`}
    >
      <input
        type="radio"
        className="sr-only"
        checked={option.id === value}
        onChange={() => onChange(option.id)}
        aria-label={option.name}
      />
      {option.label}
    </label>
  );
}
