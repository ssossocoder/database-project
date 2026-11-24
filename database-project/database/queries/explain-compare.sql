-- 인덱스 전후 실행계획 비교: 참고 거래 조회(같은 법정동 + 12개월 + 전용 ±5%)
-- 같은 데이터·같은 질의에서 apartment_trade_compare 인덱스 유무만 바꾼다. 인덱스 제거는 트랜잭션 안에서 하고 ROLLBACK.
\set region '\'1159010200\''
\set d1 '\'2025-07-02\''
\set d2 '\'2026-07-01\''
\set amin 55.7449
\set amax 61.6127
SELECT count(*) AS total_trades, pg_size_pretty(pg_relation_size('apartment_trade')) AS table_size,
       pg_size_pretty(pg_relation_size('apartment_trade_compare')) AS index_size FROM apartment_trade;
ANALYZE apartment_trade;
\echo '== [A] 인덱스 있음 (워밍업 1회 후 측정) =='
SELECT count(*) FROM apartment_trade WHERE region_code = :region AND deal_date BETWEEN :d1 AND :d2 AND exclusive_area_m2 BETWEEN :amin AND :amax;
EXPLAIN (ANALYZE, BUFFERS, COSTS)
SELECT count(*), percentile_cont(0.5) WITHIN GROUP (ORDER BY price_won)
FROM apartment_trade
WHERE region_code = :region AND deal_date BETWEEN :d1 AND :d2 AND exclusive_area_m2 BETWEEN :amin AND :amax
  AND cancellation_status = 'not_reported' AND is_present_in_latest;
BEGIN;
DROP INDEX apartment_trade_compare;
\echo '== [B] 인덱스 없음 =='
EXPLAIN (ANALYZE, BUFFERS, COSTS)
SELECT count(*), percentile_cont(0.5) WITHIN GROUP (ORDER BY price_won)
FROM apartment_trade
WHERE region_code = :region AND deal_date BETWEEN :d1 AND :d2 AND exclusive_area_m2 BETWEEN :amin AND :amax
  AND cancellation_status = 'not_reported' AND is_present_in_latest;
ROLLBACK;
\echo '== [C] 전체 비교 함수(주택형 4,299개) 실행 시간 =='
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON) SELECT count(*) FROM unit_comparison();
