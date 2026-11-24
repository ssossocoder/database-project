-- 007 · 데이터 사전: 테이블 "한 행의 의미"와 컬럼 의미·단위·NULL 의미·API 원천 필드를 카탈로그에 기록한다.
-- 별첨 데이터 사전은 이 주석에서 자동 생성한다(scripts/data-dictionary.ts).
-- 표기: [API: 필드] 원천 응답 필드, [NULL] NULL의 의미, [단위] 단위·정밀도

COMMENT ON TABLE ingestion_run   IS '[핵심] 한 행 = 공공 API 수집 실행 1회(범위 1개). 성공·실패와 건수를 남겨 미수집과 0건을 구분한다.';
COMMENT ON COLUMN ingestion_run.scope_key      IS '수집 범위 키. 예) molit_trade:11620:202608. 비교 가능 여부(미수집) 판정에 사용';
COMMENT ON COLUMN ingestion_run.status         IS 'running / succeeded / failed. succeeded는 expected_count = fetched_count일 때만 허용';
COMMENT ON COLUMN ingestion_run.expected_count IS 'API가 알려 준 전체 건수(청약홈 matchCount, 실거래 totalCount). [NULL] 수집 단계에서 실패';
COMMENT ON COLUMN ingestion_run.fetched_count  IS '실제로 받은 행 수';
COMMENT ON COLUMN ingestion_run.rejected_count IS '원본은 보존했지만 정규화·참조 검사에 실패해 업무 테이블에 넣지 않은 행 수';
COMMENT ON COLUMN ingestion_run.error_code     IS '실패 코드(API 코드 또는 PostgreSQL SQLSTATE). [NULL] 실패가 아님';

COMMENT ON TABLE source_record IS '[핵심] 한 행 = 한 수집 실행에서 관측한 원천 항목 1개(원문 JSON). 재수집할 때마다 새 관측이 쌓인다.';
COMMENT ON COLUMN source_record.external_key IS '원천 기준 식별 후보. 공고 applyhome:주택관리번호:공고번호, 주택형 +:모델번호, 거래 molit:거래지문';
COMMENT ON COLUMN source_record.payload      IS '응답 항목 원문(인증키 제외). 정규화 오류 재처리·출처 추적 근거';
COMMENT ON COLUMN source_record.content_hash IS '원문의 SHA-256(키 정렬 JSON). 관측 간 변경 여부 비교';

COMMENT ON TABLE region IS '[핵심] 한 행 = 법정동 코드 체계의 지역 1개(시도·시군구·읍면동·리). 자기참조로 계층 표현.';
COMMENT ON COLUMN region.region_code IS '법정동 코드 10자리 [API: region_cd]';
COMMENT ON COLUMN region.parent_code IS '상위 지역 [API: locathigh_cd]. [NULL] 시도(최상위)';
COMMENT ON COLUMN region.full_name   IS '전체 명칭 [API: locatadd_nm]. 공고 주소 접두 일치 매칭에 사용';
COMMENT ON COLUMN region.level       IS '1 시도, 2 시군구, 3 읍면동, 4 리(코드 자릿수 규칙으로 계산)';
COMMENT ON COLUMN region.sgg_code    IS '앞 5자리(생성 컬럼). 실거래 조회 단위 LAWD_CD';

COMMENT ON TABLE announcement IS '[핵심] 한 행 = 청약홈이 식별하는 APT 일반 공고 1건. 업무키 (source, 주택관리번호, 공고번호).';
COMMENT ON COLUMN announcement.house_manage_no  IS '주택관리번호 [API: HOUSE_MANAGE_NO]. 계산 대상이 아니므로 문자열 보존';
COMMENT ON COLUMN announcement.notice_no        IS '공고번호 [API: PBLANC_NO]';
COMMENT ON COLUMN announcement.name             IS '주택명 [API: HOUSE_NM]';
COMMENT ON COLUMN announcement.house_secd       IS '주택구분 [API: HOUSE_SECD]. 현재 범위는 01(APT)만 CHECK로 허용';
COMMENT ON COLUMN announcement.supply_address   IS '공급위치 원문 [API: HSSPLY_ADRES]. 법정동 매칭의 입력';
COMMENT ON COLUMN announcement.supply_zip       IS '우편번호 [API: HSSPLY_ZIP]. 구 6자리·신 5자리 혼재';
COMMENT ON COLUMN announcement.subscription_area_code IS '청약홈 공급지역코드 [API: SUBSCRPT_AREA_CODE]. 법정동 코드가 아니므로 거래 연결에 쓰지 않음';
COMMENT ON COLUMN announcement.total_households IS '단지 공급규모(세대) [API: TOT_SUPLY_HSHLDCO]. 본청약은 이번 모집 세대수와 다를 수 있음';
COMMENT ON COLUMN announcement.notice_date      IS '모집공고일 [API: RCRIT_PBLANC_DE]. 시세 비교의 기준일';
COMMENT ON COLUMN announcement.special_receipt_begin IS '특별공급 접수 시작 [API: SPSPLY_RCEPT_BGNDE]. [NULL] 미제공';
COMMENT ON COLUMN announcement.receipt_begin    IS '일반공급 접수 시작 [API: RCEPT_BGNDE]';
COMMENT ON COLUMN announcement.receipt_end      IS '일반공급 접수 종료 [API: RCEPT_ENDDE]';
COMMENT ON COLUMN announcement.winner_date      IS '당첨자 발표일 [API: PRZWNER_PRESNATN_DE]';
COMMENT ON COLUMN announcement.contract_begin   IS '계약 시작 [API: CNTRCT_CNCLS_BGNDE]';
COMMENT ON COLUMN announcement.move_in_ym       IS '입주예정월 YYYYMM [API: MVN_PREARNGE_YM]';
COMMENT ON COLUMN announcement.notice_url       IS '청약홈 공고 상세 URL [API: PBLANC_URL]';
COMMENT ON COLUMN announcement.content_hash     IS '업무 필드의 해시. 재수집 시 변경 여부 판정(content_changed_at 갱신)';

