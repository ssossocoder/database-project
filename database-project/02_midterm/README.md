# 2차 중간 보고서 (마감 2026-11-29)

| 제출물 | 파일 | 분량 |
|---|---|---|
| 메인 보고서 | [청약의사결정노트_2차_중간보고서.pdf](청약의사결정노트_2차_중간보고서.pdf) | 6쪽 (기준 8쪽 이내) · Noto Sans KR 11pt, 여백 2.54cm |
| 별첨 | [청약의사결정노트_2차_중간보고서_별첨.pdf](청약의사결정노트_2차_중간보고서_별첨.pdf) | 32쪽 (A 전체 ERD ~ M 화면 캡처) |
| Word 판 | `청약의사결정노트_2차_중간보고서.docx`, `…_별첨.docx` | 본문 8쪽(Google 문서 기준). PDF와 같은 원고에서 생성 |

## 폴더 구성

| 경로 | 내용 |
|---|---|
| `report/report.html`, `report.css` | 메인 보고서 원본(HTML → Chrome PDF) |
| `report/appendix.html` | 별첨. `scripts/build-appendix.ts`가 DB 카탈로그(주석)·DDL·로그에서 생성 — 직접 수정하지 않음 |
| `logs/verify-*.txt` | 핵심 SQL·검증 질의 실행 로그(`npm run db:verify`) |
| `evidence/` | 무결성 실패 로그, 실행계획, 테스트 결과, 전용면적 대조표(CSV) |
| `screenshots/` | 화면 캡처 |
| `issues-log.md` | 구현 중 발견한 문제와 해결 기록 |

## 다시 만들기

```sh
npm run db:verify -- 2026-11-23   # 검증 로그 갱신(선택)
npm run report:build              # 별첨 HTML 생성 + 두 PDF 출력
npm run report:docx               # 같은 HTML에서 Word(.docx) 2개 생성 (pandoc 필요: brew install pandoc)
```

Google Drive 폴더 「청약 의사결정 노트 · 2차 중간보고서」에 Word 판을 Google 문서로 변환해 올려 두었다.

관련 코드: DDL `database/migrations/001~007`, 적재 `database/ingest/`, 질의 `database/queries/`, 화면 `app/src/app/`, 테스트 `tests/`.

## 제출 전 확인

- 표지의 **작성자(이름·학번)** 자리 `○○○`를 채운다(`report/report.html` 15행).
- `.env`(인증키)는 제출·업로드 대상이 아니다.
