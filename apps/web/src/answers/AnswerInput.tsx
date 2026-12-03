import { useId, useRef, useState, type KeyboardEvent } from 'react';
import type { ItemInput } from '@mathscript/shared';

// T8.2: one input per answer type. Every input produces the typed form checkAnswer() reads
// ("7", "3/4", "1 2/3", "<", an option's text…), or '' while the answer isn't complete.

export interface AnswerInputProps {
  input: ItemInput;
  /** Called with the response text ('' while incomplete). */
  onChange: (response: string) => void;
  /** Enter key or a pad's "go" gesture; the parent decides whether it can submit. */
  onSubmit: () => void;
  disabled?: boolean;
  /** For multiple choice and comparison: the chosen value (controlled). */
  value?: string;
}

export function AnswerInput(props: AnswerInputProps) {
  const { input } = props;
  switch (input.type) {
    case 'integer':
      return <PadInput {...props} fields={[{ label: 'Your answer' }]} extraKey="-" />;
    case 'decimal':
      return <PadInput {...props} fields={[{ label: 'Your answer' }]} extraKey="." />;
    case 'percent':
      return <PadInput {...props} fields={[{ label: 'Your answer', suffix: '%' }]} extraKey="." />;
    case 'fraction':
      return (
        <PadInput
          {...props}
          layout="fraction"
          fields={[{ label: 'Numerator (top)' }, { label: 'Denominator (bottom)' }]}
          extraKey="-"
          combine={([n, d]) => (n && d ? `${n}/${d}` : '')}
        />
      );
    case 'mixedNumber':
      return (
        <PadInput
          {...props}
          layout="mixed"
          fields={[
            { label: 'Whole number' },
            { label: 'Numerator (top)' },
            { label: 'Denominator (bottom)' },
          ]}
          extraKey="-"
          combine={([w, n, d]) => {
            if (n || d) return n && d ? `${w ? `${w} ` : ''}${n}/${d}` : '';
            return w ?? '';
          }}
        />
      );
    case 'multipleChoice':
      return (
        <ChoiceButtons
          {...props}
          label="Choose an answer"
          choices={(input.options ?? []).map((o) => ({ value: o, text: o }))}
        />
      );
    case 'comparison':
      return (
        <ChoiceButtons
          {...props}
          label="Choose <, =, or >"
          wide
          choices={[
            { value: '<', text: '<', name: 'less than' },
            { value: '=', text: '=', name: 'equal to' },
            { value: '>', text: '>', name: 'greater than' },
          ]}
        />
      );
    default:
      return <TextAnswer {...props} hint={TEXT_HINTS[input.type]} />;
  }
}

const TEXT_HINTS: Record<string, string> = {
  orderedList: 'Separate with commas, like 2, 5, 9',
  ratio: 'Like 2:3',
  coordinate: 'Like (3, -2)',
  expression: 'Like 2x + 6',
  equationSolution: 'Like x = 4',
  inequality: 'Like x > 3',
};

// ---------------------------------------------------------------------------------------------
// Number pad (integers, decimals, percents, fractions, mixed numbers).

interface PadField {
  label: string;
  suffix?: string;
}

const MAX_FIELD_LENGTH = 9;

function allowedChars(extraKey: '-' | '.') {
  // Keyboards may type a minus or a decimal point in any number field.
  return extraKey === '.' ? /^-?\d*\.?\d*$/ : /^-?\d*$/;
}

