import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import type { ReviewWorksheet } from '@mathscript/shared';
import { Button, LoadError, Loading } from '../components/ui';
import { useWorksheetBatch, useWorksheetReview } from '../worksheets/api';
import { PrintableWorksheet } from './PrintableWorksheet';

/** T9.1/T9.2: `/print/worksheets/:id` and `/print/worksheets/:id/key`. */
export function PrintWorksheetPage({ withKey = false }: { withKey?: boolean }) {
  const { worksheetId = '' } = useParams();
  const query = useWorksheetReview(worksheetId);
  if (query.isPending) return <Loading />;
  if (query.error) return <LoadError error={query.error} retry={() => query.refetch()} />;
  const ws = query.data.worksheet;
  return (
    <PrintFrame
      withKey={withKey}
      other={withKey ? `/print/worksheets/${ws.id}` : `/print/worksheets/${ws.id}/key`}
      worksheets={[ws]}
    />
  );
}

/** T9.1: `/print/batch/:batchId` (and `/key`): every student's worksheet, one per page. */
export function PrintBatchPage({ withKey = false }: { withKey?: boolean }) {
  const { batchId = '' } = useParams();
  const query = useWorksheetBatch(batchId);
  if (query.isPending) return <Loading />;
  if (query.error) return <LoadError error={query.error} retry={() => query.refetch()} />;
  return (
    <PrintFrame
      withKey={withKey}
      other={withKey ? `/print/batch/${batchId}` : `/print/batch/${batchId}/key`}
      worksheets={query.data.worksheets}
    />
  );
}

function PrintFrame({
  withKey,
  other,
  worksheets,
}: {
  withKey: boolean;
  other: string;
  worksheets: ReviewWorksheet[];
}) {
  return (
    <div className="space-y-6 print:space-y-0">
      <Toolbar>
        <button
          type="button"
          onClick={() => history.back()}
          className="text-sm font-semibold text-indigo-700 hover:underline"
        >
          ← Back
        </button>
        <p className="grow text-slate-600">
          {withKey ? 'Answer key' : 'Worksheet'}
          {worksheets.length > 1 ? `s for ${worksheets.length} students, one per page` : ''}
        </p>
        <Link to={other} className="text-sm font-semibold text-indigo-700 hover:underline">
          {withKey ? 'Show the worksheet' : 'Show the answer key'}
        </Link>
        <Button onClick={() => window.print()}>Print</Button>
      </Toolbar>
      {worksheets.map((ws) => (
        <PrintableWorksheet key={ws.id} worksheet={ws} withKey={withKey} />
      ))}
    </div>
  );
}

function Toolbar({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 print:hidden">
      {children}
    </div>
  );
}
