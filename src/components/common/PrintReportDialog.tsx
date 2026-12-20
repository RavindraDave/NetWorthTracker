import { useId, useState, type FormEvent } from 'react';
import type { Goal, Snapshot, UserPreferences } from '../../types';
import { printSnapshotReport, type ReportOptions } from '../../utils/printReport';
import { Modal } from './Modal';

interface Props {
  snapshot: Snapshot;
  snapshots: Snapshot[];
  goals: Goal[];
  baseCurrency: string;
  numberFormat?: UserPreferences['numberFormat'];
  onClose: () => void;
}

export function PrintReportDialog({ snapshot, snapshots, goals, baseCurrency, numberFormat, onClose }: Props) {
  const titleId = useId();
  const [mode, setMode] = useState<ReportOptions['mode']>('shareable');
  const [includeCashFlow, setIncludeCashFlow] = useState(false);
  const [includeGoals, setIncludeGoals] = useState(true);
  const [includeGoalNames, setIncludeGoalNames] = useState(false);
  const [includeNotes, setIncludeNotes] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const preview = (e: FormEvent) => {
    e.preventDefault();
    const opened = printSnapshotReport(snapshot, baseCurrency, numberFormat, {
      mode, goals: includeGoals ? goals : [], snapshots, includeCashFlow,
      includeGoalNames: includeGoals && includeGoalNames,
      includeNotes: mode === 'detailed' && includeNotes,
    });
    setBlocked(!opened);
    if (opened) onClose();
  };

  return (
    <Modal onClose={onClose} aria-labelledby={titleId}>
      <form onSubmit={preview} style={{ display: 'grid', gap: '0.85rem' }}>
        <h2 id={titleId}>Print WealthPulse report</h2>
        <p className="text-muted">Snapshot: {snapshot.month} · {baseCurrency}. Review the preview before sharing financial figures.</p>
        <fieldset style={{ display: 'grid', gap: '0.5rem', padding: '0.65rem' }}>
          <legend>Report detail</legend>
          <label><input type="radio" name={titleId} checked={mode === 'shareable'} onChange={() => setMode('shareable')} /> Shareable summary (no holding or account names)</label>
          <label><input type="radio" name={titleId} checked={mode === 'detailed'} onChange={() => setMode('detailed')} /> Detailed report (includes itemized holdings and debt)</label>
        </fieldset>
        <label><input type="checkbox" checked={includeCashFlow} onChange={e => setIncludeCashFlow(e.target.checked)} /> Include income, spending and savings-based estimates</label>
        {goals.length > 0 && <>
          <label><input type="checkbox" checked={includeGoals} onChange={e => setIncludeGoals(e.target.checked)} /> Include goal and FIRE figures</label>
          <label><input type="checkbox" disabled={!includeGoals} checked={includeGoals && includeGoalNames} onChange={e => setIncludeGoalNames(e.target.checked)} /> Show goal and milestone names</label>
        </>}
        {mode === 'detailed' && snapshot.notes && (
          <label><input type="checkbox" checked={includeNotes} onChange={e => setIncludeNotes(e.target.checked)} /> Include private snapshot notes</label>
        )}
        {blocked && <p role="alert">The browser blocked the preview. Allow pop-ups for WealthPulse and try again.</p>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
          <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary">Open preview</button>
        </div>
      </form>
    </Modal>
  );
}