COMMENT ON TABLE unit_type IS '[핵심] 한 행 = 공고 안의 주택형(모델) 1개. 가격·면적 비교의 단위. 업무키 (announcement_id, model_no).';
COMMENT ON COLUMN unit_type.model_no        IS '모델번호 [API: MODEL_NO]. 앞자리 0 보존(문자열)';
COMMENT ON COLUMN unit_type.house_type      IS '주택형 원문 [API: HOUSE_TY]. 청약홈 표기상 주거전용면적(+타입)';
COMMENT ON COLUMN unit_type.supply_area_m2  IS '주택공급면적 ㎡ [API: SUPLY_AR] [단위] numeric(9,4)';
COMMENT ON COLUMN unit_type.exclusive_area_m2 IS '주거전용면적 ㎡ [단위] numeric(9,4). [NULL] 미확인 → 직접 비교하지 않음';
COMMENT ON COLUMN unit_type.exclusive_area_status IS 'unverified / inferred(주택형 표기+면적비 규칙) / verified(청약홈 공고 대조)';
COMMENT ON COLUMN unit_type.max_price_won   IS '분양최고금액(원) [API: LTTOT_TOP_AMOUNT ×10,000] [단위] bigint 원';
COMMENT ON COLUMN unit_type.max_price_raw   IS '원천 금액 원문(만원, 쉼표 포함 가능)';
COMMENT ON COLUMN unit_type.reported_general_households IS '일반공급 세대수 원문 [API: SUPLY_HSHLDCO]';
COMMENT ON COLUMN unit_type.reported_special_households IS '특별공급 합계 원문 [API: SPSPLY_HSHLDCO]. 파생 합계이므로 집계에 쓰지 않고 검증(C1)에만 사용';

COMMENT ON TABLE allocation IS '[핵심] 한 행 = 주택형의 말단 공급유형 1개(일반 또는 특별공급 세부유형). 합계 행은 저장하지 않는다.';
COMMENT ON COLUMN allocation.supply_category IS 'general, special_multichild[MNYCH], special_newlywed[NWWDS], special_first_life[LFE_FRST], special_old_parent[OLD_PARNTS_SUPORT], special_institution[INSTT_RECOMEND], special_transfer[TRANSR_INSTT_ENFSN], special_youth[YGMN], special_newborn[NWBB], special_etc[ETC] (_HSHLDCO)';
COMMENT ON COLUMN allocation.household_count IS '세대수. 0 = 0세대 공급. 원천 미제공이면 행 자체가 없음';

COMMENT ON TABLE address_match IS '[핵심] 한 행 = 공고 주소의 법정동 매칭 시도 1회. 이력 보존, 공고당 현재 결과(is_current) 최대 1건.';
COMMENT ON COLUMN address_match.method      IS 'region_name_rule(법정동 전체 명칭 접두 일치) / juso_api(도로명주소 검색 API admCd) / manual';
COMMENT ON COLUMN address_match.status      IS 'matched / unmatched / ambiguous(같은 길이 후보 여러 개)';
COMMENT ON COLUMN address_match.region_code IS '매칭된 읍면동 이하 법정동. [NULL] 매칭 실패·모호';
COMMENT ON COLUMN address_match.evidence    IS '정규화한 주소, 후보 목록, API 응답 요약';

