import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { VOUCHER_KIND_LABELS, type VoucherKind } from '@vahi/contracts';
import { useState } from 'react';
import { useKeys, useSession } from '../../app/session.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { Button } from '../../ui/primitives/Button.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import styles from './Settings.module.css';

interface Series {
  id: string;
  kind: VoucherKind;
  prefix: string;
  suffix: string;
  padding: number;
  nextNumber: number;
  resetPolicy: string;
  isActive: boolean;
  financialYear: string;
  preview: string;
}

/**
 * Document numbering.
 *
 * The prefix and padding are cosmetic and may be changed — but only before the
 * series has issued anything. Rule 46 wants a consecutive run within the
 * financial year, and two prefixes inside one series look like two series to
 * whoever audits it.
 *
 * The counter itself is never editable. Letting someone set it by hand is how a
 * gap or a duplicate appears in a run an officer will later ask about, and no
 * legitimate need is served by it that waiting for the year to reset does not.
 */
export function NumberingSettings() {
  const keys = useKeys();
  const queryClient = useQueryClient();
  const { context } = useSession();
  const companyId = context?.activeCompanyId ?? null;

  const { data } = useQuery({
    queryKey: [...keys.scope, 'numbering'],
    queryFn: () => api.get<{ items: Series[] }>(`/companies/${companyId}/numbering`),
    enabled: Boolean(companyId),
  });

  const series = data?.items ?? [];

  return (
    <div className={styles.sections} data-enter>
      <Surface role="panel" className={styles.section}>
        <h2 className={styles.sectionTitle}>Document numbering</h2>
        <p className={styles.lead}>
          A series per document type per financial year. Numbers are allocated at
          the moment a document posts, under a lock, so a failed save returns the
          number instead of leaving a hole.
        </p>

        {series.length === 0 ? (
          <p className={styles.regMeta}>
            No series yet. One is created the first time you post each kind of
            document, so there is nothing to configure in advance.
          </p>
        ) : (
          <table className={styles.seriesTable} data-stack role="table">
            <caption className="sr-only">Numbering series</caption>
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">Document</th>
                <th role="columnheader" scope="col">Year</th>
                <th role="columnheader" scope="col">Next number</th>
                <th role="columnheader" scope="col">Issued</th>
                <th role="columnheader" scope="col" />
              </tr>
            </thead>
            <tbody role="rowgroup">
              {series.map((entry) => (
                <SeriesRow
                  key={entry.id}
                  series={entry}
                  companyId={companyId}
                  onSaved={() =>
                    queryClient.invalidateQueries({ queryKey: [...keys.scope, 'numbering'] })
                  }
                />
              ))}
            </tbody>
          </table>
        )}
      </Surface>
    </div>
  );
}

function SeriesRow({
  series,
  companyId,
  onSaved,
}: {
  readonly series: Series;
  readonly companyId: string | null;
  readonly onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [prefix, setPrefix] = useState(series.prefix);
  const [padding, setPadding] = useState(series.padding);
  const [error, setError] = useState<string | null>(null);

  // Once a document carries the prefix, it is part of the audit trail.
  const issued = series.nextNumber - 1;
  const locked = issued > 0;

  const save = useMutation({
    mutationFn: () =>
      api.patch(`/companies/${companyId}/numbering/${series.id}`, {
        ...(locked ? {} : { prefix }),
        padding,
      }),
    onSuccess: () => {
      setEditing(false);
      setError(null);
      onSaved();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Could not save that.'),
  });

  return (
    <tr role="row">
      <td role="cell" data-slot="title">{VOUCHER_KIND_LABELS[series.kind] ?? series.kind}</td>
      <td role="cell" data-label="Year" data-numeric>{series.financialYear}</td>
      <td role="cell" data-label="Next">
        {editing ? (
          <div className={styles.seriesEdit}>
            <input
              className={styles.seriesInput}
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              disabled={locked}
              aria-label="Prefix"
              size={12}
            />
            <input
              className={styles.seriesInput}
              type="number"
              min={1}
              max={10}
              value={padding}
              onChange={(e) => setPadding(Number(e.target.value))}
              aria-label="Padding"
              size={3}
            />
          </div>
        ) : (
          <span data-numeric>{series.preview}</span>
        )}
      </td>
      <td role="cell" data-label="Issued" data-numeric>{issued}</td>
      <td role="cell" className={styles.seriesActions}>
        {editing ? (
          <>
            <Button size="sm" onClick={() => { setEditing(false); setError(null); }}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
              Save
            </Button>
          </>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            Edit
          </Button>
        )}
        {locked && editing && (
          <span className={styles.locked}>
            {issued} document{issued === 1 ? '' : 's'} already carry this prefix, so it cannot
            change until the series resets next year.
          </span>
        )}
        {error && <span className={styles.rowError}>{error}</span>}
      </td>
    </tr>
  );
}
