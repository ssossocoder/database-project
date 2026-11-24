#!/usr/bin/env bash
# 핵심 SQL·검증 질의를 실행하고 입력(SQL)과 출력을 함께 로그로 남긴다.
#   npm run db:verify [-- 2026-11-23]
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/opt/postgresql@17/bin:$PATH"
AS_OF="${1:-$(TZ=Asia/Seoul date +%F)}"
DB="${DATABASE_URL:-postgres:///cheongyak}"
OUT_DIR=database-project/02_midterm/logs
mkdir -p "$OUT_DIR"
OUT="$OUT_DIR/verify-$(date +%Y%m%d-%H%M%S).txt"
{
  echo "# 실행 시각: $(date '+%F %T %Z') / 기준일: $AS_OF"
  psql -X -At "$DB" -c 'SELECT version()'
  psql -X -e -v ON_ERROR_STOP=1 -v as_of="$AS_OF" "$DB" -f database-project/database/queries/core-queries.sql
} > "$OUT" 2>&1
echo "로그: $OUT"