COMMENT ON TABLE apartment_trade IS '[핵심] 한 행 = 국토교통부 실거래 1건(공고와 독립된 사실). 업무키 (거래지문, 순번).';
COMMENT ON COLUMN apartment_trade.region_code       IS '법정동 [API: sggCd + umdCd]';
COMMENT ON COLUMN apartment_trade.apt_seq           IS '단지 일련번호 [API: aptSeq]. 거래 ID가 아님';
COMMENT ON COLUMN apartment_trade.apartment_name    IS '단지명 [API: aptNm]';
COMMENT ON COLUMN apartment_trade.deal_date         IS '계약일 [API: dealYear·dealMonth·dealDay]';
COMMENT ON COLUMN apartment_trade.price_won         IS '거래금액(원) [API: dealAmount ×10,000] [단위] bigint 원';
COMMENT ON COLUMN apartment_trade.exclusive_area_m2 IS '전용면적 ㎡ [API: excluUseAr]';
COMMENT ON COLUMN apartment_trade.build_year        IS '건축년도 [API: buildYear]. [NULL] 미제공';
COMMENT ON COLUMN apartment_trade.cancellation_status IS 'reported_cancelled(해제 표시) / not_reported(필드는 있으나 해제 표시 없음) / unknown(필드 미제공) [API: cdealType]';
COMMENT ON COLUMN apartment_trade.cancellation_date IS '해제사유 발생일 [API: cdealDay, YY.MM.DD]. [NULL] 해제 아님';
COMMENT ON COLUMN apartment_trade.registration_date IS '등기일자 [API: rgstDate]. [NULL] 미등기 또는 미제공';
COMMENT ON COLUMN apartment_trade.trade_fingerprint IS '변하지 않는 거래 속성(시군구·법정동·단지·동·지번·층·면적·계약일·금액)의 SHA-256. 해제·등기 필드는 제외';
COMMENT ON COLUMN apartment_trade.occurrence_no     IS '한 번의 완전한 수집 안에서 같은 지문이 k번 나오면 1..k. 속성이 같은 별개 거래를 보존';
COMMENT ON COLUMN apartment_trade.is_present_in_latest IS '해당 (시군구, 계약월)의 최신 성공 수집에 나타났는가. false = 정정 전 값 또는 원천 삭제 가능성(삭제하지 않음)';

COMMENT ON TABLE app_user  IS '[경량] 한 행 = 회원 1명. 2차는 시드만, 인증·소유권 검사는 최종 단계.';
COMMENT ON TABLE watchlist IS '[경량] 한 행 = 회원이 저장한 공고 1건(회원–공고 N:M 해소). UNIQUE(app_user_id, announcement_id).';
COMMENT ON FUNCTION unit_comparison(date, numeric) IS '주택형별 비교 상태(not_comparable / not_collected / no_trades / comparable)와 참고 거래 건수·중앙값. p_as_of NULL이면 각 공고의 모집공고일 기준';

