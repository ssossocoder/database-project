-- 003 · 청약 공고 → 주택형 → 공급 세부유형, 공고 주소의 지역 매칭
-- 공고·주택형은 삭제하지 않는다(관심 목록·비교 이력이 참조). 원천에서 사라지면 last_seen_at으로 판단한다.

CREATE TABLE announcement (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source                text        NOT NULL DEFAULT 'applyhome' CHECK (source IN ('applyhome')),
  house_manage_no       varchar(20) NOT NULL CHECK (house_manage_no ~ '^[0-9]+$'),  -- 주택관리번호(문자열 보존)
  notice_no             varchar(20) NOT NULL CHECK (notice_no ~ '^[0-9]+$'),        -- 공고번호
  name                  text        NOT NULL,
  house_secd            char(2)     NOT NULL CHECK (house_secd = '01'),  -- 현재 범위: APT 일반 공고만
  house_dtl_secd        varchar(2),                  -- 민영/국민 구분 코드
  house_dtl_secd_name   text,
  supply_address        text,                        -- 공급위치 원문
  supply_zip            varchar(7),                  -- 우편번호(구 6자리·신 5자리 혼재)
  subscription_area_code varchar(5),                 -- 청약홈 공급지역코드(법정동 코드가 아님)
  subscription_area_name text,
  total_households      integer     CHECK (total_households >= 0),
  notice_date           date,                        -- 모집공고일
  special_receipt_begin date,
  special_receipt_end   date,
  receipt_begin         date,
  receipt_end           date,
  winner_date           date,                        -- 당첨자 발표일
  contract_begin        date,
  contract_end          date,
  move_in_ym            char(6)     CHECK (move_in_ym ~ '^[0-9]{4}(0[1-9]|1[0-2])$'),
  notice_url            text,
  homepage_url          text,
  content_hash          char(64)    NOT NULL,        -- 업무 필드 변경 감지
  first_seen_at         timestamptz NOT NULL DEFAULT now(),
  last_seen_at          timestamptz NOT NULL DEFAULT now(),
  content_changed_at    timestamptz NOT NULL DEFAULT now(),
  last_source_record_id bigint      NOT NULL REFERENCES source_record (id) ON DELETE RESTRICT,
  -- 대리키를 쓰더라도 같은 원천 공고의 중복 행을 막는 업무 키
  CONSTRAINT announcement_source_key UNIQUE (source, house_manage_no, notice_no),
  CONSTRAINT announcement_receipt_order  CHECK (receipt_begin IS NULL OR receipt_end IS NULL OR receipt_begin <= receipt_end),
  CONSTRAINT announcement_special_order  CHECK (special_receipt_begin IS NULL OR special_receipt_end IS NULL OR special_receipt_begin <= special_receipt_end),
  CONSTRAINT announcement_contract_order CHECK (contract_begin IS NULL OR contract_end IS NULL OR contract_begin <= contract_end),
  CONSTRAINT announcement_seen_order     CHECK (first_seen_at <= last_seen_at)
);

CREATE INDEX announcement_receipt ON announcement (receipt_begin);

