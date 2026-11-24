-- 핵심 SQL과 데이터 검증 질의 (2차 중간보고서)
-- 실행: npm run db:verify  → 결과를 database-project/02_midterm/logs/ 에 저장
-- :as_of 는 판단 기준일. psql -v as_of=2026-11-23 으로 바꿀 수 있다.
\if :{?as_of}
\else
  \set as_of '2026-11-23'
\endif
\pset null '∅'
\pset footer on

-- ════════════════════════════════════════════════════════════
-- 0. 적재 현황
-- ════════════════════════════════════════════════════════════
\echo '== 0-1. 테이블별 행 수 =='
SELECT 'region' AS tbl, count(*) FROM region UNION ALL
SELECT 'announcement', count(*) FROM announcement UNION ALL
SELECT 'unit_type', count(*) FROM unit_type UNION ALL
SELECT 'allocation', count(*) FROM allocation UNION ALL
SELECT 'address_match(current)', count(*) FROM address_match WHERE is_current UNION ALL
SELECT 'apartment_trade', count(*) FROM apartment_trade UNION ALL
SELECT 'ingestion_run', count(*) FROM ingestion_run UNION ALL
SELECT 'source_record', count(*) FROM source_record;

\echo '== 0-2. 수집 실행 결과(서비스·상태별) =='
SELECT service, status, count(*) AS runs, sum(fetched_count) AS rows_fetched, sum(rejected_count) AS rows_rejected
FROM ingestion_run GROUP BY service, status ORDER BY service, status;

\echo '== 0-3. 거래 수집 범위 요약(시군구별): 성공한 계약월 수·기간·실패 실행 =='
WITH latest AS (
  SELECT DISTINCT ON (scope_key) split_part(scope_key, ':', 2) AS sgg, split_part(scope_key, ':', 3) AS deal_ym, fetched_count
  FROM ingestion_run WHERE service = 'molit_trade' AND status = 'succeeded'
  ORDER BY scope_key, finished_at DESC, id DESC)
SELECT l.sgg, count(*) AS months_ok, min(deal_ym) AS first_ym, max(deal_ym) AS last_ym,
       sum(fetched_count) AS rows_in_latest, min(fetched_count) AS min_month, max(fetched_count) AS max_month,
       (SELECT count(*) FROM ingestion_run r WHERE r.service = 'molit_trade' AND r.status = 'failed' AND split_part(r.scope_key, ':', 2) = l.sgg) AS failed_runs
FROM latest l GROUP BY l.sgg ORDER BY l.sgg;

-- ════════════════════════════════════════════════════════════
-- Q1. 공고·주택형별 비교 상태와 참고 거래 건수·중앙값 (기준일 = 각 공고의 모집공고일, 같은 법정동, 전용 ±5%, 12개월)
--     JOIN + LEFT JOIN + 집계(percentile_cont) + 함수. 비교 불가 주택형도 사라지지 않는다.
-- ════════════════════════════════════════════════════════════
\echo '== Q1-a. 비교 상태 분포 =='
SELECT comparison_status, count(*) AS unit_types
FROM unit_comparison() GROUP BY 1 ORDER BY 1;

\echo '== Q1-b. 비교가 확인된 주택형(지원 지역) =='
SELECT c.as_of_date, a.name, u.house_type, r.name AS dong, c.area_basis, c.area_min_m2, c.area_max_m2,
       c.comparison_status, c.trade_count,
       round(c.median_price_won / 1e8, 2) AS median_eok, round(u.max_price_won / 1e8, 2) AS max_price_eok
FROM unit_comparison() c
JOIN unit_type u ON u.id = c.unit_type_id
JOIN announcement a ON a.id = c.announcement_id
LEFT JOIN region r ON r.region_code = c.region_code
WHERE left(c.region_code, 5) IN (SELECT DISTINCT sgg_code FROM apartment_trade)   -- 거래를 수집한 비교 지원 지역
ORDER BY c.as_of_date DESC, a.name, u.model_no;

\echo '== Q1-c. 비교 불가·미수집 사유 =='
SELECT status_reason, count(*) FROM unit_comparison()
WHERE comparison_status IN ('not_comparable', 'not_collected') GROUP BY 1 ORDER BY 2 DESC;

-- ════════════════════════════════════════════════════════════
-- Q2. 공고별 일반·특별공급 세부유형 물량 (JOIN + GROUP BY + ROLLUP)
--     allocation에는 말단 유형만 있으므로 합계와 세부유형이 이중으로 더해지지 않는다.
-- ════════════════════════════════════════════════════════════
\echo '== Q2. 공고별 공급유형 집계(상위 5개 공고) =='
WITH top AS (SELECT id FROM announcement ORDER BY total_households DESC NULLS LAST, id LIMIT 5)
SELECT a.name,
       CASE WHEN al.supply_category = 'general' THEN '일반' ELSE '특별' END AS supply_group,
       al.supply_category, sum(al.household_count) AS households
FROM top JOIN announcement a ON a.id = top.id
JOIN unit_type u ON u.announcement_id = a.id
JOIN allocation al ON al.unit_type_id = u.id
GROUP BY ROLLUP (a.name, 2, al.supply_category)
HAVING a.name IS NOT NULL
ORDER BY a.name, supply_group NULLS LAST, al.supply_category NULLS LAST;

