"use client";

import { ChevronDown, Plus } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { StockSummary } from "@/lib/market/summary";
import type { SectorId } from "@/lib/market/types";
import { SECTORS, UNIVERSE } from "@/lib/market/universe";
import { MEASURES } from "@/lib/strategy/measures";
import {
  describeBuying,
  describeMoney,
  describeSelling,
  describeStocks,
  hasExit,
  LIMITS,
  RULES_MAX,
  strategySchema,
  YEARS,
  type Join,
  type Rule,
  type Strategy,
} from "@/lib/strategy/schema";
import { Notice } from "../account/form-parts";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Segmented } from "../ui/segmented";
import { StockPicker } from "../watchlists/stock-picker";
import { NumberInput } from "./number-input";
import { freshRule, RuleRow, Select } from "./rule-row";

const RANGES = [
  { id: "all", label: `All ${UNIVERSE.length}` },
  { id: "sector", label: "One sector" },
  { id: "chosen", label: "My choice" },
] as const;
const JOINS = [
  { id: "all", label: "All are true" },
  { id: "any", label: "Any is true" },
] as const;
const PERIODS = YEARS.map((years) => ({ id: String(years), label: years === 1 ? "1 year" : `${years} years` }));

interface Props {
  strategy: Strategy;
  onChange: (strategy: Strategy) => void;
  onRun: () => void;
  running: boolean;
  stocks: StockSummary[];
}

