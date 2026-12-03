import katex from 'katex';
import 'katex/dist/katex.min.css';
import { useMemo } from 'react';

/** KaTeX math. Bad LaTeX shows in red instead of throwing; `trust` stays off (no links or HTML). */
export function MathText({ latex, display = false }: { latex: string; display?: boolean }) {
  const html = useMemo(
    () => katex.renderToString(latex, { throwOnError: false, displayMode: display, trust: false }),
    [latex, display],
  );
  return <span className="math" dangerouslySetInnerHTML={{ __html: html }} />;
}
