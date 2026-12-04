'use client';
import Link from 'next/link';
import ComparisonAreaNote from '@/components/ComparisonAreaNote';
import { useEffect, useState } from 'react';
import { clearCompare, removeFromCompare, useCompareIds } from '@/components/CompareBasket';
import { confidence, eok, ratioVerdict, shortDong } from '@/lib/format';

interface CompareUnit {
  unit_type_id: string; announcement_id: string; name: string; dong: string | null; supply_address: string | null; notice_date: string | null;
  begin_date: string | null; receipt_end: string | null; winner_date: string | null; move_in_ym: string | null;
  house_type: string; area: string | null; supply_area_m2: string | null; max_price_won: string | null; general: number | null; special: number | null;
  comparison_status: string; status_reason: string; trade_count: string | null; median_price_won: string | null; period_start: string | null; period_end: string | null; area_basis: string;
}

export default function ComparePage() {
  const ids = useCompareIds();
  const [units, setUnits] = useState<CompareUnit[] | null>(null);
  const [mounted, setMounted] = useState(false);
  const key = ids.join(',');
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!mounted) return;               // 서버 스냅샷(빈 목록)으로 "0개"가 깜빡이지 않게 한다
    if (!key) { setUnits([]); return; }
    setUnits(null);
    let alive = true;
    fetch(`/api/compare?ids=${key}`).then(r => r.json()).then((d: { units: CompareUnit[] }) => { if (alive) setUnits(d.units); }).catch(() => alive && setUnits([]));
    return () => { alive = false; };
  }, [key, mounted]);

  const ratios = (units ?? []).map(u => u.max_price_won && u.median_price_won ? Number(u.max_price_won) / Number(u.median_price_won) : null);
  const validRatios = ratios.filter((r): r is number => r !== null);
  const best = validRatios.length > 1 ? Math.min(...validRatios) : null;
  const prices = (units ?? []).map(u => u.max_price_won ? Number(u.max_price_won) : null);
  const cheapest = prices.filter((p): p is number => p !== null).length > 1 ? Math.min(...prices.filter((p): p is number => p !== null)) : null;

  const rows: { label: string; cell: (u: CompareUnit, i: number) => React.ReactNode }[] = [
    { label: '분양가', cell: (u, i) => <b style={{ fontSize: 18 }}>{eok(u.max_price_won, 2)}{cheapest !== null && prices[i] === cheapest && <span className="chip chip-lo" style={{ marginLeft: 6 }}>가장 낮음</span>}</b> },
    { label: '주변 거래 중앙값', cell: u => <>{eok(u.median_price_won, 2)}<ComparisonAreaNote areaBasis={u.area_basis} status={u.comparison_status} median={u.median_price_won} /></> },
    { label: '주변 대비', cell: (u, i) => {
      const r = ratios[i] ?? null; const v = ratioVerdict(r);
      return <><span className={`chip chip-${v.tone}`}>{r !== null ? `${r.toFixed(2)}배` : '비교 불가'}</span>{best !== null && r === best && <span className="chip chip-accent" style={{ marginLeft: 6 }}>주변 대비 가장 낮음</span>}<div className="xs muted">{v.text}</div></>;
    } },
    { label: '표본', cell: u => { const c = confidence(u.trade_count === null ? null : Number(u.trade_count)); return <span className={`chip chip-${c.tone}`}>{c.label}</span>; } },
    { label: '전용면적', cell: u => <>{u.area ? `${Number(u.area).toFixed(2)}㎡` : '—'} <span className="xs muted">{u.area_basis === 'verified' ? '공고 확인' : u.area_basis === 'inferred' ? '추정' : '미확인'}</span></> },
    { label: '공급 세대', cell: u => `일반 ${u.general ?? '—'} · 특별 ${u.special ?? '—'}` },
    { label: '청약 접수', cell: u => u.begin_date ? `${u.begin_date} ~ ${u.receipt_end ?? ''}` : '—' },
    { label: '당첨자 발표', cell: u => u.winner_date ?? '—' },
    { label: '입주 예정', cell: u => u.move_in_ym ? `${u.move_in_ym.slice(0, 4)}.${u.move_in_ym.slice(4)}` : '—' },
    { label: '비교 기간', cell: u => <span className="xs">{u.period_start ? `${u.period_start} ~ ${u.period_end}` : '—'}</span> },
  ];

  return (
    <>
      <h1>후보 비교함</h1>
      <p className="sub">관심 있는 주택형을 최대 4개까지 담아 나란히 비교하세요. 비교함은 이 브라우저에만 저장됩니다.</p>
      {!mounted ? <div className="card empty">불러오는 중…</div> : ids.length === 0 ? (
        <div className="card empty">
          <img src="/brand/empty.webp" alt="" width={140} height={140} />
          아직 담은 주택형이 없어요.<br />공고 상세에서 <b>+ 비교함에 담기</b>를 눌러 보세요.
          <div style={{ marginTop: 14 }}><Link className="btn btn-primary" href="/">공고 찾기</Link></div>
        </div>
      ) : units === null ? <div className="card empty">불러오는 중…</div> : (
        <div className="card section">
          <div className="section-head"><h2>{units.length}개 주택형</h2><button className="btn btn-sm" onClick={clearCompare}>비우기</button></div>
          <div className="scroll cmp-table-wrap">
            <table className="cmp-table">
              <thead>
                <tr><th />{units.map(u => (
                  <th key={u.unit_type_id} style={{ background: '#fff' }}>
                    <Link href={`/announcements/${u.announcement_id}?unit=${u.unit_type_id}`} style={{ fontSize: 15, fontWeight: 800, color: 'var(--ink)' }}>{u.name}</Link>
                    <div className="xs muted" style={{ fontWeight: 500 }}>{shortDong(u.dong) || u.supply_address} · {u.area ? `${Math.round(Number(u.area))}㎡` : u.house_type} {u.house_type.replace(/^[0-9.]+/, '')}</div>
                    <button className="btn btn-sm" style={{ marginTop: 6 }} onClick={() => removeFromCompare(u.unit_type_id)}>빼기</button>
                  </th>
                ))}</tr>
              </thead>
              <tbody>{rows.map(row => (
                <tr key={row.label}><th>{row.label}</th>{units.map((u, i) => <td key={u.unit_type_id}>{row.cell(u, i)}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
          <div className="cmp-cards">
            {units.map((u, i) => (
              <div key={u.unit_type_id} className="card cmp-card">
                <div className="section-head" style={{ marginBottom: 10 }}>
                  <div>
                    <Link href={`/announcements/${u.announcement_id}?unit=${u.unit_type_id}`} style={{ fontSize: 16, fontWeight: 800, color: 'var(--ink)' }}>{u.name}</Link>
                    <div className="xs muted">{shortDong(u.dong) || u.supply_address} · {u.area ? `${Math.round(Number(u.area))}㎡` : u.house_type} {u.house_type.replace(/^[0-9.]+/, '')}</div>
                  </div>
                  <button className="btn btn-sm" onClick={() => removeFromCompare(u.unit_type_id)}>빼기</button>
                </div>
                <dl className="kv">{rows.map(row => <div key={row.label} style={{ display: 'contents' }}><dt>{row.label}</dt><dd>{row.cell(u, i)}</dd></div>)}</dl>
              </div>
            ))}
          </div>
          <p className="xs muted" style={{ marginBottom: 0 }}>공고마다 비교 기준일(모집공고일)이 다르므로, 시점이 크게 다른 공고끼리는 배율 위주로 비교하세요.</p>
        </div>
      )}
    </>
  );
}
