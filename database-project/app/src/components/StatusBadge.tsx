import { statusMeta, type ComparisonStatus } from '@/lib/format';

export function StatusBadge({ status, title }: { status: ComparisonStatus; title?: string }) {
  const meta = statusMeta[status];
  return <span className={`chip chip-${meta.tone}`} title={title ?? meta.help}>{meta.label}</span>;
}

export function StatusLegend() {
  return (
    <div className="legend-row">
      {(Object.keys(statusMeta) as ComparisonStatus[]).map(status => (
        <span key={status}><StatusBadge status={status} /> {statusMeta[status].help}</span>
      ))}
    </div>
  );
}
