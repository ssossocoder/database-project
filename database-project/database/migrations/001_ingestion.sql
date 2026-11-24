-- 001 · 수집 실행과 원본 관측
-- 업무 객체(공고·거래)와 "언제 무엇을 받아왔는가"를 분리한다.
-- 한 번의 API 수집 = ingestion_run 1행, 응답 안의 항목 1개 = source_record 1행.

CREATE TABLE ingestion_run (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service         text        NOT NULL
                  CHECK (service IN ('applyhome_announcement', 'applyhome_unit_type', 'molit_trade', 'mois_region', 'address_match')),
  -- 같은 범위의 수집을 묶는 키. 예) molit_trade:11620:202608, applyhome_unit_type:2026000426:2026000426
  scope_key       text        NOT NULL CHECK (scope_key <> ''),
  scope           jsonb       NOT NULL DEFAULT '{}'::jsonb,   -- 인증키를 제외한 요청 조건
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  status          text        NOT NULL DEFAULT 'running'
                  CHECK (status IN ('running', 'succeeded', 'failed')),
  expected_count  integer     CHECK (expected_count >= 0),     -- API가 알려준 전체 건수
  fetched_count   integer     CHECK (fetched_count >= 0),      -- 실제 받은 행 수
  rejected_count  integer     CHECK (rejected_count >= 0),     -- 원본은 보존했지만 정규화에 실패한 행 수
  error_code      text,
  error_message   text,
  -- 상태 조합 제한: 실행 중이면 종료 시각이 없고, 끝났으면 반드시 있다.
  CONSTRAINT ingestion_run_finish_state CHECK ((status = 'running') = (finished_at IS NULL)),
  CONSTRAINT ingestion_run_failed_has_code CHECK (status <> 'failed' OR error_code IS NOT NULL),
  -- 성공으로 기록하려면 받은 행 수가 전체 건수와 같아야 한다(부분 수집을 성공으로 남기지 않음).
  CONSTRAINT ingestion_run_complete_success CHECK (status <> 'succeeded' OR expected_count = fetched_count),
  CONSTRAINT ingestion_run_time_order CHECK (finished_at IS NULL OR finished_at >= started_at)
);

-- "범위별 최신 성공 수집"을 찾는 질의(비교 가능 여부 판정)에 사용
CREATE INDEX ingestion_run_scope_latest ON ingestion_run (scope_key, finished_at DESC, id DESC) WHERE status = 'succeeded';

CREATE TABLE source_record (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ingestion_run_id  bigint      NOT NULL REFERENCES ingestion_run (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  endpoint          text        NOT NULL,
  external_key      text        NOT NULL,   -- 원천 기준의 식별 후보(공고키, 지역코드, 거래 지문 등)
  page_no           integer     NOT NULL CHECK (page_no >= 1),
  row_no            integer     NOT NULL CHECK (row_no >= 1),
  payload           jsonb       NOT NULL,   -- 응답 항목 원문(정규화 실패 시 재처리 근거)
  content_hash      char(64)    NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  observed_at       timestamptz NOT NULL,
  -- 한 실행 안에서 같은 페이지·같은 위치의 항목은 하나뿐
  CONSTRAINT source_record_position UNIQUE (ingestion_run_id, page_no, row_no)
);

-- 같은 원천 객체의 "최신 관측" 선택: external_key별 observed_at DESC, id DESC(동시각 동률 해소)
CREATE INDEX source_record_latest ON source_record (external_key, observed_at DESC, id DESC);
