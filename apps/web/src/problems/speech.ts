// T8.5: turning a rendered problem into words for the "read aloud" button.

const WORDS: [RegExp, string][] = [
  [/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, ' $1 over $2 '],
  [/\\(times|cdot)/g, ' times '],
  [/\\div/g, ' divided by '],
  [/\\(le|leq)\b/g, ' is less than or equal to '],
  [/\\(ge|geq)\b/g, ' is greater than or equal to '],
  [/\\(neq|ne)\b/g, ' is not equal to '],
  [/\\(square|Box|_+)/g, ' blank '],
  [/\\[,;:! ]/g, ' '],
  [/\\[a-zA-Z]+/g, ' '],
  [/[{}]/g, ' '],
  [/</g, ' is less than '],
  [/>/g, ' is greater than '],
  [/=/g, ' equals '],
  [/\+/g, ' plus '],
  [/(\d)\s*[-−]\s*(?=\d)/g, '$1 minus '],
  [/(^|[\s(])[-−](?=\d)/g, '$1negative '],
  [/[-−]/g, ' minus '],
  [/\?/g, ' what '],
];

/** "4 + 1 = \, ?" → "4 plus 1 equals what". */
export function latexToSpeech(latex: string): string {
  let s = latex;
  for (const [pattern, words] of WORDS) s = s.replace(pattern, words);
  return s.replace(/\s+/g, ' ').trim();
}

/**
 * Reads a rendered prompt in order: text as written, pictures by their labels, and math from the
 * TeX source KaTeX keeps in its MathML annotation.
 */
export function speechForElement(root: Element): string {
  const out: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.trim();
      if (text) out.push(text);
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.getAttribute('aria-hidden') === 'true') return;
    if (node.getAttribute('role') === 'img') {
      const label = node.getAttribute('aria-label');
      if (label) out.push(`${label}.`);
      return;
    }
    if (node.classList.contains('katex')) {
      const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
      if (tex) out.push(latexToSpeech(tex));
      return;
    }
    node.childNodes.forEach(walk);
  };
  walk(root);
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export function speak(text: string) {
  if (!canSpeak() || !text) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 0.9;
  window.speechSynthesis.speak(utterance);
}
