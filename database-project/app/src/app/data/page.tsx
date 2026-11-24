import { sql } from '@/lib/server/db';
import { dateTime, num, statusMeta, type ComparisonStatus } from '@/lib/format';
import { StatusBadge } from '@/components/StatusBadge';

export const dynamic = 'force-dynamic';

const sggName: Record<string, string> = { '11620': '관악구', '11590': '동작구', '11545': '금천구' };

export default async function DataBasisPage() {
  const [counts] = await sql<Record<string, string>>(`
    SELECT (SELECT count(*) FROM announcement) AS announcement, (SELECT count(*) FROM unit_type) AS unit_type,
           (SELECT count(*) FROM allocation) AS allocation, (SELECT count(*) FROM apartment_trade) AS trade,
           (SELECT count(*) FROM region) AS region, (SELECT count(*) FROM source_record) AS source_record,
           (SELECT count(*) FROM ingestion_run) AS runs,
           (SELECT count(*) FROM ingestion_run WHERE status = 'failed') AS failed_runs,
           (SELECT coalesce(sum(rejected_count), 0) FROM ingestion_run) AS rejected`);

  const services = await sql<{ service: string; status: string; runs: string; fetched: string; rejected: string; last: string }>(`
    SELECT service, status, count(*) AS runs, coalesce(sum(fetched_count), 0) AS fetched, coalesce(sum(rejected_count), 0) AS rejected, max(finished_at) AS last
    FROM ingestion_run GROUP BY service, status ORDER BY service, status`);

  // 거래 수집 범위: (시군구, 계약월)별 최신 성공 수집의 건수. 0건 성공과 미수집을 구분해서 칠한다.
  const coverage = await sql<{ sgg: string; ym: string; rows: number | null; failed: number }>(`
    SELECT split_part(scope_key, ':', 2) AS sgg, split_part(scope_key, ':', 3) AS ym,
           (array_agg(fetched_count ORDER BY finished_at DESC, id DESC) FILTER (WHERE status = 'succeeded'))[1] AS rows,
           count(*) FILTER (WHERE status = 'failed')::int AS failed
    FROM ingestion_run WHERE service = 'molit_trade' GROUP BY 1, 2 ORDER BY 1, 2`);
  const months = [...new Set(coverage.map(c => c.ym))].sort();
  const maxRows = Math.max(1, ...coverage.map(c => c.rows ?? 0));

  const statusDist = await sql<{ comparison_status: ComparisonStatus; focus: string; total: string }>(`
    SELECT comparison_status,
           count(*) FILTER (WHERE left(region_code, 5) IN (SELECT DISTINCT sgg_code FROM apartment_trade)) AS focus,
           count(*) AS total
    FROM unit_comparison() GROUP BY 1 ORDER BY 1`);

  const checks = await sql<{ key: string; label: string; value: string; expected: string; ok: boolean; note: string }>(`
    WITH c1 AS (
      SELECT count(*) AS n, count(*) FILTER (WHERE s.leaf <> u.reported_special_households) AS bad
      FROM unit_type u CROSS JOIN LATERAL (SELECT coalesce(sum(household_count), 0) AS leaf FROM allocation WHERE unit_type_id = u.id AND supply_category <> 'general') s
      WHERE u.reported_special_households IS NOT NULL),
    c2 AS (
      SELECT count(*) AS n, count(*) FILTER (WHERE t <> a.total_households) AS bad
      FROM announcement a JOIN LATERAL (SELECT sum(coalesce(reported_general_households, 0) + coalesce(reported_special_households, 0)) AS t FROM unit_type WHERE announcement_id = a.id) x ON x.t IS NOT NULL),
    c5 AS (SELECT count(*) FILTER (WHERE occurrence_no > 1) AS dup, count(*) FILTER (WHERE cancellation_status = 'reported_cancelled') AS cancelled,
                  count(*) FILTER (WHERE NOT is_present_in_latest) AS missing FROM apartment_trade),
    c6 AS (SELECT (SELECT count(*) FROM unit_type u WHERE NOT EXISTS (SELECT 1 FROM announcement a WHERE a.id = u.announcement_id))
                + (SELECT count(*) FROM apartment_trade t WHERE NOT EXISTS (SELECT 1 FROM region r WHERE r.region_code = t.region_code)) AS orphans),
    dupkey AS (SELECT count(*) AS n FROM (SELECT 1 FROM announcement GROUP BY source, house_manage_no, notice_no HAVING count(*) > 1) d),
    cur AS (SELECT count(*) AS n FROM (SELECT 1 FROM address_match WHERE is_current GROUP BY announcement_id HAVING count(*) > 1) d)
    SELECT 'C1' AS key, '특별공급 세부유형 합 = 원천 특별공급 합계' AS label, (c1.n - c1.bad) || ' / ' || c1.n AS value, '전부 일치' AS expected, c1.bad = 0 AS ok,
           '불일치 ' || c1.bad || '건: 행복주택(세부유형 필드 구성이 다름, 추정)' AS note FROM c1
    UNION ALL SELECT 'C2', '주택형 세대수 합 = 공고 공급규모', (c2.n - c2.bad) || ' / ' || c2.n, '차이는 원천 확인', c2.bad = 0,
           '차이 ' || c2.bad || '건 모두 본청약·후속사업. 청약홈 페이지에서도 동일한 차이 확인(원천 자체의 차이)' FROM c2
    UNION ALL SELECT 'K1', '공고 업무키 중복(source, 주택관리번호, 공고번호)', dupkey.n::text, '0', dupkey.n = 0, 'UNIQUE 제약으로 보장' FROM dupkey
    UNION ALL SELECT 'K2', '공고당 현재 주소 매칭 2건 이상', cur.n::text, '0', cur.n = 0, '부분 고유 인덱스(is_current)로 보장' FROM cur
    UNION ALL SELECT 'C5', '속성이 모두 같은 별개 거래(occurrence_no > 1)', c5.dup::text, '보존', true, '거래 ID가 없어 속성만으로 합치지 않음. 해제 ' || c5.cancelled || '건, 최신 수집에 없음 ' || c5.missing || '건' FROM c5
    UNION ALL SELECT 'C6', 'FK 고아 행(주택형→공고, 거래→법정동)', c6.orphans::text, '0', c6.orphans = 0, 'FK로 보장' FROM c6`);

  const runs = await sql<{ id: string; service: string; scope_key: string; status: string; started_at: string; fetched_count: number | null; expected_count: number | null; rejected_count: number | null; error_code: string | null; error_message: string | null }>(`
    (SELECT * FROM ingestion_run WHERE status = 'failed' OR rejected_count > 0 ORDER BY id LIMIT 10)
    UNION ALL
    (SELECT * FROM ingestion_run ORDER BY id DESC LIMIT 8)
    ORDER BY id DESC`);

  // 거절된 원본: 원본은 남아 있지만 업무 테이블에 대응 행이 없는 거래(안티 조인)
  const rejected = await sql<{ id: string; ingestion_run_id: string; sgg: string; umd: string; umd_name: string; apt: string; ymd: string }>(`
    SELECT DISTINCT ON (s.external_key) s.id, s.ingestion_run_id, s.payload->>'sggCd' AS sgg, s.payload->>'umdCd' AS umd, s.payload->>'umdNm' AS umd_name,
           s.payload->>'aptNm' AS apt, (s.payload->>'dealYear') || '-' || lpad(s.payload->>'dealMonth', 2, '0') AS ymd
    FROM source_record s
    WHERE s.external_key LIKE 'molit:%'
      AND NOT EXISTS (SELECT 1 FROM apartment_trade t WHERE 'molit:' || t.trade_fingerprint = s.external_key)
    ORDER BY s.external_key, s.id DESC`);

  const recollect = await sql<{ service: string; scopes: string; runs: string; observations: string; business_rows: string }>(`
    SELECT 'applyhome_announcement' AS service, 1 AS scopes,
           (SELECT count(*) FROM ingestion_run WHERE service = 'applyhome_announcement' AND status = 'succeeded') AS runs,
           (SELECT count(*) FROM source_record WHERE external_key LIKE 'applyhome:%' AND external_key NOT LIKE 'applyhome:%:%:%') AS observations,
           (SELECT count(*) FROM announcement) AS business_rows
    UNION ALL
    SELECT 'molit_trade', count(DISTINCT scope_key), count(*),
           (SELECT count(*) FROM source_record s JOIN ingestion_run r ON r.id = s.ingestion_run_id WHERE r.service = 'molit_trade'),
           (SELECT count(*) FROM apartment_trade)
    FROM ingestion_run WHERE service = 'molit_trade' AND status = 'succeeded'`);

  const tiles: [string, string, string][] = [
    ['공고', counts!.announcement!, `주택형 ${num(counts!.unit_type)} · 공급유형 ${num(counts!.allocation)}`],
    ['실거래(관악·동작·금천)', counts!.trade!, `법정동 ${num(counts!.region)}`],
    ['수집 실행', counts!.runs!, `실패 ${counts!.failed_runs} · 거절 행 ${counts!.rejected}`],
    ['원본 관측(source_record)', counts!.source_record!, '재수집해도 업무 행은 늘지 않음'],
  ];

  return (
    <>
      <h1>데이터 근거</h1>
      <p className="sub">이 서비스의 숫자가 어디서 왔고 어떻게 검증했는지 보여줍니다. 모든 값은 PostgreSQL에서 바로 계산합니다.</p>

      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        {tiles.map(([k, v, d]) => <div className="stat" key={k}><div className="k">{k}</div><div className="v">{num(v)}</div><div className="d">{d}</div></div>)}
      </div>

      <div className="grid grid-2">
        <div className="panel">
          <h2>주택형 비교 상태 분포</h2>
          <div className="scroll"><table>
            <thead><tr><th>상태</th><th className="hide-sm">의미</th><th className="num">비교 지원 지역</th><th className="num">전체</th></tr></thead>
            <tbody>{statusDist.map(s => (
              <tr key={s.comparison_status}><td><StatusBadge status={s.comparison_status} /></td><td className="small muted hide-sm">{statusMeta[s.comparison_status].help}</td><td className="num">{num(s.focus)}</td><td className="num">{num(s.total)}</td></tr>
            ))}</tbody>
          </table></div>
          <p className="small muted">비교 지원 지역 밖의 공고는 거래를 수집하지 않았으므로 &lsquo;미수집&rsquo; 또는 주소 미확인으로 &lsquo;비교 불가&rsquo;입니다.</p>
        </div>
        <div className="panel">
          <h2>재수집 결과(같은 응답을 다시 적재)</h2>
          <div className="scroll"><table>
            <thead><tr><th>수집 대상</th><th className="num">성공 실행</th><th className="num">원본 관측</th><th className="num">업무 행</th></tr></thead>
            <tbody>{recollect.map(r => (
              <tr key={r.service}><td>{r.service === 'molit_trade' ? `실거래 (${r.scopes}개 범위)` : '공고'}</td><td className="num">{num(r.runs)}</td><td className="num">{num(r.observations)}</td><td className="num">{num(r.business_rows)}</td></tr>
            ))}</tbody>
          </table></div>
          <p className="small muted">원본 관측은 실행마다 쌓이고, 업무 행은 업무키(UNIQUE) 기준 upsert로 한 번만 존재합니다.</p>
        </div>
      </div>

      <div className="panel">
        <h2>실거래 수집 범위 (시군구 × 계약월, 최신 성공 수집의 건수)</h2>
        <div className="scroll">
          <table className="heat">
            <thead><tr><th />{months.map(m => <th key={m} title={m}>{m.endsWith('01') ? m.slice(2, 4) : ''}</th>)}</tr></thead>
            <tbody>{Object.keys(sggName).map(sgg => (
              <tr key={sgg}>
                <th className="row">{sggName[sgg]}</th>
                {months.map(m => {
                  const c = coverage.find(x => x.sgg === sgg && x.ym === m);
                  const v = c?.rows;
                  const bg = !c ? '#eef0f3' : v === null || v === undefined ? 'var(--bad)' : `rgba(47, 91, 211, ${0.15 + 0.85 * (v / maxRows)})`;
                  return <td key={m} style={{ background: bg }} title={`${sggName[sgg]} ${m}: ${!c ? '미수집' : v === null || v === undefined ? '실패만 있음' : `${v}건`}${c?.failed ? ` (실패 ${c.failed}회)` : ''}`} />;
                })}
              </tr>
            ))}</tbody>
          </table>
        </div>
        <p className="small muted">{months[0]} ~ {months.at(-1)} · 색이 진할수록 거래가 많음 · 빨강 = 실패만 있음 · 회색 = 미수집. 칸에 마우스를 올리면 건수가 보입니다.</p>
      </div>

      <div className="panel">
        <h2>여러 행에 걸친 무결성 검증</h2>
        <div className="scroll"><table>
          <thead><tr><th>ID</th><th>검증</th><th className="num">결과</th><th>기대</th><th>판정</th><th className="hide-sm">해석</th></tr></thead>
          <tbody>{checks.map(c => (
            <tr key={c.key}><td className="mono">{c.key}</td><td>{c.label}</td><td className="num">{c.value}</td><td className="small">{c.expected}</td>
              <td className={c.ok ? 'check-ok' : 'check-warn'}>{c.ok ? '통과' : '확인 필요'}</td><td className="small muted hide-sm">{c.note}</td></tr>
          ))}</tbody>
        </table></div>
      </div>

      <div className="grid grid-2">
        <div className="panel">
          <h2>수집 실행 기록 (실패·거절 포함 + 최근)</h2>
          <div className="scroll">
            <table>
              <thead><tr><th>#</th><th>범위</th><th>상태</th><th className="num">받은 행</th><th className="num">거절</th></tr></thead>
              <tbody>{runs.map(r => (
                <tr key={r.id}>
                  <td className="mono">{r.id}</td>
                  <td className="mono small">{r.scope_key}<div className="muted">{dateTime(r.started_at)}</div></td>
                  <td>{r.status === 'succeeded' ? <span className="badge badge-ok">성공</span> : r.status === 'failed' ? <span className="badge badge-bad" title={r.error_message ?? ''}>실패 {r.error_code}</span> : <span className="badge badge-idle">실행 중</span>}</td>
                  <td className="num">{r.fetched_count ?? '—'} / {r.expected_count ?? '—'}</td>
                  <td className="num">{r.rejected_count ?? '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
        <div className="panel">
          <h2>원본은 보존하고 업무 반영을 거절한 거래</h2>
          <div className="scroll"><table>
            <thead><tr><th>원본 #</th><th>실행</th><th>원천 표기</th><th>단지</th><th>계약월</th></tr></thead>
            <tbody>{rejected.map(r => (
              <tr key={r.id}><td className="mono">{r.id}</td><td className="mono">{r.ingestion_run_id}</td><td className="small">{r.sgg}{r.umd} {r.umd_name}</td><td className="small">{r.apt}</td><td className="mono small">{r.ymd}</td></tr>
            ))}</tbody>
          </table></div>
          <p className="note" style={{ marginTop: 12 }}>국토부 응답이 관악구(11620) + 사당동(10700)으로 표기했지만 행안부 법정동에는 해당 코드가 없습니다(사당동은 동작구 1159010700). 어느 법정동인지 단정할 수 없어 자동 보정하지 않았습니다.</p>
        </div>
      </div>
    </>
  );
}
