-- 006 · 주택형별 비교 가능 상태와 참고 거래 요약
-- 네 가지 상태를 SQL 한 곳에서 판정하여 화면·보고서가 같은 기준을 쓰게 한다.
--   not_comparable : 전용면적 또는 공고 주소의 법정동을 확인하지 못해 비교 불가
--   not_collected  : 비교 기간에 필요한 (시군구, 계약월) 거래 수집이 아직 없거나 실패
--   no_trades      : 조건을 모두 확인했고 해당 거래가 0건
--   comparable     : 비교 가능한 거래가 존재
-- 결과는 선택한 거래 표본의 요약이며 청약 자격·당첨 가능성·수익을 계산한 것이 아니다.

-- 기준일 기준 비교 기간: 12개월 전 같은 날 ~ 기준일 전날
CREATE FUNCTION comparison_period(p_as_of date)
RETURNS TABLE (period_start date, period_end date, required_months text[])
LANGUAGE sql IMMUTABLE AS $$
  SELECT (p_as_of - interval '12 months')::date,
         p_as_of - 1,
         ARRAY(SELECT to_char(m, 'YYYYMM')
               FROM generate_series(date_trunc('month', p_as_of - interval '12 months'),
                                    date_trunc('month', p_as_of - 1), interval '1 month') AS m
               ORDER BY m)
$$;

-- p_as_of가 NULL이면 각 공고의 모집공고일을 기준일로 쓴다(공고 당시 사용자가 볼 수 있었던 거래만 비교).
CREATE FUNCTION unit_comparison(p_as_of date DEFAULT NULL, p_tolerance numeric DEFAULT 0.05)
RETURNS TABLE (
  unit_type_id        bigint,
  announcement_id     bigint,
  as_of_date          date,
  comparison_status   text,
  status_reason       text,
  region_code         char(10),
  period_start        date,
  period_end          date,
  area_min_m2         numeric,
  area_max_m2         numeric,
  area_basis          text,
  trade_count         bigint,     -- 비교 불가·미수집이면 NULL, 확인했으나 없으면 0
  median_price_won    numeric,    -- 0건이면 NULL
  missing_months      text[],
  last_collected_at   timestamptz
)
LANGUAGE sql STABLE AS $$
  WITH base AS (
    SELECT u.id AS unit_type_id, u.announcement_id, coalesce(p_as_of, a.notice_date) AS as_of,
           u.exclusive_area_m2, u.exclusive_area_status,
           am.status AS address_status, am.region_code,
           u.exclusive_area_m2 * (1 - p_tolerance) AS area_min,
           u.exclusive_area_m2 * (1 + p_tolerance) AS area_max
    FROM unit_type u
    JOIN announcement a ON a.id = u.announcement_id
    -- LEFT JOIN: 주소 매칭 기록이 없는 공고도 "비교 불가"로 결과에 남겨야 한다.
    LEFT JOIN address_match am ON am.announcement_id = u.announcement_id AND am.is_current
  ),
  periods AS (
    SELECT b.*, p.period_start, p.period_end, p.required_months,
           -- address_status가 NULL(매칭 기록 없음)이면 '= matched'는 NULL이 되어 NOT도 NULL → CASE를 빠져나간다.
           -- 3값 논리를 피하려고 IS NOT DISTINCT FROM으로 항상 true/false가 되게 한다.
           b.exclusive_area_m2 IS NOT NULL AND b.address_status IS NOT DISTINCT FROM 'matched' AND b.as_of IS NOT NULL AS identifiable
    FROM base b
    LEFT JOIN LATERAL comparison_period(b.as_of) p ON b.as_of IS NOT NULL
  ),
  coverage AS (
    SELECT p.unit_type_id,
           ARRAY(SELECT m FROM unnest(p.required_months) AS m
                 WHERE NOT EXISTS (SELECT 1 FROM ingestion_run r
                                   WHERE r.status = 'succeeded'
                                     AND r.scope_key = 'molit_trade:' || left(p.region_code, 5) || ':' || m)
                 ORDER BY m) AS missing,
           (SELECT max(r.finished_at) FROM ingestion_run r
             WHERE r.status = 'succeeded'
               AND r.scope_key = ANY (SELECT 'molit_trade:' || left(p.region_code, 5) || ':' || m FROM unnest(p.required_months) AS m)) AS last_ok
    FROM periods p
    WHERE p.region_code IS NOT NULL AND p.required_months IS NOT NULL
  ),
  stats AS (
    SELECT p.unit_type_id,
           count(t.id) AS n,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY t.price_won) AS median
    FROM periods p
    -- 조건을 ON에 두어 거래가 0건인 주택형도 n = 0 으로 남긴다(WHERE에 두면 행이 사라짐).
    LEFT JOIN apartment_trade t
           ON t.region_code = p.region_code
          AND t.deal_date BETWEEN p.period_start AND p.period_end
          AND t.exclusive_area_m2 BETWEEN p.area_min AND p.area_max
          AND t.cancellation_status = 'not_reported'   -- 해제 거래·해제 여부 미확인 거래 제외
          AND t.is_present_in_latest                   -- 최신 수집에서 사라진(정정 전) 거래 제외
    WHERE p.identifiable
    GROUP BY p.unit_type_id
  )
  SELECT p.unit_type_id, p.announcement_id, p.as_of,
         CASE
           WHEN NOT p.identifiable THEN 'not_comparable'
           WHEN cardinality(c.missing) > 0 THEN 'not_collected'
           WHEN s.n = 0 THEN 'no_trades'
           ELSE 'comparable'
         END,
         CASE
           WHEN p.as_of IS NULL THEN '기준일(모집공고일) 없음'
           WHEN p.exclusive_area_m2 IS NULL AND p.address_status IS DISTINCT FROM 'matched' THEN '전용면적·주소 미확인'
           WHEN p.exclusive_area_m2 IS NULL THEN '전용면적 미확인'
           WHEN p.address_status IS NULL THEN '주소 매칭 기록 없음'
           WHEN p.address_status <> 'matched' THEN '주소 매칭 ' || p.address_status
           WHEN cardinality(c.missing) > 0 THEN '거래 미수집 ' || cardinality(c.missing) || '개월'
           WHEN s.n = 0 THEN '조건에 맞는 거래 0건'
           ELSE '비교 가능'
         END,
         p.region_code, p.period_start, p.period_end,
         round(p.area_min, 4), round(p.area_max, 4), p.exclusive_area_status,
         CASE WHEN p.identifiable AND cardinality(c.missing) = 0 THEN s.n END,
         CASE WHEN p.identifiable AND cardinality(c.missing) = 0 AND s.n > 0 THEN s.median::numeric END,
         c.missing, c.last_ok
  FROM periods p
  LEFT JOIN coverage c USING (unit_type_id)
  LEFT JOIN stats s USING (unit_type_id)
$$;
