import { useState } from 'react';
import { SkillBrowser } from '../skills/SkillBrowser';
import { Card } from '../components/ui';

/**
 * The skill catalog for adults, and the demo page for the SkillBrowser (T4.5). "Try selecting"
 * shows the select mode that worksheet creation (P7) uses.
 */
export function SkillCatalogPage() {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold text-slate-800">Skill catalog</h2>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={selecting}
            onChange={(e) => setSelecting(e.target.checked)}
            className="h-5 w-5 rounded border-slate-300"
          />
          Try selecting skills
        </label>
      </div>
      <p className="text-slate-600">
        Skills follow the Common Core standards. Skills marked “Coming soon” don’t have practice
        problems yet.
      </p>
      {selecting ? (
        <Card className="py-3">
          <p role="status" className="text-slate-700">
            {selected.size} {selected.size === 1 ? 'skill' : 'skills'} selected
          </p>
        </Card>
      ) : null}
      <SkillBrowser
        mode={selecting ? 'select' : 'browse'}
        selected={selected}
        onSelectedChange={setSelected}
      />
    </div>
  );
}
