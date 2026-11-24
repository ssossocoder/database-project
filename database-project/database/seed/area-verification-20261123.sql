-- 전용면적 확인(2026-11-23): 관악·동작·금천 공고 18건의 청약홈 공고 상세 페이지와 대조.
-- 근거: 페이지 주석 "주택형=주거전용면적(type이 있는 경우 type포함)" + 주택형·주택공급면적·일반/특별 세대수·분양최고금액이 API 적재값과 모두 일치.
-- 대상 131개 주택형(2024000586 공공분양 1개는 상세 페이지 미제공으로 제외 → inferred 유지).
UPDATE unit_type u
SET exclusive_area_status = 'verified',
    exclusive_area_m2 = substring(u.house_type from '^0*([0-9]+\.[0-9]+)')::numeric,
    exclusive_area_evidence = '청약홈 공고 상세(2026-11-23 확인): "주택형=주거전용면적" 명시, 주택형·공급면적·세대수·분양가 API 값과 일치'
FROM announcement a
WHERE a.id = u.announcement_id
  AND a.supply_address ~ '(관악구|동작구|금천구)'
  AND a.house_manage_no <> '2024000586';