-- ════════════════════════════════════════════════════════════
-- Q3. 회원이 아직 관심 목록에 넣지 않은 접수 예정·진행 공고 (NOT EXISTS)
-- ════════════════════════════════════════════════════════════
\echo '== Q3. 회원 demo_a가 관심 목록에 넣지 않은 공고(접수 종료일 :as_of 이후) =='
SELECT a.id, a.name, a.receipt_begin, a.receipt_end
FROM announcement a
WHERE a.receipt_end >= :'as_of'::date
  AND NOT EXISTS (SELECT 1 FROM watchlist w JOIN app_user m ON m.id = w.app_user_id
                  WHERE m.login_id = 'demo_a' AND w.announcement_id = a.id)
ORDER BY a.receipt_begin, a.id
LIMIT 10;

-- ════════════════════════════════════════════════════════════
-- Q4. 같은 원천 객체의 최신 관측 선택 (DISTINCT ON + 동시각 동률은 id로 해소)
-- ════════════════════════════════════════════════════════════
\echo '== Q4. 공고별 최신 원본 관측과 관측 횟수 =='
SELECT DISTINCT ON (s.external_key)
       s.external_key, s.observed_at, s.id AS latest_source_record_id,
       count(*) OVER (PARTITION BY s.external_key) AS observations,
       s.content_hash <> lag(s.content_hash) OVER (PARTITION BY s.external_key ORDER BY s.observed_at, s.id) AS changed_from_previous
FROM source_record s
WHERE s.external_key LIKE 'applyhome:%' AND s.external_key NOT LIKE 'applyhome:%:%:%'
ORDER BY s.external_key, s.observed_at DESC, s.id DESC
LIMIT 10;

-- ════════════════════════════════════════════════════════════
-- C. 여러 행에 걸친 무결성 검증 (행 단위 CHECK로 표현할 수 없는 조건)
-- ════════════════════════════════════════════════════════════
\echo '== C1. 특별공급 세부유형 합 = 원천의 특별공급 합계? (special_etc 포함/제외 비교) =='
SELECT count(*) AS unit_types_checked,
       count(*) FILTER (WHERE leaf_sum <> u.reported_special_households) AS mismatched,
       count(*) FILTER (WHERE leaf_sum - etc_sum <> u.reported_special_households) AS mismatched_if_etc_excluded
FROM unit_type u
CROSS JOIN LATERAL (SELECT coalesce(sum(household_count), 0) AS leaf_sum,
                           coalesce(sum(household_count) FILTER (WHERE supply_category = 'special_etc'), 0) AS etc_sum
                    FROM allocation WHERE unit_type_id = u.id AND supply_category <> 'general') s
WHERE u.reported_special_households IS NOT NULL;

\echo '== C1-b. 불일치 주택형 상세 =='
SELECT a.name, u.house_type, u.reported_special_households,
       (SELECT coalesce(sum(household_count), 0) FROM allocation WHERE unit_type_id = u.id AND supply_category <> 'general') AS leaf_sum
FROM unit_type u JOIN announcement a ON a.id = u.announcement_id
WHERE u.reported_special_households <> (SELECT coalesce(sum(household_count), 0) FROM allocation WHERE unit_type_id = u.id AND supply_category <> 'general');

\echo '== C2. 주택형 (일반 + 특별) 합 = 공고 총 공급세대수? =='
SELECT count(*) AS announcements_checked,
       count(*) FILTER (WHERE units_total = a.total_households) AS equal,
       count(*) FILTER (WHERE units_total <> a.total_households) AS different
FROM announcement a
JOIN LATERAL (SELECT sum(coalesce(reported_general_households, 0) + coalesce(reported_special_households, 0)) AS units_total
              FROM unit_type WHERE announcement_id = a.id) t ON t.units_total IS NOT NULL;

\echo '== C2-b. 차이가 큰 공고(상위 5) =='
SELECT a.name, a.total_households, sum(coalesce(u.reported_general_households, 0) + coalesce(u.reported_special_households, 0)) AS units_total
FROM announcement a JOIN unit_type u ON u.announcement_id = a.id
GROUP BY a.id
HAVING sum(coalesce(u.reported_general_households, 0) + coalesce(u.reported_special_households, 0)) <> a.total_households
ORDER BY a.total_households - sum(coalesce(u.reported_general_households, 0) + coalesce(u.reported_special_households, 0)) DESC
LIMIT 5;

\echo '== C3. 전용면적 확인 상태 =='
SELECT exclusive_area_status, count(*) FROM unit_type GROUP BY 1 ORDER BY 1;

\echo '== C4. 공고 주소 매칭 결과(현재) =='
SELECT method, status, count(*) FROM address_match WHERE is_current GROUP BY 1, 2 ORDER BY 1, 2;

\echo '== C5. 거래 식별: 동일 속성 복수 거래·해제·최신 수집에서 사라진 거래 =='
SELECT count(*) AS trades,
       count(*) FILTER (WHERE occurrence_no > 1) AS same_attribute_extra_trades,
       count(*) FILTER (WHERE cancellation_status = 'reported_cancelled') AS reported_cancelled,
       count(*) FILTER (WHERE cancellation_status = 'unknown') AS cancellation_unknown,
       count(*) FILTER (WHERE NOT is_present_in_latest) AS missing_from_latest
FROM apartment_trade;

\echo '== C6. 고아 행 점검(FK가 있으면 항상 0이어야 함) =='
SELECT (SELECT count(*) FROM unit_type u WHERE NOT EXISTS (SELECT 1 FROM announcement a WHERE a.id = u.announcement_id)) AS orphan_unit_types,
       (SELECT count(*) FROM apartment_trade t WHERE NOT EXISTS (SELECT 1 FROM region r WHERE r.region_code = t.region_code)) AS orphan_trades;
