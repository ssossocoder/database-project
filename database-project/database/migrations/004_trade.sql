-- 004 · 아파트 매매 실거래 (국토교통부)
-- 거래는 공고에 종속되지 않은 독립 사실이다. announcement_id를 두지 않는다.
--
-- 식별 문제: 원천은 거래 고유 ID를 제공하지 않는다(aptSeq는 단지 일련번호).
--   · trade_fingerprint = 변하지 않는 거래 속성(단지·동·층·면적·계약일·금액·지번)의 해시
--   · 같은 지문이 한 번의 완전한 수집(시군구·계약월) 안에 k번 나오면 occurrence_no = 1..k 로 별개 거래로 보존
--   → 같은 응답 재적재: (지문, 순번)이 같으므로 업무 행 증가 없음
--   → 해제(취소) 표시: 지문에 포함하지 않으므로 같은 행의 상태만 갱신
--   → 금액·날짜 정정: 지문이 달라져 새 행. 이전 행은 최신 수집에서 사라졌다고 표시(is_present_in_latest=false), 삭제하지 않음
--   가격·날짜·면적이 같다는 이유만으로 두 거래를 하나로 합치지 않는다.

CREATE TABLE apartment_trade (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  region_code           char(10)     NOT NULL REFERENCES region (region_code) ON UPDATE RESTRICT ON DELETE RESTRICT,
  sgg_code              char(5)      NOT NULL,   -- 수집 범위(LAWD_CD)
  deal_ym               char(6)      NOT NULL,   -- 수집 범위(DEAL_YMD)
  apt_seq               text,                    -- 단지 일련번호(거래 ID 아님)
  apartment_name        text         NOT NULL,
  apt_dong              text,
  jibun                 text,
  floor                 smallint,
  build_year            smallint     CHECK (build_year BETWEEN 1900 AND 2100),
  deal_date             date         NOT NULL,
  price_won             bigint       NOT NULL CHECK (price_won > 0),
  exclusive_area_m2     numeric(8,4) NOT NULL CHECK (exclusive_area_m2 > 0),
  cancellation_status   text         NOT NULL CHECK (cancellation_status IN ('not_reported', 'reported_cancelled', 'unknown')),
  cancellation_date     date,
  registration_date     date,                    -- 등기일자(rgstDate), 미제공은 NULL
  dealing_type          text,                    -- 중개/직거래
  trade_fingerprint     char(64)     NOT NULL CHECK (trade_fingerprint ~ '^[0-9a-f]{64}$'),
  occurrence_no         smallint     NOT NULL CHECK (occurrence_no >= 1),
  first_seen_run_id     bigint       NOT NULL REFERENCES ingestion_run (id) ON DELETE RESTRICT,
  last_seen_run_id      bigint       NOT NULL REFERENCES ingestion_run (id) ON DELETE RESTRICT,
  is_present_in_latest  boolean      NOT NULL DEFAULT true,
  last_source_record_id bigint       NOT NULL REFERENCES source_record (id) ON DELETE RESTRICT,
  CONSTRAINT apartment_trade_identity UNIQUE (trade_fingerprint, occurrence_no),
  CONSTRAINT apartment_trade_scope_region CHECK (sgg_code = left(region_code, 5)),
  CONSTRAINT apartment_trade_scope_month  CHECK (deal_ym = to_char(deal_date, 'YYYYMM')),
  -- 해제일은 해제로 표시된 거래에만 존재하고 계약일 이후여야 한다.
  CONSTRAINT apartment_trade_cancel_date CHECK (cancellation_date IS NULL OR (cancellation_status = 'reported_cancelled' AND cancellation_date >= deal_date)),
  CONSTRAINT apartment_trade_run_order CHECK (first_seen_run_id <= last_seen_run_id)
);

-- 비교 질의: 같은 법정동 → 계약일 범위 → 전용면적 범위 (3차에서 EXPLAIN으로 전후 비교 예정)
CREATE INDEX apartment_trade_compare ON apartment_trade (region_code, deal_date, exclusive_area_m2);
-- 수집 범위 단위 갱신(최신 수집에서 사라진 거래 표시)
CREATE INDEX apartment_trade_scope ON apartment_trade (sgg_code, deal_ym);
