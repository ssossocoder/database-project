-- 회원·관심 목록 수작업 시드(2차 경량 범위). 비밀번호 해시는 시연용 더미 값이며 실제 인증에 쓰지 않는다.
INSERT INTO app_user (login_id, password_hash) VALUES
  ('demo_a', 'scrypt$demo$not-a-real-hash-aaaaaaaa'),
  ('demo_b', 'scrypt$demo$not-a-real-hash-bbbbbbbb')
ON CONFLICT (login_id) DO NOTHING;

-- demo_a는 접수 종료일이 가장 늦은 공고 2건을, demo_b는 그중 1건을 관심 목록에 넣는다.
INSERT INTO watchlist (app_user_id, announcement_id, status)
SELECT m.id, a.id, 'interested'
FROM app_user m
CROSS JOIN LATERAL (SELECT id FROM announcement ORDER BY receipt_end DESC NULLS LAST, id LIMIT CASE WHEN m.login_id = 'demo_a' THEN 2 ELSE 1 END) a
WHERE m.login_id IN ('demo_a', 'demo_b')
ON CONFLICT (app_user_id, announcement_id) DO NOTHING;
