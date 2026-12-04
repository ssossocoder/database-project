import ComparisonAreaNote from '@/components/ComparisonAreaNote';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { sql } from '@/lib/server/db';
import { confidence, dday, eok, manwon, num, phaseLabel, ratioVerdict, shortDong, supplyCategoryLabel, type ComparisonStatus, type Phase } from '@/lib/format';
import { MonthlyTrend, PriceHistogram } from '@/components/Charts';
import { CompareButton } from '@/components/CompareBasket';

export const dynamic = 'force-dynamic';

interface Announcement {
  id: string; name: string; house_manage_no: string; supply_address: string | null; notice_date: string | null; today: string; phase: Phase;
  special_receipt_begin: string | null; special_receipt_end: string | null; receipt_begin: string | null; receipt_end: string | null;
  winner_date: string | null; contract_begin: string | null; contract_end: string | null; move_in_ym: string | null;
  total_households: number | null; notice_url: string | null; last_seen_at: string;
  addr_status: string | null; addr_method: string | null; region_code: string | null; dong: string | null;
}

interface Unit {
  unit_type_id: string; model_no: string; house_type: string; supply_area_m2: string | null; exclusive_area_m2: string | null;
  exclusive_area_evidence: string | null; max_price_won: string | null; general: number | null; special: number | null;
  comparison_status: ComparisonStatus; status_reason: string; as_of_date: string | null; period_start: string | null; period_end: string | null;
  area_min_m2: string | null; area_max_m2: string | null; area_basis: string; trade_count: string | null; median_price_won: string | null;
  missing_months: string[] | null; allocations: { c: string; n: number }[] | null; area_guess: string | null;
}

interface Trade { id: string; deal_date: string; apartment_name: string; apt_dong: string | null; floor: number | null; exclusive_area_m2: string; price_won: string; build_year: number | null; cancellation_status: string; cancellation_date: string | null; is_present_in_latest: boolean; occurrence_no: number }

function unitLabel(u: Unit) {
  const area = u.exclusive_area_m2 ?? u.area_guess;
  const type = u.house_type.replace(/^[0-9.]+/, '');
  return `${area ? Math.round(Number(area)) : u.house_type}㎡${type ? ` ${type}` : ''}`;
}

