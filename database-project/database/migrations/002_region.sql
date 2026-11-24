-- 002 · 법정동 지역 (행정안전부 법정동코드)
-- 한 행 = 법정동 코드 체계의 지역 1개(시도/시군구/읍면동/리). 자기참조 FK로 계층을 표현한다.

CREATE TABLE region (
  region_code     char(10)  PRIMARY KEY CHECK (region_code ~ '^[0-9]{10}$'),
  parent_code     char(10)  REFERENCES region (region_code) ON UPDATE RESTRICT ON DELETE RESTRICT,
  name            text      NOT NULL,            -- 최하위 명칭(예: 봉천동)
  full_name       text      NOT NULL,            -- 전체 명칭(예: 서울특별시 관악구 봉천동)
  level           smallint  NOT NULL CHECK (level BETWEEN 1 AND 4),  -- 1 시도, 2 시군구, 3 읍면동, 4 리
  sgg_code        char(5)   GENERATED ALWAYS AS (left(region_code, 5)) STORED,  -- 실거래 조회 단위(LAWD_CD)
  adopted_on      date,                          -- 생성일(adpt_de)
  last_source_record_id bigint REFERENCES source_record (id) ON DELETE RESTRICT,
  -- 시도는 부모가 없고, 그 외 단계는 부모가 있어야 한다.
  CONSTRAINT region_parent_by_level CHECK ((level = 1) = (parent_code IS NULL)),
  CONSTRAINT region_not_own_parent CHECK (parent_code IS DISTINCT FROM region_code)
);

CREATE INDEX region_parent ON region (parent_code);
CREATE INDEX region_full_name ON region (full_name);
