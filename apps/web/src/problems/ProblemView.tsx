import type { PromptPart, Problem, Visual } from '@mathscript/generators';
import { MathText } from './MathText';
import { BaseTenVisual } from './visuals/BaseTenVisual';
import { NumberLineVisual } from './visuals/NumberLineVisual';
import { ObjectsVisual } from './visuals/ObjectsVisual';
import { TenFrameVisual } from './visuals/TenFrameVisual';

/** T5.10: renders a problem's prompt (text, KaTeX math, and visuals) on screen and in print. */
export function ProblemView({ problem, size = 'lg' }: { problem: Problem; size?: 'lg' | 'md' }) {
  return <PromptParts parts={problem.prompt} size={size} />;
}

export function PromptParts({ parts, size = 'lg' }: { parts: PromptPart[]; size?: 'lg' | 'md' }) {
  return (
    <div className={`space-y-3 text-slate-900 ${size === 'lg' ? 'text-2xl' : 'text-lg'}`}>
      {parts.map((part, i) => (
        <PromptPartView key={i} part={part} />
      ))}
    </div>
  );
}

function PromptPartView({ part }: { part: PromptPart }) {
  switch (part.type) {
    case 'text':
      return <p>{part.value}</p>;
    case 'math':
      return (
        <p>
          <MathText latex={part.latex} />
        </p>
      );
    case 'visual':
      return (
        <div className="py-1">
          <VisualView visual={part.visual} />
        </div>
      );
    default:
      return null;
  }
}

/** Picks the SVG component for a visual; a kind this build doesn't know gets a placeholder. */
export function VisualView({ visual }: { visual: Visual }) {
  switch (visual.kind) {
    case 'objects':
      return <ObjectsVisual visual={visual} />;
    case 'numberLine':
      return <NumberLineVisual visual={visual} />;
    case 'tenFrame':
      return <TenFrameVisual visual={visual} />;
    case 'baseTen':
      return <BaseTenVisual visual={visual} />;
    default:
      return (
        <div
          role="img"
          aria-label="Picture not available"
          className="rounded-xl border-2 border-dashed border-slate-300 p-4 text-center text-base text-slate-500"
        >
          Picture not available ({(visual as { kind?: string }).kind ?? 'unknown'})
        </div>
      );
  }
}