-- 나머지 컬럼(식별자·추적·일정 보조)
COMMENT ON COLUMN ingestion_run.id IS '대리키(실행 순서)';
COMMENT ON COLUMN ingestion_run.service IS '수집 대상: applyhome_announcement / applyhome_unit_type / molit_trade / mois_region';
COMMENT ON COLUMN ingestion_run.scope IS '요청 조건(jsonb, 인증키 제외)';
COMMENT ON COLUMN ingestion_run.started_at IS '실행 시작 시각';
COMMENT ON COLUMN ingestion_run.finished_at IS '종료 시각. [NULL] 실행 중(running)일 때만';
COMMENT ON COLUMN ingestion_run.error_message IS '키를 제거한 오류 메시지(최대 500자)';
COMMENT ON COLUMN source_record.id IS '대리키';
COMMENT ON COLUMN source_record.ingestion_run_id IS '이 항목을 받은 수집 실행(RESTRICT)';
COMMENT ON COLUMN source_record.endpoint IS '호출한 API 기능 URL';
COMMENT ON COLUMN source_record.page_no IS '응답 페이지 번호';
COMMENT ON COLUMN source_record.row_no IS '페이지 안의 순서(1부터)';
COMMENT ON COLUMN source_record.observed_at IS '응답을 받은 시각(같은 페이지는 동일 → 최신 선택 시 id로 동률 해소)';
COMMENT ON COLUMN region.name IS '최하위 명칭 [API: locallow_nm]';
COMMENT ON COLUMN region.adopted_on IS '생성일 [API: adpt_de]. [NULL] 미제공';
COMMENT ON COLUMN region.last_source_record_id IS '최신 원본 관측. [NULL] 수동 입력';
COMMENT ON COLUMN announcement.id IS '대리키(관심 목록·주소 매칭이 참조)';
COMMENT ON COLUMN announcement.source IS '원천 시스템. 현재 applyhome만 허용';
COMMENT ON COLUMN announcement.house_dtl_secd IS '주택상세구분 [API: HOUSE_DTL_SECD] (민영/국민)';
COMMENT ON COLUMN announcement.house_dtl_secd_name IS '주택상세구분명 [API: HOUSE_DTL_SECD_NM]';
COMMENT ON COLUMN announcement.subscription_area_name IS '공급지역명 [API: SUBSCRPT_AREA_CODE_NM]';
COMMENT ON COLUMN announcement.special_receipt_end IS '특별공급 접수 종료 [API: SPSPLY_RCEPT_ENDDE]';
COMMENT ON COLUMN announcement.contract_end IS '계약 종료 [API: CNTRCT_CNCLS_ENDDE]';
COMMENT ON COLUMN announcement.homepage_url IS '분양 홈페이지 [API: HMPG_ADRES]';
COMMENT ON COLUMN announcement.first_seen_at IS '처음 적재된 시각';
COMMENT ON COLUMN announcement.last_seen_at IS '가장 최근 수집에서 관측된 시각';
COMMENT ON COLUMN announcement.content_changed_at IS '업무 필드가 마지막으로 바뀐 시각(해시 비교)';
COMMENT ON COLUMN announcement.last_source_record_id IS '최신 원본 관측(출처 추적, RESTRICT)';
COMMENT ON COLUMN unit_type.id IS '대리키(공급유형·비교 저장이 참조)';
COMMENT ON COLUMN unit_type.announcement_id IS '소속 공고(RESTRICT: 이력이 참조하므로 공고 삭제 금지)';
COMMENT ON COLUMN unit_type.exclusive_area_evidence IS '전용면적 근거(추정 규칙의 비율 또는 공고 대조 내용). unverified가 아니면 필수';
COMMENT ON COLUMN unit_type.content_hash IS '주택형·공급유형 업무 필드의 해시';
COMMENT ON COLUMN unit_type.last_seen_at IS '가장 최근 수집에서 관측된 시각';
COMMENT ON COLUMN unit_type.last_source_record_id IS '최신 원본 관측';
COMMENT ON COLUMN allocation.unit_type_id IS '소속 주택형(CASCADE: 주택형의 구성 요소)';
COMMENT ON COLUMN allocation.last_source_record_id IS '최신 원본 관측';
COMMENT ON COLUMN address_match.id IS '대리키(매칭 시도 순서)';
COMMENT ON COLUMN address_match.announcement_id IS '대상 공고';
COMMENT ON COLUMN address_match.raw_address IS '매칭에 쓴 공고 주소 원문';
COMMENT ON COLUMN address_match.matched_at IS '시도 시각';
COMMENT ON COLUMN address_match.is_current IS '현재 결과 여부. 새 시도 시 이전 행은 false로 보존';
COMMENT ON COLUMN apartment_trade.id IS '대리키(비교 저장이 참조)';
COMMENT ON COLUMN apartment_trade.sgg_code IS '수집 범위 시군구 LAWD_CD (region_code 앞 5자리와 같아야 함, CHECK)';
COMMENT ON COLUMN apartment_trade.deal_ym IS '수집 범위 계약월 DEAL_YMD (계약일과 일치, CHECK)';
COMMENT ON COLUMN apartment_trade.apt_dong IS '동 [API: aptDong]. [NULL] 미제공';
COMMENT ON COLUMN apartment_trade.jibun IS '지번 [API: jibun]';
COMMENT ON COLUMN apartment_trade.floor IS '층 [API: floor]. 지하는 음수';
COMMENT ON COLUMN apartment_trade.dealing_type IS '거래유형 [API: dealingGbn] (중개/직거래)';
COMMENT ON COLUMN apartment_trade.first_seen_run_id IS '처음 관측된 수집 실행';
COMMENT ON COLUMN apartment_trade.last_seen_run_id IS '가장 최근 관측된 수집 실행';
COMMENT ON COLUMN apartment_trade.last_source_record_id IS '최신 원본 관측';
COMMENT ON COLUMN app_user.id IS '대리키';
COMMENT ON COLUMN app_user.login_id IS '로그인 ID(소문자 정규화, UNIQUE)';
COMMENT ON COLUMN app_user.password_hash IS '비밀번호 해시(평문 저장 금지). 2차 시드는 더미 값';
COMMENT ON COLUMN app_user.created_at IS '가입 시각';
COMMENT ON COLUMN watchlist.id IS '대리키(판단 노트가 참조 예정)';
COMMENT ON COLUMN watchlist.app_user_id IS '소유 회원(CASCADE: 탈퇴 시 본인 목록만 삭제)';
COMMENT ON COLUMN watchlist.announcement_id IS '저장한 공고(RESTRICT)';
COMMENT ON COLUMN watchlist.status IS 'interested / reviewing / applied / dropped';
COMMENT ON COLUMN watchlist.created_at IS '저장 시각';
COMMENT ON COLUMN watchlist.updated_at IS '상태 변경 시각';
