-- 무결성 실패 사례: 잘못된 입력이 DB에서 거절되는지 실제 오류 메시지로 확인한다.
-- 모든 문장은 트랜잭션 안에서 실행하고 마지막에 ROLLBACK 하므로 데이터는 바뀌지 않는다.
\set ON_ERROR_STOP off
\set VERBOSITY default
BEGIN;
\echo '[1] 중복 업무키: 이미 있는 공고(주택관리번호·공고번호)를 다시 INSERT'
SAVEPOINT s; INSERT INTO announcement (house_manage_no, notice_no, name, house_secd, content_hash, last_source_record_id)
SELECT house_manage_no, notice_no, 'dup', '01', repeat('0',64), last_source_record_id FROM announcement WHERE house_manage_no='2026000153'; ROLLBACK TO s;
\echo '[2] 존재하지 않는 부모: 없는 공고 ID의 주택형'
SAVEPOINT s; INSERT INTO unit_type (announcement_id, model_no, house_type, content_hash, last_source_record_id) VALUES (999999999, '01', '084', repeat('0',64), 1); ROLLBACK TO s;
\echo '[3] 부모 삭제 시도: 주택형이 참조하는 공고 삭제(ON DELETE RESTRICT)'
SAVEPOINT s; DELETE FROM announcement WHERE house_manage_no='2026000153'; ROLLBACK TO s;
\echo '[4] 허용 범위 밖: 음수 분양가'
SAVEPOINT s; UPDATE unit_type SET max_price_won = -1 WHERE id = (SELECT min(id) FROM unit_type); ROLLBACK TO s;
\echo '[5] 상태 조합: 확인(verified) 상태인데 전용면적 NULL'
SAVEPOINT s; UPDATE unit_type SET exclusive_area_m2 = NULL WHERE exclusive_area_status='verified' AND id = (SELECT min(id) FROM unit_type WHERE exclusive_area_status='verified'); ROLLBACK TO s;
\echo '[6] 날짜 순서: 접수 시작일 > 종료일'
SAVEPOINT s; UPDATE announcement SET receipt_begin = receipt_end + 1 WHERE house_manage_no='2026000153'; ROLLBACK TO s;
\echo '[7] 목록 밖 값: 공급유형에 합계 행(special_total) 저장'
SAVEPOINT s; INSERT INTO allocation SELECT id, 'special_total', 30, last_source_record_id FROM unit_type LIMIT 1; ROLLBACK TO s;
\echo '[8] 부분 수집을 성공으로 기록(받은 7건 ≠ 전체 10건)'
SAVEPOINT s; INSERT INTO ingestion_run (service, scope_key, status, finished_at, expected_count, fetched_count) VALUES ('molit_trade','x','succeeded',now(),10,7); ROLLBACK TO s;
\echo '[9] 공고당 현재 주소 매칭 2건'
SAVEPOINT s; INSERT INTO address_match (announcement_id, raw_address, method, status) SELECT announcement_id, 'x', 'manual', 'unmatched' FROM address_match WHERE is_current LIMIT 1; ROLLBACK TO s;
\echo '[10] 시군구 단계로 주소 매칭(트리거)'
SAVEPOINT s; INSERT INTO address_match (announcement_id, raw_address, method, status, region_code, is_current) SELECT id, 'x', 'manual', 'matched', '1162000000', false FROM announcement LIMIT 1; ROLLBACK TO s;
\echo '[11] 거래의 해제일이 계약일보다 이름'
SAVEPOINT s; UPDATE apartment_trade SET cancellation_status='reported_cancelled', cancellation_date = deal_date - 1 WHERE id = (SELECT min(id) FROM apartment_trade); ROLLBACK TO s;
\echo '[12] 같은 회원이 같은 공고를 관심 목록에 두 번'
SAVEPOINT s; INSERT INTO watchlist (app_user_id, announcement_id) SELECT app_user_id, announcement_id FROM watchlist LIMIT 1; ROLLBACK TO s;
ROLLBACK;
