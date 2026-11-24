// 서버에서 그리는 단일 계열 SVG 차트. 각 막대·점에 <title>로 값 툴팁을 단다(표 보기는 아래 거래 목록).
import { eok } from '@/lib/format';

const W = 640;

function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || 1;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) ?? step0;
  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + 1e-9; v += step) ticks.push(v);
  return ticks;
}

/** 거래가격 분포 + 분양가·중앙값 기준선 */
export function PriceHistogram({ prices, price, median }: { prices: number[]; price: number | null; median: number | null }) {
  if (prices.length === 0) return null;
  const H = 210, padL = 8, padR = 8, padT = 34, padB = 34;
  const lo = Math.min(...prices, price ?? Infinity, median ?? Infinity);
  const hi = Math.max(...prices, price ?? -Infinity, median ?? -Infinity);
  const ticks = niceTicks(lo, hi, 5);
  const x0 = Math.min(lo, ticks[0]!), x1 = Math.max(hi, ticks.at(-1)!) * 1.0001;
  const binCount = Math.min(18, Math.max(6, Math.round(Math.sqrt(prices.length) * 1.6)));
  const width = (x1 - x0) / binCount;
  const bins = Array.from({ length: binCount }, (_, i) => ({ from: x0 + i * width, to: x0 + (i + 1) * width, n: 0 }));
  for (const p of prices) bins[Math.min(binCount - 1, Math.floor((p - x0) / width))]!.n++;
  const maxN = Math.max(...bins.map(b => b.n));
  const sx = (v: number) => padL + ((v - x0) / (x1 - x0)) * (W - padL - padR);
  const sy = (n: number) => H - padB - (n / maxN) * (H - padT - padB);
  const bw = (W - padL - padR) / binCount;
  const labelX = (v: number) => Math.min(W - 60, Math.max(60, sx(v)));
  const close = price !== null && median !== null && Math.abs(sx(price) - sx(median)) < 110;
  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`주변 거래 ${prices.length}건의 가격 분포`}>
        <line className="axis" x1={padL} x2={W - padR} y1={H - padB} y2={H - padB} />
        {bins.map((b, i) => b.n > 0 && (
          <rect key={i} className="bar" x={sx(b.from) + 1} y={sy(b.n)} width={Math.max(1, bw - 2)} height={H - padB - sy(b.n)} rx={3}>
            <title>{`${eok(b.from, 1)} ~ ${eok(b.to, 1)}: ${b.n}건`}</title>
          </rect>
        ))}
        {ticks.map(t => <text key={t} x={sx(t)} y={H - padB + 16} textAnchor="middle">{eok(t, 0)}</text>)}
        {median !== null && <>
          <line className="ref" x1={sx(median)} x2={sx(median)} y1={padT - 6} y2={H - padB} />
          <text className="lbl" x={labelX(median)} y={close && price !== null && price < median ? padT - 22 : padT - 10} textAnchor="middle">주변 중앙값 {eok(median, 1)}</text>
        </>}
        {price !== null && <>
          <line className="ref-price" x1={sx(price)} x2={sx(price)} y1={padT - 6} y2={H - padB} />
          <text className="lbl" style={{ fill: 'var(--hi)' }} x={labelX(price)} y={close && median !== null && price >= median ? padT - 22 : padT - 10} textAnchor="middle">분양가 {eok(price, 1)}</text>
        </>}
      </svg>
      <div className="legend-row">
        <span><i style={{ background: '#8ea8e8', height: 10 }} />거래 건수(막대에 마우스를 올리면 구간별 건수)</span>
        <span><i style={{ background: 'var(--hi)' }} />분양가</span>
        <span><i style={{ background: 'var(--ink)' }} />주변 거래 중앙값</span>
      </div>
    </figure>
  );
}

/** 월별 중앙값 추이 + 분양가 기준선 */
export function MonthlyTrend({ points, price }: { points: { ym: string; median: number; n: number }[]; price: number | null }) {
  if (points.length < 2) return null;
  const H = 190, padL = 46, padR = 12, padT = 18, padB = 28;
  const values = points.map(p => p.median).concat(price !== null ? [price] : []);
  const ticks = niceTicks(Math.min(...values) * 0.95, Math.max(...values) * 1.03, 4);
  const y0 = Math.min(ticks[0]!, Math.min(...values)), y1 = Math.max(ticks.at(-1)!, Math.max(...values));
  const sx = (i: number) => padL + (i / (points.length - 1)) * (W - padL - padR);
  const sy = (v: number) => H - padB - ((v - y0) / (y1 - y0)) * (H - padT - padB);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(p.median).toFixed(1)}`).join(' ');
  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="월별 거래 중앙값 추이">
        {ticks.map(t => <g key={t}><line className="grid" x1={padL} x2={W - padR} y1={sy(t)} y2={sy(t)} /><text x={padL - 6} y={sy(t) + 4} textAnchor="end">{eok(t, 0)}</text></g>)}
        {price !== null && <><line className="ref-price" x1={padL} x2={W - padR} y1={sy(price)} y2={sy(price)} /><text className="lbl" style={{ fill: 'var(--hi)' }} x={W - padR} y={sy(price) - 6} textAnchor="end">분양가 {eok(price, 1)}</text></>}
        <path className="line" d={d} />
        {points.map((p, i) => (
          <g key={p.ym}>
            <circle className="pt" cx={sx(i)} cy={sy(p.median)} r={p.n >= 3 ? 4 : 3} opacity={p.n >= 3 ? 1 : 0.5} />
            <circle className="hit" cx={sx(i)} cy={sy(p.median)} r={12}><title>{`${p.ym.slice(0, 4)}.${p.ym.slice(4)} 중앙값 ${eok(p.median, 2)} (${p.n}건)`}</title></circle>
            {(i === 0 || i === points.length - 1 || i === Math.floor(points.length / 2)) && <text x={sx(i)} y={H - 8} textAnchor="middle">{`${p.ym.slice(2, 4)}.${p.ym.slice(4)}`}</text>}
          </g>
        ))}
      </svg>
      <div className="legend-row">
        <span><i style={{ background: 'var(--accent)' }} />월별 거래 중앙값(흐린 점은 거래 3건 미만)</span>
        <span><i style={{ background: 'var(--hi)' }} />분양가</span>
      </div>
    </figure>
  );
}
