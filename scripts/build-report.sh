#!/usr/bin/env bash
# 2차 중간보고서 PDF 생성: 본문(report.html) + 별첨(카탈로그·로그에서 생성한 appendix.html)
#   npm run report:build
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=database-project/02_midterm
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
node scripts/build-appendix.ts
for pair in "report:청약의사결정노트_2차_중간보고서" "appendix:청약의사결정노트_2차_중간보고서_별첨"; do
  src=${pair%%:*}; out=${pair#*:}
  "$CHROME" --headless=new --disable-gpu --no-pdf-header-footer --allow-file-access-from-files \
    --print-to-pdf="$PWD/$DIR/$out.pdf" "file://$PWD/$DIR/report/$src.html" 2>/dev/null
  echo "생성: $DIR/$out.pdf"
done
