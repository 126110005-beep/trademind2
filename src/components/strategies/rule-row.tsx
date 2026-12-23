import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { about, COMPARISONS, DAYS, LEFT, NUMBERS, RIGHT, type Comparison, type MeasureId } from "@/lib/strategy/measures";
import { LIMITS, type Measure, type Rule } from "@/lib/strategy/schema";
import { IconButton } from "../ui/icon-button";
import { NumberInput } from "./number-input";

export function Select<T extends string>({
  label,
  value,
  onChange,
  className,
  children,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
      className={cx("h-10 min-w-0 rounded-control border border-line-strong bg-surface px-2 text-base", className)}
    >
      {children}
    </select>
  );
}

const start = (id: MeasureId): Measure => {
  const { days } = about(id);
  return days === undefined ? { id } : { id, days };
};

/** What a fresh rule about this measure is compared with. */
function counterpart(id: MeasureId): Rule["right"] {
  const { scale } = about(id);
  const other = RIGHT[scale][0];
  return other ? { measure: start(other), times: 1 } : { value: NUMBERS[scale]!.start };
}

export const freshRule = (id: MeasureId = "close", is: Comparison = "above"): Rule => ({ left: start(id), is, right: counterpart(id) });

const NUMBER = "number";

/** Half of a rule. With a number next to the menu it asks for more room, and moves to a line of its own sooner. */
const side = (wide: boolean) => cx("flex min-w-0 items-start gap-2", wide ? "flex-[1_1_16rem]" : "flex-[1_1_12.5rem]");

interface Props {
  /** "Buy rule 2", so that every field can be told apart by ear. */
  name: string;
  rule: Rule;
  onChange: (rule: Rule) => void;
  onRemove?: () => void;
}

export function RuleRow({ name, rule, onChange, onRemove }: Props) {
  const { left, is, right } = rule;
  const { scale } = about(left.id);
  const range = NUMBERS[scale];
  const measures = RIGHT[scale];
  const other = "measure" in right ? right.measure : null;

  const length = (measure: Measure, label: string, set: (days: number) => void) =>
    measure.days !== undefined && (
      <NumberInput label={label} value={measure.days} onChange={set} limits={DAYS} whole after="days" className="w-24" />
    );

  return (
    <li className="flex items-start gap-1 py-3.5">
      <fieldset className="flex min-w-0 flex-1 flex-wrap items-start gap-2">
        <legend className="sr-only">{name}</legend>
        <span className={side(left.days !== undefined)}>
          <Select
            label={`${name}: what to look at`}
            value={left.id}
            onChange={(id) => {
              const same = about(id).scale === scale && !(other && other.id === id && other.days === about(id).days);
              onChange({ ...rule, left: start(id), right: same ? right : counterpart(id) });
            }}
            className="flex-1"
          >
            {LEFT.map((id) => (
              <option key={id} value={id}>
                {about(id).label}
              </option>
            ))}
          </Select>
          {length(left, `${name}: days for ${about(left.id).label}`, (days) => onChange({ ...rule, left: { ...left, days } }))}
        </span>
        <Select label={`${name}: comparison`} value={is} onChange={(next) => onChange({ ...rule, is: next })} className="flex-[1_1_8.5rem]">
          {(Object.keys(COMPARISONS) as Comparison[]).map((id) => (
            <option key={id} value={id}>
              {COMPARISONS[id].label}
            </option>
          ))}
        </Select>
        <span className={side(Boolean(other))}>
          {scale === "volume" && "measure" in right && (
            <NumberInput
              label={`${name}: how many times`}
              value={right.times}
              onChange={(times) => onChange({ ...rule, right: { ...right, times } })}
              limits={LIMITS.times}
              after="×"
              className="w-20"
            />
          )}
          {measures.length > 0 && (
            <Select
              label={`${name}: compared with`}
              value={other ? other.id : NUMBER}
              onChange={(id: MeasureId | typeof NUMBER) =>
                onChange({
                  ...rule,
                  right: id === NUMBER ? { value: range!.start } : { measure: start(id), times: "times" in right ? right.times : 1 },
                })
              }
              className="flex-1"
            >
              {measures.map((id) => (
                <option key={id} value={id}>
                  {about(id).label}
                </option>
              ))}
              {/* Of the measures that can also be compared with one, only the MACD has a number: zero. */}
              {range && <option value={NUMBER}>Zero</option>}
            </Select>
          )}
          {other &&
            length(other, `${name}: days for ${about(other.id).label}`, (days) =>
              onChange({ ...rule, right: { measure: { ...other, days }, times: "times" in right ? right.times : 1 } }),
            )}
          {!measures.length && range && (
            <NumberInput
              label={`${name}: number to compare with`}
              value={"value" in right ? right.value : NaN}
              onChange={(value) => onChange({ ...rule, right: { value } })}
              limits={range}
              after={range.unit}
              className="w-28"
            />
          )}
        </span>
      </fieldset>
      {onRemove && (
        <IconButton label={`Remove ${name.toLowerCase()}`} onClick={onRemove}>
          <X aria-hidden />
        </IconButton>
      )}
    </li>
  );
}