function PadInput({
  fields,
  extraKey,
  layout = 'single',
  combine = ([v]) => v ?? '',
  onChange,
  onSubmit,
  disabled,
}: AnswerInputProps & {
  fields: PadField[];
  extraKey: '-' | '.';
  layout?: 'single' | 'fraction' | 'mixed';
  combine?: (parts: string[]) => string;
}) {
  const [parts, setParts] = useState<string[]>(() => fields.map(() => ''));
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const pattern = allowedChars(extraKey);

  function update(index: number, next: string) {
    if (next.length > MAX_FIELD_LENGTH || !pattern.test(next)) return;
    const all = parts.map((p, i) => (i === index ? next : p));
    setParts(all);
    onChange(combine(all));
  }

  function press(key: string) {
    const current = parts[active] ?? '';
    if (key === 'back') update(active, current.slice(0, -1));
    else if (key === '-')
      update(active, current.startsWith('-') ? current.slice(1) : `-${current}`);
    else update(active, current + key);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      onSubmit();
    }
  }

  const field = (i: number, className = '') => {
    const f = fields[i]!;
    return (
      <span className="inline-flex items-center gap-1">
        <input
          ref={(el) => {
            refs.current[i] = el;
          }}
          aria-label={f.label}
          value={parts[i]}
          disabled={disabled}
          // inputMode none keeps the tablet's own keyboard away; the pad below types instead.
          inputMode="none"
          autoComplete="off"
          onFocus={() => setActive(i)}
          onChange={(e) => update(i, e.target.value.trim())}
          onKeyDown={onKeyDown}
          className={`h-16 rounded-2xl border-2 bg-white text-center font-mono text-3xl text-slate-900 focus:ring-4 focus:ring-indigo-200 focus:outline-none disabled:bg-slate-100 ${
            active === i && fields.length > 1 ? 'border-indigo-500' : 'border-slate-300'
          } ${className}`}
        />
        {f.suffix ? (
          <span className="text-3xl font-semibold text-slate-700">{f.suffix}</span>
        ) : null}
      </span>
    );
  };

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', extraKey, '0', 'back'];
  return (
    <div className="flex flex-col items-center gap-4">
      {layout === 'single' ? field(0, 'w-48') : null}
      {layout === 'fraction' ? (
        <div className="flex flex-col items-center gap-2">
          {field(0, 'w-28')}
          <span aria-hidden="true" className="h-1 w-32 rounded bg-slate-700" />
          {field(1, 'w-28')}
        </div>
      ) : null}
      {layout === 'mixed' ? (
        <div className="flex items-center gap-3">
          {field(0, 'w-24')}
          <div className="flex flex-col items-center gap-2">
            {field(1, 'w-24')}
            <span aria-hidden="true" className="h-1 w-28 rounded bg-slate-700" />
            {field(2, 'w-24')}
          </div>
        </div>
      ) : null}
      <div role="group" aria-label="Number pad" className="grid w-full max-w-xs grid-cols-3 gap-2">
        {keys.map((key) => (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onClick={() => {
              press(key);
              refs.current[active]?.focus({ preventScroll: true });
            }}
            aria-label={
              key === 'back'
                ? 'Delete'
                : key === '-'
                  ? 'Minus'
                  : key === '.'
                    ? 'Decimal point'
                    : key
            }
            className="h-14 rounded-2xl bg-slate-100 text-2xl font-bold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-200 focus:ring-4 focus:ring-indigo-200 focus:outline-none active:bg-slate-300 disabled:opacity-50"
          >
            {key === 'back' ? '⌫' : key === '-' ? '−' : key}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Buttons (multiple choice, comparison).

function ChoiceButtons({
  choices,
  label,
  wide = false,
  value,
  onChange,
  disabled,
}: AnswerInputProps & {
  choices: { value: string; text: string; name?: string }[];
  label: string;
  wide?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`grid gap-3 ${wide ? 'grid-cols-3' : 'sm:grid-cols-2'}`}
    >
      {choices.map((c) => {
        const chosen = value === c.value;
        return (
          <button
            key={c.value}
            type="button"
            disabled={disabled}
            aria-pressed={chosen}
            aria-label={c.name}
            onClick={() => onChange(c.value)}
            className={`min-h-16 rounded-2xl px-4 py-3 text-2xl font-bold ring-2 focus:ring-4 focus:outline-none disabled:opacity-60 ${
              chosen
                ? 'bg-indigo-600 text-white ring-indigo-600 focus:ring-indigo-300'
                : 'bg-white text-slate-800 ring-slate-300 hover:bg-indigo-50 focus:ring-indigo-200'
            } ${wide ? 'font-mono text-4xl' : ''}`}
          >
            {c.text}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Typed answers (lists, ratios, coordinates, expressions, equations, inequalities).

function TextAnswer({
  onChange,
  onSubmit,
  disabled,
  hint,
}: AnswerInputProps & { hint?: string | undefined }) {
  const [text, setText] = useState('');
  const hintId = useId();
  return (
    <div>
      <label htmlFor={`${hintId}-input`} className="mb-1 block font-semibold text-slate-700">
        Your answer
      </label>
      <input
        id={`${hintId}-input`}
        aria-describedby={hint ? hintId : undefined}
        value={text}
        disabled={disabled}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        maxLength={200}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value.trim());
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onSubmit();
          }
        }}
        className="h-16 w-full rounded-2xl border-2 border-slate-300 px-4 font-mono text-2xl focus:border-indigo-500 focus:ring-4 focus:ring-indigo-200 focus:outline-none disabled:bg-slate-100"
      />
      {hint ? (
        <p id={hintId} className="mt-1 text-slate-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
