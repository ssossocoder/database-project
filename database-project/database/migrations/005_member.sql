-- 005 · 회원과 관심 공고 (2차: 경량 범위 — 스키마와 수작업 시드만, 화면·인증은 최종 단계)

CREATE TABLE app_user (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  login_id       text        NOT NULL CHECK (login_id ~ '^[a-z0-9_.-]{3,40}$'),  -- 소문자로 정규화하여 저장
  password_hash  text        NOT NULL CHECK (length(password_hash) >= 20),
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT app_user_login_key UNIQUE (login_id)
);

-- 회원–공고 N:M 해소. 회원이 탈퇴하면 그 회원의 관심 목록만 함께 삭제되고 공고는 남는다.
CREATE TABLE watchlist (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  app_user_id      bigint      NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  announcement_id  bigint      NOT NULL REFERENCES announcement (id) ON DELETE RESTRICT,
  status           text        NOT NULL DEFAULT 'interested'
                   CHECK (status IN ('interested', 'reviewing', 'applied', 'dropped')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT watchlist_user_announcement UNIQUE (app_user_id, announcement_id),
  CONSTRAINT watchlist_time_order CHECK (created_at <= updated_at)
);