/** The form for a strategy. Numbers may be unfinished while someone types, so it checks before a test runs. */
export function Builder({ strategy, onChange, onRun, running, stocks }: Props) {
  const [explaining, setExplaining] = useState(false);
  const [refused, setRefused] = useState(false);
  const set = (change: Partial<Strategy>) => onChange({ ...strategy, ...change });
  const complete = strategySchema.safeParse(strategy).success;
  const leaves = hasExit(strategy);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRefused(!complete);
    if (complete) onRun();
    else event.currentTarget.querySelector<HTMLElement>("[aria-invalid=true], [data-unfinished]")?.focus();
  };

  return (
    <form onSubmit={submit} noValidate aria-label="Strategy" className="min-w-0">
      <Section title="Stocks" first>
        <StockChoice stocks={stocks} value={strategy.stocks} onChange={(next) => set({ stocks: next })} />
      </Section>

      <Section
        title="Buy when"
        aside={
          <button type="button" onClick={() => setExplaining(true)} className="text-sm font-medium text-accent">
            Explain the terms
          </button>
        }
      >
        <Rules side="Buy" group={strategy.buy} onChange={(buy) => set({ buy })} />
      </Section>

      <Section title="Sell when">
        <Rules side="Sell" group={strategy.sell} onChange={(sell) => set({ sell })} />
        <div className="mt-3 grid gap-2.5 border-t border-line pt-4">
          <Limit
            name="Stop-loss"
            value={strategy.stopLoss}
            start={8}
            onChange={(stopLoss) => set({ stopLoss })}
            limits={LIMITS.stopLoss}
            before="Falls"
            unit="%"
            after="below the buying price"
          />
          <Limit
            name="Trailing stop"
            value={strategy.trail}
            start={15}
            onChange={(trail) => set({ trail })}
            limits={LIMITS.trail}
            before="Falls"
            unit="%"
            after="from its high since buying"
          />
          <Limit
            name="Target"
            value={strategy.target}
            start={20}
            onChange={(target) => set({ target })}
            limits={LIMITS.target}
            before="Rises"
            unit="%"
            after="above the buying price"
          />
          <Limit
            name="Time limit"
            value={strategy.sessions}
            start={20}
            onChange={(sessions) => set({ sessions })}
            limits={LIMITS.sessions}
            before="Held for"
            unit=""
            after="trading days"
            whole
          />
        </div>
        {!leaves && <p className="mt-3 text-sm text-danger">Add a rule or tick a limit, so that stocks are sold again.</p>}
      </Section>

      <Section title="Money and period">
        <div className="flex flex-wrap gap-x-4 gap-y-4">
          <NumberInput
            label="Starting money"
            visible
            value={strategy.capital}
            onChange={(capital) => set({ capital })}
            limits={LIMITS.capital}
            before="₹"
            className="w-44"
          />
          <NumberInput
            label="Most stocks at once"
            visible
            value={strategy.positions}
            onChange={(positions) => set({ positions })}
            limits={LIMITS.positions}
            whole
            className="w-24"
          />
        </div>
        <p className="mt-2 text-sm text-ink-2">Each stock gets an equal part of the money.</p>
        <Segmented
          legend="Period to test"
          options={PERIODS}
          value={String(strategy.years)}
          onChange={(years) => set({ years: Number(years) as Strategy["years"] })}
          className="mt-4"
        />
      </Section>

      <details className="group border-t border-line py-5">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block font-medium">Trading costs</span>
            <span className="text-sm text-ink-2">{describeCosts(strategy)}</span>
          </span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-ink-3 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-4 grid gap-4">
          <p className="text-sm text-ink-2">
            Transaction tax, exchange and SEBI charges, stamp duty, GST and the demat charge on each sale are always
            counted. These two depend on you:
          </p>
          <div className="flex flex-wrap gap-4">
            <NumberInput
              label="Brokerage per order"
              visible
              value={strategy.brokerage.percent}
              onChange={(percent) => set({ brokerage: { percent, most: percent > 0 ? strategy.brokerage.most : null } })}
              limits={LIMITS.brokerage}
              after="%"
              className="w-36"
            />
            <NumberInput
              label="Slippage"
              visible
              value={strategy.slip}
              onChange={(slip) => set({ slip })}
              limits={LIMITS.slip}
              after="%"
              className="w-28"
            />
          </div>
          {strategy.brokerage.percent > 0 && (
            <Limit
              name="Brokerage cap"
              value={strategy.brokerage.most}
              start={20}
              onChange={(most) => set({ brokerage: { ...strategy.brokerage, most } })}
              limits={LIMITS.brokerageMost}
              before="At most ₹"
              unit=""
              after="per order"
            />
          )}
          <p className="text-sm text-ink-2">
            Slippage is how much worse than the quoted price an order is filled. 0.05% is a fair guess for large companies.
          </p>
        </div>
      </details>

      <div className="border-t border-line pt-5">
        <h3 className="font-medium">In words</h3>
        <p data-testid="in-words" className="mt-1.5 text-ink-2">
          {complete
            ? `${describeBuying(strategy)} ${describeSelling(strategy)} ${describeMoney(strategy)}`
            : "Finish the marked fields to see the strategy as a sentence."}
        </p>
      </div>
      <div className="sticky bottom-0 z-10 -mx-4 mt-4 bg-bg px-4 py-3 md:-mx-1 md:px-1">
        {refused && !complete && (
          <div className="mb-3">
            <Notice tone="problem">Some fields need another value before the test can run.</Notice>
          </div>
        )}
        <Button type="submit" aria-disabled={running} className="w-full aria-disabled:opacity-60">
          {running ? "Testing…" : "Run the test"}
        </Button>
      </div>

      <Dialog open={explaining} onClose={() => setExplaining(false)} title="What the terms mean" className="max-w-xl">
        <dl className="-mx-5 -mb-5 max-h-[65dvh] divide-y divide-line overflow-y-auto border-t border-line px-5" tabIndex={0}>
          {Object.values(MEASURES).map(({ label, meaning }) => (
            <div key={label} className="py-3">
              <dt className="font-medium">{label}</dt>
              <dd className="text-ink-2">{meaning}</dd>
            </div>
          ))}
          <div className="py-3">
            <dt className="font-medium">Crosses above, crosses below</dt>
            <dd className="text-ink-2">True only on the day it changes sides. “Is above” stays true for as long as it is.</dd>
          </div>
        </dl>
      </Dialog>
    </form>
  );
}

