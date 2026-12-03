import { useEffect, useId, useRef } from 'react';
import { LoadError, Loading } from '../components/ui';
import { canSpeak, speak, speechForElement } from '../problems/speech';
import { useLesson } from './api';
import { LessonView } from './LessonView';

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * T10.3: a skill's lesson over the worksheet. Escape or the close button returns to the
 * worksheet; focus stays inside while it's open and goes back where it was afterwards.
 */
export function LessonDialog({
  skillId,
  heading,
  closeLabel,
  onClose,
}: {
  skillId: string;
  heading: string;
  closeLabel: string;
  onClose: () => void;
}) {
  const query = useLesson(skillId);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const headingId = useId();
  const titleId = useId();

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      before?.focus();
    };
  }, []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab' || !panelRef.current) return;
    const items = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items.at(-1);
    if (!first || !last) return;
    if (
      e.shiftKey &&
      (document.activeElement === first || document.activeElement === panelRef.current)
    ) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-6">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-3xl bg-white shadow-xl focus:outline-none sm:rounded-3xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <p id={headingId} className="text-2xl font-bold text-amber-700">
            <span aria-hidden="true">💡 </span>
            {heading}
          </p>
          {canSpeak() && query.data ? (
            <button
              type="button"
              onClick={() => bodyRef.current && speak(speechForElement(bodyRef.current))}
              className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-xl ring-1 ring-amber-300 hover:bg-amber-200 focus:ring-4 focus:ring-amber-200 focus:outline-none"
              aria-label="Read the lesson aloud"
              title="Read aloud"
            >
              <span aria-hidden="true">🔊</span>
            </button>
          ) : null}
        </div>
        <div ref={bodyRef} className="overflow-y-auto px-6 py-5">
          {query.isPending ? (
            <Loading />
          ) : query.error ? (
            <LoadError error={query.error} retry={() => query.refetch()} />
          ) : (
            <LessonView lesson={query.data.lesson} titleId={titleId} />
          )}
        </div>
        <div className="flex justify-center border-t border-slate-200 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-14 rounded-2xl bg-indigo-600 px-8 py-3 text-2xl font-bold text-white hover:bg-indigo-700 focus:ring-4 focus:ring-indigo-300 focus:outline-none"
          >
            {closeLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