CREATE TABLE unit_type (
  id                       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  announcement_id          bigint       NOT NULL REFERENCES announcement (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  model_no                 varchar(3)   NOT NULL CHECK (model_no ~ '^[0-9]{2,3}$'),  -- '01'의 앞자리 0 보존
  house_type               text         NOT NULL,          -- 주택형 원문(예: 084.8786A)
  supply_area_m2           numeric(9,4) CHECK (supply_area_m2 > 0),     -- 주택공급면적
  exclusive_area_m2        numeric(9,4) CHECK (exclusive_area_m2 > 0),  -- 주거전용면적(확인/추정된 경우만)
  -- unverified: 근거 없음 / inferred: 주택형 표기+면적비 규칙으로 추정 / verified: 원 공고문 등으로 확인
  exclusive_area_status    text         NOT NULL DEFAULT 'unverified'
                           CHECK (exclusive_area_status IN ('unverified', 'inferred', 'verified')),
  exclusive_area_evidence  text,
  max_price_won            bigint       CHECK (max_price_won >= 0),     -- 분양최고금액(원)
  max_price_raw            text,                                         -- 원천 값(만원) 원문
  reported_general_households integer   CHECK (reported_general_households >= 0),  -- 원천의 일반공급 세대수
  reported_special_households integer   CHECK (reported_special_households >= 0),  -- 원천의 특별공급 합계(파생 합계, 집계에 쓰지 않음)
  content_hash             char(64)     NOT NULL,
  last_seen_at             timestamptz  NOT NULL DEFAULT now(),
  last_source_record_id    bigint       NOT NULL REFERENCES source_record (id) ON DELETE RESTRICT,
  CONSTRAINT unit_type_model_key UNIQUE (announcement_id, model_no),
  -- 전용면적 값과 확인 상태는 함께 움직인다.
  CONSTRAINT unit_type_area_state CHECK ((exclusive_area_status = 'unverified') = (exclusive_area_m2 IS NULL)),
  CONSTRAINT unit_type_area_evidence CHECK (exclusive_area_status = 'unverified' OR exclusive_area_evidence IS NOT NULL),
  -- 전용면적은 공급면적보다 클 수 없다(둘 다 알려진 경우).
  CONSTRAINT unit_type_area_order CHECK (exclusive_area_m2 IS NULL OR supply_area_m2 IS NULL OR exclusive_area_m2 <= supply_area_m2)
);

CREATE INDEX unit_type_price ON unit_type (announcement_id, max_price_won);

-- 공급 세부유형: "말단" 유형만 저장한다(일반 + 특별공급 세부유형).
-- 특별공급 합계는 unit_type.reported_special_households에 원문으로만 두고, 합계와 세부유형을 함께 더하지 않는다.
CREATE TABLE allocation (
  unit_type_id          bigint   NOT NULL REFERENCES unit_type (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  supply_category       text     NOT NULL CHECK (supply_category IN (
                          'general',
                          'special_multichild', 'special_newlywed', 'special_first_life', 'special_old_parent',
                          'special_institution', 'special_transfer', 'special_youth', 'special_newborn', 'special_etc')),
  household_count       integer  NOT NULL CHECK (household_count >= 0),  -- 0은 "0세대 공급", 미제공은 행 없음
  last_source_record_id bigint   NOT NULL REFERENCES source_record (id) ON DELETE RESTRICT,
  PRIMARY KEY (unit_type_id, supply_category)
);

-- 공고 주소 → 법정동 매칭 시도 1회. 과거 시도는 보존하고 현재 결과는 공고당 최대 1건.
CREATE TABLE address_match (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  announcement_id  bigint      NOT NULL REFERENCES announcement (id) ON DELETE RESTRICT,
  raw_address      text        NOT NULL,
  method           text        NOT NULL CHECK (method IN ('juso_api', 'region_name_rule', 'manual')),
  status           text        NOT NULL CHECK (status IN ('matched', 'unmatched', 'ambiguous')),
  region_code      char(10)    REFERENCES region (region_code) ON DELETE RESTRICT,
  evidence         jsonb       NOT NULL DEFAULT '{}'::jsonb,   -- 후보 목록, API 응답 요약, 확인자 메모
  matched_at       timestamptz NOT NULL DEFAULT now(),
  is_current       boolean     NOT NULL DEFAULT true,
  -- 매칭 성공일 때만 지역이 있고, 그 지역은 법정동(읍면동) 단계여야 한다(아래 트리거가 단계 확인).
  CONSTRAINT address_match_region_state CHECK ((status = 'matched') = (region_code IS NOT NULL))
);

CREATE UNIQUE INDEX address_match_one_current ON address_match (announcement_id) WHERE is_current;

-- 행 단위 CHECK로는 다른 테이블(region.level)을 볼 수 없으므로 트리거로 확인한다.
CREATE FUNCTION address_match_check_level() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.region_code IS NOT NULL AND (SELECT level FROM region WHERE region_code = NEW.region_code) < 3 THEN
    RAISE EXCEPTION 'address_match.region_code(%)는 읍면동 이하 법정동이어야 합니다', NEW.region_code
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER address_match_level BEFORE INSERT OR UPDATE OF region_code ON address_match
  FOR EACH ROW EXECUTE FUNCTION address_match_check_level();
