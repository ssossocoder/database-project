import { comparisonAreaNote } from '@/lib/format';

export default function ComparisonAreaNote({
  areaBasis,
  status,
  median,
}: {
  areaBasis: string | null | undefined;
  status: string | null | undefined;
  median: string | number | null | undefined;
}) {
  const text = comparisonAreaNote(areaBasis, status, median);
  if (!text) return null;

  return <div style={{ marginTop: 4 }}><span className="chip chip-warn">{text}</span></div>;
}
