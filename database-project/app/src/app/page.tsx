import Link from 'next/link';
import { sql } from '@/lib/server/db';
import { dday, eok, num, phaseLabel, shortDong, type Phase } from '@/lib/format';

export const dynamic = 'force-dynamic';

type SearchParams = Promise<Record<string, string | undefined>>;

interface Row {
  id: string; name: string; supply_address: string | null; phase: Phase; today: string; notice_date: string | null;
  begin_date: string | null; receipt_end: string | null; winner_date: string | null; dong: string | null; addr_ok: boolean | null;
  units: string; comparable: string; min_price: string | null; max_price: string | null; areas: number[] | null;
  ratio_min: string | null; ratio_max: string | null; trades: string | null; supported: boolean;
}

const regions: Record<string, string> = { focus: '관악·동작·금천', seoul: '서울', capital: '수도권', all: '전국' };
const tabs: Record<string, string> = { all: '전체', open: '접수 중', upcoming: '접수 예정', closed: '지난 공고' };
const sizes: Record<string, string> = { '': '전체 평형', s: '60㎡ 미만', m: '60~85㎡', l: '85㎡ 초과' };

export default async function HomePage({ searchParams }: { searchParams: SearchParams }) {
  const p = await searchParams;
  const region = p.region && regions[p.region] ? p.region : 'focus';
  const tab = p.tab && tabs[p.tab] ? p.tab : 'all';
  const size = p.size && sizes[p.size] !== undefined ? p.size : '';
  const budget = p.budget && /^\d+(\.\d+)?$/.test(p.budget) ? Number(p.budget) : null;
  const keyword = (p.q ?? '').trim().slice(0, 40);
  const limit = Math.min(Number(p.limit) || 24, 300);

  // 공고 1행 = 주택형 비교 결과의 요약. 비교는 각 공고의 모집공고일을 기준일로 한다(unit_comparison()).
  const rows = await sql<Row>(`
    WITH today AS (SELECT (now() AT TIME ZONE 'Asia/Seoul')::date AS d),
    c AS (SELECT * FROM unit_comparison()),
    covered AS (SELECT DISTINCT sgg_code FROM apartment_trade),
    u AS (SELECT *, coalesce(exclusive_area_m2, substring(house_type from '^0*([0-9]+\\.[0-9]+)')::numeric) AS area FROM unit_type)
    SELECT a.id, a.name, a.supply_address, t.d AS today, a.notice_date, a.receipt_end, a.winner_date,
           coalesce(a.special_receipt_begin, a.receipt_begin) AS begin_date,
           CASE WHEN coalesce(a.special_receipt_begin, a.receipt_begin) > t.d THEN 'upcoming'
                WHEN a.receipt_end >= t.d THEN 'open' ELSE 'closed' END AS phase,
           r.full_name AS dong, am.status = 'matched' AS addr_ok,
           coalesce(left(am.region_code, 5) IN (SELECT sgg_code FROM covered), false) AS supported,
           count(u.id) AS units,
           count(*) FILTER (WHERE c.comparison_status = 'comparable') AS comparable,
           min(u.max_price_won) AS min_price, max(u.max_price_won) AS max_price,
           array_agg(DISTINCT round(u.area)::int ORDER BY round(u.area)::int) FILTER (WHERE u.area IS NOT NULL) AS areas,
           min(u.max_price_won / c.median_price_won) FILTER (WHERE c.comparison_status = 'comparable') AS ratio_min,
           max(u.max_price_won / c.median_price_won) FILTER (WHERE c.comparison_status = 'comparable') AS ratio_max,
           sum(c.trade_count) AS trades
    FROM announcement a CROSS JOIN today t
    LEFT JOIN address_match am ON am.announcement_id = a.id AND am.is_current
    LEFT JOIN region r ON r.region_code = am.region_code
    LEFT JOIN u ON u.announcement_id = a.id
    LEFT JOIN c ON c.unit_type_id = u.id
    WHERE CASE $1 WHEN 'focus' THEN left(am.region_code, 5) IN (SELECT sgg_code FROM covered)
                  WHEN 'seoul' THEN a.supply_address LIKE '서울%'
                  WHEN 'capital' THEN a.supply_address ~ '^(서울|경기|인천)'
                  ELSE true END
      AND ($2::text = '' OR a.name ILIKE '%' || $2 || '%' OR a.supply_address ILIKE '%' || $2 || '%')
    GROUP BY a.id, t.d, r.full_name, am.status, am.region_code
    HAVING ($3::numeric IS NULL OR min(u.max_price_won) <= $3::numeric * 100000000)
       AND ($4::text = '' OR bool_or(CASE $4 WHEN 's' THEN u.area < 60 WHEN 'm' THEN u.area >= 60 AND u.area <= 85.99 ELSE u.area > 85.99 END))
    ORDER BY CASE WHEN coalesce(a.special_receipt_begin, a.receipt_begin) > t.d THEN 1 WHEN a.receipt_end >= t.d THEN 0 ELSE 2 END,
             CASE WHEN a.receipt_end >= t.d THEN coalesce(a.special_receipt_begin, a.receipt_begin) END ASC NULLS LAST,
             a.notice_date DESC NULLS LAST, a.id DESC`, [region, keyword, budget, size]);

  const counts = { all: rows.length, open: 0, upcoming: 0, closed: 0 } as Record<string, number>;
  rows.forEach(r => counts[r.phase]!++);
  const visible = (tab === 'all' ? rows : rows.filter(r => r.phase === tab));
  const shown = visible.slice(0, limit);
  const qs = (patch: Record<string, string>) => {
    const next = new URLSearchParams({ region, tab, size, budget: budget?.toString() ?? '', q: keyword, ...patch });
    for (const [k, v] of [...next.entries()]) if (!v || (k === 'region' && v === 'focus') || (k === 'tab' && v === 'all')) next.delete(k);
    const s = next.toString();
    return s ? `/?${s}` : '/';
  };

  return (
    <>
      <section className="hero">
        <div>
          <h1>이 분양가,<br />주변 시세와 비교하면?</h1>
          <p className="sub">청약 공고의 주택형별 분양가를 <b>같은 동네·같은 평형</b>의 실제 거래와 비교해 보세요. 공고 당시 기준으로 비교합니다.</p>
          <div className="hero-points">
            <span className="chip chip-accent">같은 법정동</span>
            <span className="chip chip-accent">전용면적 ±5%</span>
            <span className="chip chip-accent">공고 직전 12개월 실거래</span>
          </div>
        </div>
        <div className="hero-art"><img src="/brand/hero.webp" srcSet="/brand/hero-480.webp 480w, /brand/hero.webp 836w" sizes="(max-width: 860px) 60vw, 440px" alt="아파트 단지와 가격 비교 차트, 노트 일러스트" width={836} height={798} fetchPriority="high" /></div>
      </section>

      <form className="card filters" action="/">
        <input type="hidden" name="tab" value={tab} />
        <label>지역
          <select name="region" defaultValue={region}>
            {Object.entries(regions).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label>평형(전용)
          <select name="size" defaultValue={size}>
            {Object.entries(sizes).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label>예산(분양가 상한, 억)
          <input name="budget" defaultValue={budget ?? ''} placeholder="예: 12" inputMode="decimal" />
        </label>
        <label>단지명·동네
          <input name="q" defaultValue={keyword} placeholder="예: 상도, 푸르지오" />
        </label>
        <button className="btn btn-primary" type="submit">찾기</button>
      </form>

      <div className="tabs">
        {Object.entries(tabs).map(([v, l]) => (
          <Link key={v} href={qs({ tab: v, limit: '' })} className={`tab ${tab === v ? 'on' : ''}`}>{l}<span className="n">{counts[v]}</span></Link>
        ))}
      </div>

      {region === 'focus' && counts.open + counts.upcoming === 0 && (
        <p className="note" style={{ marginBottom: 14 }}>
          지금 관악·동작·금천에서 접수 중이거나 예정인 공고는 없습니다. 지난 공고로 당시 분양가가 주변 시세와 어땠는지 확인할 수 있습니다.{' '}
          <Link href={qs({ region: 'seoul', tab: 'open' })}>서울 전체의 접수 중 공고 보기 →</Link>
        </p>
      )}

      {shown.length === 0 ? <div className="card empty"><img src="/brand/empty.webp" alt="" width={140} height={140} />조건에 맞는 공고가 없습니다. 지역이나 예산을 넓혀 보세요.</div> : (
        <div className="cards">
          {shown.map(r => {
            const ratioMin = r.ratio_min ? Number(r.ratio_min) : null;
            const ratioMax = r.ratio_max ? Number(r.ratio_max) : null;
            const target = r.phase === 'upcoming' ? r.begin_date : r.phase === 'open' ? r.receipt_end : null;
            return (
              <Link key={r.id} href={`/announcements/${r.id}`} className="card acard">
                <div className="acard-top">
                  <div>
                    <div className="acard-name">{r.name}</div>
                    <div className="acard-loc">{r.addr_ok ? shortDong(r.dong) : shortDong(r.supply_address?.split(' ').slice(0, 3).join(' '))}</div>
                  </div>
                  <span className={`chip ${r.phase === 'open' ? 'chip-open' : r.phase === 'upcoming' ? 'chip-accent' : ''}`}>
                    {phaseLabel[r.phase]}{target ? ` ${dday(r.today, target)}` : ''}
                  </span>
                </div>
                <div>
                  <div className="xs muted">분양가(최고가 기준)</div>
                  <div className="acard-price num">{r.min_price ? (r.min_price === r.max_price ? eok(r.min_price, 1) : `${eok(r.min_price, 1)} ~ ${eok(r.max_price, 1)}`) : '정보 없음'}</div>
                </div>
                <div className="acard-row">
                  {(r.areas ?? []).slice(0, 6).map(a => <span key={a} className="chip">{a}㎡</span>)}
                  {(r.areas?.length ?? 0) > 6 && <span className="chip">+{r.areas!.length - 6}</span>}
                </div>
                <div className="acard-row">
                  {ratioMin !== null && ratioMax !== null
                    ? <span className={`chip ${ratioMin > 1.05 ? 'chip-hi' : ratioMax < 0.95 ? 'chip-lo' : 'chip-zero'}`}>
                        주변 거래 대비 {ratioMin === ratioMax ? `${ratioMin.toFixed(2)}배` : `${ratioMin.toFixed(2)}~${ratioMax.toFixed(2)}배`}
                      </span>
                    : r.supported
                      ? <span className="chip chip-zero">비교 가능한 거래 부족</span>
                      : <span className="chip chip-idle">시세 비교 지원 지역 아님</span>}
                  {Number(r.units) === 0 && <span className="chip chip-idle">주택형 정보 준비 중</span>}
                </div>
                <div className="acard-foot">
                  <span>{r.begin_date ? `접수 ${r.begin_date.slice(5).replace('-', '.')} ~ ${r.receipt_end?.slice(5).replace('-', '.') ?? ''}` : '접수일 정보 없음'}</span>
                  <span className="muted">공고 {r.notice_date ?? '—'}</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {visible.length > shown.length && (
        <p style={{ textAlign: 'center', margin: '20px 0' }}>
          <Link className="btn" href={qs({ limit: String(limit + 24) })}>더 보기 ({num(visible.length - shown.length)}건 남음)</Link>
        </p>
      )}
    </>
  );
}
