import { useState } from 'react';
import type { ItemInput } from '@mathscript/shared';
import { AnswerInput } from '../answers/AnswerInput';
import { Card } from '../components/ui';

const DEMOS: { title: string; input: ItemInput }[] = [
  { title: 'Whole number (number pad)', input: { type: 'integer' } },
  { title: 'Decimal', input: { type: 'decimal' } },
  { title: 'Percent', input: { type: 'percent' } },
  { title: 'Fraction', input: { type: 'fraction' } },
  { title: 'Mixed number', input: { type: 'mixedNumber' } },
  { title: 'Multiple choice', input: { type: 'multipleChoice', options: ['6', '8', '9', '12'] } },
  { title: 'Compare', input: { type: 'comparison' } },
  { title: 'Typed answer (coordinates)', input: { type: 'coordinate' } },
];

/** T8.2 demo: every answer input, with the response text it produces. Development builds only. */
export function AnswerInputsDemo() {
  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-slate-800">Answer inputs</h2>
      <div className="grid gap-6 lg:grid-cols-2">
        {DEMOS.map((d) => (
          <Demo key={d.title} {...d} />
        ))}
      </div>
    </div>
  );
}

function Demo({ title, input }: { title: string; input: ItemInput }) {
  const [response, setResponse] = useState('');
  const [submitted, setSubmitted] = useState<string>();
  return (
    <Card>
      <h3 className="mb-4 font-bold text-slate-800">{title}</h3>
      <AnswerInput
        input={input}
        value={response}
        onChange={setResponse}
        onSubmit={() => setSubmitted(response)}
      />
      <p className="mt-4 text-sm text-slate-600">
        Response: <code data-testid={`response-${input.type}`}>{JSON.stringify(response)}</code>
        {submitted !== undefined ? <> · submitted {JSON.stringify(submitted)}</> : null}
      </p>
    </Card>
  );
}