function Section({ title, aside, first, children }: { title: string; aside?: ReactNode; first?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={first ? "pb-6" : "border-t border-line py-6"}>
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h3 id={id} className="text-lg">
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function describeCosts({ brokerage, slip }: Strategy): string {
  if (Number.isNaN(brokerage.percent) || Number.isNaN(slip)) return "Included.";
  return `Taxes and charges, ${brokerage.percent > 0 ? `${brokerage.percent}% brokerage` : "no brokerage"}, ${slip}% slippage`;
}

function Rules({
  side,
  group,
  onChange,
}: {
  side: "Buy" | "Sell";
  group: { join: Join; rules: Rule[] };
  onChange: (group: { join: Join; rules: Rule[] }) => void;
}) {
  const { join, rules } = group;
  const replace = (at: number, rule: Rule) => onChange({ join, rules: rules.map((old, i) => (i === at ? rule : old)) });
  return (
    <>
      {rules.length > 1 && (
        <Segmented legend={`${side} rules needed`} options={JOINS} value={join} onChange={(next) => onChange({ join: next, rules })} className="mb-1 w-fit" />
      )}
      <ul className="divide-y divide-line">
        {rules.map((rule, i) => (
          <RuleRow
            // Rules have no identity of their own, and their fields follow from the values.
            key={i}
            name={`${side} rule ${i + 1}`}
            rule={rule}
            onChange={(next) => replace(i, next)}
            onRemove={side === "Sell" || rules.length > 1 ? () => onChange({ join, rules: rules.filter((_, at) => at !== i) }) : undefined}
          />
        ))}
      </ul>
      {rules.length < RULES_MAX && (
        <Button
          look="quiet"
          onClick={() => onChange({ join, rules: [...rules, freshRule("close", side === "Buy" ? "above" : "below")] })}
          className="mt-1 text-sm"
        >
          <Plus aria-hidden /> Add a {side.toLowerCase()} rule
        </Button>
      )}
    </>
  );
}

function Limit({
  name,
  value,
  start,
  onChange,
  limits,
  before,
  unit,
  after,
  whole,
}: {
  name: string;
  value: number | null;
  start: number;
  onChange: (value: number | null) => void;
  limits: { min: number; max: number };
  before: string;
  unit: string;
  after: string;
  whole?: boolean;
}) {
  // Kept while the box is unticked, so ticking it again brings the number back.
  const [last, setLast] = useState(value ?? start);
  if (value !== null && !Object.is(value, last)) setLast(value);
  const on = value !== null;
  return (
    <div className="flex min-h-10 items-start gap-3">
      <input
        type="checkbox"
        aria-label={name}
        checked={on}
        onChange={() => onChange(on ? null : Number.isNaN(last) ? start : last)}
        className="mt-2.5 size-5 shrink-0 accent-accent"
      />
      <span className={on ? "flex flex-wrap items-start gap-x-2" : "flex flex-wrap items-start gap-x-2 text-ink-2"}>
        <span className="py-2">{before}</span>
        {on ? (
          <NumberInput label={`${name}, number`} value={value} onChange={onChange} limits={limits} whole={whole} after={unit} className="w-20" />
        ) : (
          <span className="num py-2">
            {last}
            {unit}
          </span>
        )}
        <span className="py-2">{after}</span>
      </span>
    </div>
  );
}

function StockChoice({
  stocks,
  value,
  onChange,
}: {
  stocks: StockSummary[];
  value: Strategy["stocks"];
  onChange: (value: Strategy["stocks"]) => void;
}) {
  const [open, setOpen] = useState(false);
  // Kept while another option is selected, so changing back loses nothing.
  const [chosen, setChosen] = useState<string[]>(value.in === "chosen" ? value.symbols : []);
  const symbols = value.in === "chosen" ? value.symbols : chosen;

  const pick = (kind: Strategy["stocks"]["in"]) => {
    if (kind === "all") onChange({ in: "all" });
    if (kind === "sector") onChange({ in: "sector", sector: "bank" });
    if (kind === "chosen") {
      onChange({ in: "chosen", symbols });
      if (!symbols.length) setOpen(true);
    }
  };

  return (
    <>
      <Segmented legend="Stocks to trade" options={RANGES} value={value.in} onChange={pick} />
      {value.in === "sector" && (
        <Select label="Sector" value={value.sector} onChange={(sector: SectorId) => onChange({ in: "sector", sector })} className="mt-3 w-full">
          {SECTORS.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
      )}
      {value.in === "chosen" && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className={symbols.length ? "min-w-0 flex-1 text-ink-2" : "min-w-0 flex-1 text-danger"}>
            {symbols.length ? <span className="ticker">{symbols.join(", ")}</span> : "Choose at least one stock."}
          </p>
          <Button look="quiet" onClick={() => setOpen(true)} data-unfinished={!symbols.length || undefined} className="text-sm">
            {symbols.length ? "Change" : "Choose stocks"}
          </Button>
        </div>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={`Stocks to trade: ${describeStocks({ stocks: { in: "chosen", symbols } }) || "none yet"}`} className="max-w-xl">
        <StockPicker
          stocks={stocks}
          chosen={symbols}
          onToggle={(symbol, listed) => {
            const next = listed ? [...symbols, symbol] : symbols.filter((other) => other !== symbol);
            setChosen(next);
            onChange({ in: "chosen", symbols: next });
          }}
        />
      </Dialog>
    </>
  );
}