export default async function AnnouncementPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^\d+$/.test(id)) notFound();

  const [a] = await sql<Announcement>(`
    SELECT a.*, t.d AS today,
           CASE WHEN coalesce(a.special_receipt_begin, a.receipt_begin) > t.d THEN 'upcoming' WHEN a.receipt_end >= t.d THEN 'open' ELSE 'closed' END AS phase,
           am.status AS addr_status, am.method AS addr_method, am.region_code, r.full_name AS dong
    FROM announcement a CROSS JOIN (SELECT (now() AT TIME ZONE 'Asia/Seoul')::date AS d) t
    LEFT JOIN address_match am ON am.announcement_id = a.id AND am.is_current
    LEFT JOIN region r ON r.region_code = am.region_code
    WHERE a.id = $1`, [id]);
  if (!a) notFound();

  const units = await sql<Unit>(`
    SELECT c.*, u.model_no, u.house_type, u.supply_area_m2, u.exclusive_area_m2, u.exclusive_area_evidence, u.max_price_won,
           u.reported_general_households AS general, u.reported_special_households AS special,
           substring(u.house_type from '^0*([0-9]+\\.[0-9]+)') AS area_guess,
           (SELECT json_agg(json_build_object('c', supply_category, 'n', household_count) ORDER BY household_count DESC)
              FROM allocation al WHERE al.unit_type_id = u.id AND al.household_count > 0) AS allocations
    FROM unit_comparison() c JOIN unit_type u ON u.id = c.unit_type_id
    WHERE c.announcement_id = $1 ORDER BY u.model_no`, [id]);

  const selected = units.find(u => u.unit_type_id === sp.unit)
    ?? [...units].filter(u => u.comparison_status === 'comparable').sort((x, y) => Number(y.trade_count) - Number(x.trade_count))[0] ?? units[0];

  const canQuery = !!(selected && a.region_code && selected.area_min_m2 && selected.period_start);
  const qArgs = canQuery ? [a.region_code, selected!.period_start, selected!.period_end, selected!.area_min_m2, selected!.area_max_m2] : [];
  const trades = canQuery ? await sql<Trade>(`
    SELECT id, deal_date, apartment_name, apt_dong, floor, exclusive_area_m2, price_won, build_year, cancellation_status, cancellation_date, is_present_in_latest, occurrence_no
    FROM apartment_trade
    WHERE region_code = $1 AND deal_date BETWEEN $2 AND $3 AND exclusive_area_m2 BETWEEN $4 AND $5
    ORDER BY deal_date DESC, id`, qArgs) : [];
  const monthly = canQuery ? await sql<{ ym: string; median: string; n: string }>(`
    SELECT to_char(deal_date, 'YYYYMM') AS ym, percentile_cont(0.5) WITHIN GROUP (ORDER BY price_won) AS median, count(*) AS n
    FROM apartment_trade
    WHERE region_code = $1 AND deal_date BETWEEN $2 AND $3 AND exclusive_area_m2 BETWEEN $4 AND $5
      AND cancellation_status = 'not_reported' AND is_present_in_latest
    GROUP BY 1 ORDER BY 1`, qArgs) : [];
  const [age] = canQuery ? await sql<{ new_n: string; new_median: string | null; median_build_year: string | null }>(`
    SELECT count(*) FILTER (WHERE build_year >= extract(year FROM $6::date) - 5) AS new_n,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY price_won) FILTER (WHERE build_year >= extract(year FROM $6::date) - 5) AS new_median,
           percentile_disc(0.5) WITHIN GROUP (ORDER BY build_year) AS median_build_year
    FROM apartment_trade
    WHERE region_code = $1 AND deal_date BETWEEN $2 AND $3 AND exclusive_area_m2 BETWEEN $4 AND $5
      AND cancellation_status = 'not_reported' AND is_present_in_latest`, [...qArgs, selected!.as_of_date]) : [];

  const included = trades.filter(t => t.cancellation_status === 'not_reported' && t.is_present_in_latest);
  const excluded = trades.length - included.length;
  const price = selected?.max_price_won ? Number(selected.max_price_won) : null;
  const median = selected?.median_price_won ? Number(selected.median_price_won) : null;
  const ratio = price !== null && median ? price / median : null;
  const verdict = selected?.comparison_status === 'no_trades' ? { text: '같은 조건 거래 없음', tone: 'zero' } : ratioVerdict(ratio);
  const conf = confidence(selected?.trade_count === null || selected?.trade_count === undefined ? null : Number(selected.trade_count));
  const cheaperShare = price !== null && included.length ? included.filter(t => Number(t.price_won) < price).length / included.length : null;
  const asOfYear = selected?.as_of_date ? Number(selected.as_of_date.slice(0, 4)) : null;

  const steps: { label: string; from: string | null; to: string | null; note?: string }[] = [
    { label: '모집공고', from: a.notice_date, to: a.notice_date },
    { label: '특별공급', from: a.special_receipt_begin, to: a.special_receipt_end },
    { label: '일반공급', from: a.receipt_begin, to: a.receipt_end, note: '1·2순위' },
    { label: '당첨자 발표', from: a.winner_date, to: a.winner_date },
    { label: '계약', from: a.contract_begin, to: a.contract_end },
  ];
  const stepState = (s: { from: string | null; to: string | null }) => !s.from ? '' : (s.to ?? s.from) < a.today ? 'done' : s.from <= a.today ? 'now' : '';
  const nextStep = steps.find(s => s.from && s.from > a.today);
  const fmt = (d: string | null) => d ? d.slice(2).replaceAll('-', '.') : '—';

  const reasonText: Record<string, string> = {
    '전용면적 미확인': '이 주택형은 전용면적을 확인하지 못해, 다른 평형과 잘못 비교하지 않도록 시세 비교를 하지 않았습니다.',
    '주소 매칭 기록 없음': '공고 주소의 법정동을 확인하지 못해 시세 비교를 하지 않았습니다.',
  };

  return (
    <>
      <Link href="/" className="back">← 공고 찾기</Link>
      <div className="detail-head">
        <div>
          <span className={`chip ${a.phase === 'open' ? 'chip-open' : a.phase === 'upcoming' ? 'chip-accent' : ''}`}>{phaseLabel[a.phase]}</span>
          <h1>{a.name}</h1>
          <div className="facts">
            <span>📍 {a.supply_address}</span>
            <span>총 <b>{num(a.total_households)}</b>세대 규모</span>
            {a.move_in_ym && <span>입주 예정 <b>{a.move_in_ym.slice(0, 4)}.{a.move_in_ym.slice(4)}</b></span>}
          </div>
        </div>
        {a.notice_url && <a className="btn" href={a.notice_url} target="_blank" rel="noreferrer">청약홈 원 공고 ↗</a>}
      </div>

      <div className="card section">
        <div className="section-head"><h2>청약 일정</h2>{nextStep && <span className="chip chip-accent">다음: {nextStep.label} {dday(a.today, nextStep.from)}</span>}</div>
        <div className="timeline">
          {steps.map(s => (
            <div key={s.label} className={`tl-step ${stepState(s)}`}>
              <div className="tl-dot" />
              <div><div className="tl-label">{s.label}{s.note && <span className="xs muted"> {s.note}</span>}</div>
                <div className="tl-date">{s.from ? (s.to && s.to !== s.from ? `${fmt(s.from)} ~ ${fmt(s.to).slice(3)}` : fmt(s.from)) : '—'}</div></div>
            </div>
          ))}
        </div>
        {a.phase === 'closed' && <div className="today-note">접수가 끝난 공고입니다. 아래 비교는 공고 당시({a.notice_date}) 기준이라 지금 시세와 다를 수 있습니다.</div>}
      </div>

      {units.length === 0 ? <div className="card empty">주택형 정보를 아직 수집하지 않은 공고입니다.</div> : <>
        <h2 style={{ margin: '24px 0 10px' }}>주택형을 골라 보세요</h2>
        <div className="unit-tabs">
          {units.map(u => {
            const r = u.median_price_won && u.max_price_won ? Number(u.max_price_won) / Number(u.median_price_won) : null;
            return (
              <Link key={u.unit_type_id} href={`?unit=${u.unit_type_id}`} scroll={false} className={`unit-tab ${u.unit_type_id === selected?.unit_type_id ? 'on' : ''}`}>
                <div className="t">{unitLabel(u)}</div>
                <div className="p num">{eok(u.max_price_won, 1)}</div>
                <div className="xs" style={{ color: r === null ? 'var(--muted)' : r > 1.05 ? 'var(--hi)' : r < 0.95 ? 'var(--lo)' : 'var(--zero)' }}>
                  {r !== null ? `주변 ${r.toFixed(2)}배` : u.comparison_status === 'no_trades' ? '거래 없음' : '비교 불가'}
                </div>
              </Link>
            );
          })}
        </div>

        {selected && <>
          <div className="card verdict" style={{ marginBottom: 16 }}>
            <div className="verdict-main">
              <div className="section-head" style={{ marginBottom: 6 }}>
                <span className={`chip chip-${verdict.tone}`}>{verdict.text}</span>
                <CompareButton unitId={selected.unit_type_id} />
              </div>
              <div className="big num">{eok(price, 2)}<small>{unitLabel(selected)} 분양가</small></div>
              <div className="vs">
                <div>
                  <div className="k">같은 동네·평형 거래 중앙값</div>
                  <div className="v num">{median ? eok(median, 2) : '—'}</div>
                  <ComparisonAreaNote areaBasis={selected.area_basis} status={selected.comparison_status} median={median} />
                </div>
                <div><div className="k">차이</div><div className="v num" style={{ color: ratio === null ? undefined : ratio > 1.05 ? 'var(--hi)' : ratio < 0.95 ? 'var(--lo)' : undefined }}>
                  {price !== null && median ? `${price >= median ? '+' : '−'}${eok(Math.abs(price - median), 2)}` : '—'}</div></div>
              </div>
              {cheaperShare !== null && price !== null && <>
                <div className="meter" aria-label="분양가의 거래 분포상 위치">
                  <div className="meter-pin" style={{ left: `${Math.max(0, Math.min(100, cheaperShare * 100))}%` }}><span>분양가</span></div>
                </div>
                <div className="meter-scale"><span>가장 싼 거래</span><span>비교 거래 {included.length}건 중 <b>{Math.round(cheaperShare * 100)}%</b>보다 비쌈</span><span>가장 비싼 거래</span></div>
              </>}
              {selected.comparison_status === 'not_comparable' && <p className="warnbox" style={{ marginTop: 16 }}>{reasonText[selected.status_reason] ?? `시세 비교를 하지 않았습니다: ${selected.status_reason}`}</p>}
              {selected.comparison_status === 'no_trades' && <p className="warnbox" style={{ marginTop: 16 }}>비교 기간에 같은 동네·같은 평형(±5%)의 거래가 없었습니다. 비교 조건을 몰래 넓히지 않고 &lsquo;거래 없음&rsquo;으로 보여줍니다.</p>}
              {selected.comparison_status === 'not_collected' && <p className="warnbox" style={{ marginTop: 16 }}>이 지역은 아직 실거래를 수집하지 않아 비교할 수 없습니다. 현재 시세 비교는 관악·동작·금천에서 지원합니다.</p>}
            </div>
            <div className="verdict-side">
              <h3>이 비교는 이렇게 했어요</h3>
              <dl className="kv">
                <dt>동네</dt><dd>{a.addr_status === 'matched' ? shortDong(a.dong) : '확인 못함'} <span className="xs muted">{a.addr_method === 'juso_api' ? '도로명주소로 확인' : a.addr_method === 'region_name_rule' ? '공고 주소로 확인' : ''}</span></dd>
                <dt>평형</dt><dd>{selected.area_min_m2 ? `전용 ${num(selected.area_min_m2, 1)}~${num(selected.area_max_m2, 1)}㎡ (±5%)` : '—'}
                  <div className="xs muted">{selected.area_basis === 'verified' ? '전용면적: 청약홈 공고로 확인' : selected.area_basis === 'inferred' ? '전용면적: 주택형 표기로 추정' : '전용면적 미확인'}</div></dd>
                <dt>기간</dt><dd>{selected.period_start ? `${selected.period_start} ~ ${selected.period_end}` : '—'}<div className="xs muted">모집공고일 직전 12개월</div></dd>
                <dt>표본</dt><dd><span className={`chip chip-${conf.tone}`}>{conf.label}</span><div className="xs muted">{conf.help}</div></dd>
                <dt>제외</dt><dd>{excluded > 0 ? `해제(취소)된 거래 등 ${excluded}건 제외` : '제외한 거래 없음'}</dd>
              </dl>
            </div>
          </div>

          {included.length > 0 && (
            <div className="grid cols-2" style={{ marginBottom: 16 }}>
              <div className="card section" style={{ marginBottom: 0 }}>
                <h3>분양가는 주변 거래 중 어디쯤?</h3>
                <PriceHistogram prices={included.map(t => Number(t.price_won))} price={price} median={median} />
              </div>
              <div className="card section" style={{ marginBottom: 0 }}>
                <h3>주변 시세는 어떻게 움직였나</h3>
                {monthly.length >= 2
                  ? <MonthlyTrend points={monthly.map(m => ({ ym: m.ym, median: Number(m.median), n: Number(m.n) }))} price={price} />
                  : <p className="muted small">월별 추이를 그리기에 거래가 부족합니다.</p>}
              </div>
            </div>
          )}

          {included.length > 0 && age && (
            <div className="grid cols-3" style={{ marginBottom: 16 }}>
              <div className="stat-tile"><div className="k">비교 거래의 준공연도(중앙값)</div><div className="v num">{age.median_build_year ?? '—'}년</div>
                <div className="d">{asOfYear && age.median_build_year ? `공고 시점 기준 약 ${asOfYear - Number(age.median_build_year)}년 된 아파트들` : ''}</div></div>
              <div className="stat-tile"><div className="k">준공 5년 이내 신축 거래</div><div className="v num">{age.new_n}건</div>
                <div className="d">{Number(age.new_n) >= 3 && age.new_median ? `신축 중앙값 ${eok(age.new_median, 2)} (분양가 대비 ${(price! / Number(age.new_median)).toFixed(2)}배)` : '신축 거래가 적어 따로 비교하지 않음'}</div></div>
              <div className="stat-tile"><div className="k">읽는 법</div><div className="v" style={{ fontSize: 15, lineHeight: 1.45 }}>새 아파트 분양가는 구축 거래보다 높게 나오는 경향이 있어요.</div>
                <div className="d">신축 거래가 있다면 그쪽과 비교해 보세요.</div></div>
            </div>
          )}

          <div className="grid cols-2" style={{ marginBottom: 16 }}>
            <div className="card section" style={{ marginBottom: 0 }}>
              <h3>이 주택형의 공급 세대</h3>
              {selected.general !== null || selected.special !== null ? <>
                <div className="supply-bar">
                  {(selected.general ?? 0) > 0 && <span style={{ flex: selected.general!, background: 'var(--accent)' }}>일반 {selected.general}</span>}
                  {(selected.special ?? 0) > 0 && <span style={{ flex: selected.special!, background: '#7b8bb0' }}>특별 {selected.special}</span>}
                </div>
                <div className="acard-row" style={{ marginTop: 10 }}>
                  {(selected.allocations ?? []).filter(x => x.c !== 'general').map(x => <span key={x.c} className="chip">{supplyCategoryLabel[x.c] ?? x.c} {x.n}</span>)}
                </div>
                <p className="xs muted" style={{ marginBottom: 0 }}>특별공급은 신청 미달 시 일반공급으로 전환될 수 있어요. 자격 요건은 원 공고에서 확인하세요.</p>
              </> : <p className="muted small">공급 세대 정보가 없습니다.</p>}
            </div>
            <div className="card section" style={{ marginBottom: 0 }}>
              <h3>모든 주택형 한눈에</h3>
              <div className="scroll">
                <table>
                  <thead><tr><th>주택형</th><th className="r">분양가</th><th className="r">주변 중앙값</th><th className="r">배율</th><th className="r">표본</th></tr></thead>
                  <tbody>{units.map(u => {
                    const r = u.median_price_won && u.max_price_won ? Number(u.max_price_won) / Number(u.median_price_won) : null;
                    return (
                      <tr key={u.unit_type_id} style={u.unit_type_id === selected.unit_type_id ? { background: 'var(--accent-bg)' } : undefined}>
                        <td className="nowrap"><Link href={`?unit=${u.unit_type_id}`} scroll={false}>{unitLabel(u)}</Link></td>
                        <td className="r">{eok(u.max_price_won, 2)}</td>
                        <td className="r">
                          {eok(u.median_price_won, 2)}
                          <ComparisonAreaNote areaBasis={u.area_basis} status={u.comparison_status} median={u.median_price_won} />
                        </td>
                        <td className="r" style={{ color: r === null ? undefined : r > 1.05 ? 'var(--hi)' : r < 0.95 ? 'var(--lo)' : undefined, fontWeight: 700 }}>{r !== null ? `${r.toFixed(2)}배` : '—'}</td>
                        <td className="r">{u.trade_count ?? '—'}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            </div>
          </div>

          {trades.length > 0 && (
            <div className="card section">
              <details>
                <summary>비교에 쓴 거래 {included.length}건 보기{excluded > 0 ? ` · 제외 ${excluded}건 포함` : ''}</summary>
                <div className="scroll">
                  <table>
                    <thead><tr><th>계약일</th><th>단지</th><th className="r">층</th><th className="r">전용면적</th><th className="r">거래금액</th><th className="r">준공</th><th>비교</th></tr></thead>
                    <tbody>{trades.map(t => {
                      const ok = t.cancellation_status === 'not_reported' && t.is_present_in_latest;
                      return (
                        <tr key={t.id} style={ok ? undefined : { color: 'var(--muted)' }}>
                          <td className="nowrap mono">{t.deal_date}</td>
                          <td>{t.apartment_name}{t.apt_dong ? ` ${t.apt_dong}동` : ''}</td>
                          <td className="r">{t.floor ?? '—'}</td>
                          <td className="r">{num(t.exclusive_area_m2, 2)}㎡</td>
                          <td className="r" style={ok ? undefined : { textDecoration: 'line-through' }}>{manwon(t.price_won)}</td>
                          <td className="r">{t.build_year ?? '—'}</td>
                          <td>{ok ? <span className="chip chip-ok">포함</span> : t.cancellation_status === 'reported_cancelled' ? <span className="chip chip-bad">해제 {t.cancellation_date ?? ''}</span> : !t.is_present_in_latest ? <span className="chip chip-idle">정정 전 값</span> : <span className="chip chip-warn">해제 여부 미확인</span>}</td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                </div>
              </details>
            </div>
          )}
        </>}
      </>}
      <p className="xs muted">공고 정보 최근 확인 {new Date(a.last_seen_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })} · 청약홈 주택관리번호 {a.house_manage_no}</p>
    </>
  );
}
