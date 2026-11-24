// 별첨 HTML 생성: 데이터 사전·제약조건은 PostgreSQL 카탈로그(주석 포함)에서 직접 만들고,
// DDL·SQL·로그·근거 파일을 그대로 묶는다.   node scripts/build-appendix.ts
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { connect } from '../database-project/database/ingest/db.ts';

const root = new URL('../database-project/', import.meta.url);
const read = (p: string) => readFile(new URL(p, root), 'utf8');
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pre = (s: string) => `<pre class="code">${esc(s.replace(/\u001b\[[0-9;]*m/g, ''))}</pre>`;

const order = ['ingestion_run', 'source_record', 'region', 'announcement', 'unit_type', 'allocation', 'address_match', 'apartment_trade', 'app_user', 'watchlist'];
const db = connect();
const sections: string[] = [];
const add = (id: string, title: string, body: string) => sections.push(`<section id="${id}"><h2><span>${id}</span>${title}</h2>${body}</section>`);

try {
  // A. ERD
  add('A', '전체 ERD', `<p>본문 그림 1과 같은 ERD를 가로로 배치한 것이다(원본은 <code>docs/erd/midterm-erd.dot</code>). 진한 테두리는 구현하고 데이터를 넣은 테이블, 회색은 스키마만 만든 테이블, 점선은 최종 단계에서 추가할 테이블이다. 선 끝의 동그라미는 대응하는 행이 없어도 되는 관계를 뜻한다.</p>
    <img class="wide" src="../../docs/erd/midterm-erd.png" alt="ERD 가로 배치">
    <p class="small">1차 ERD와 비교해 바뀐 점은 다음과 같다. 15개 테이블을 이번에 구현한 8개, 스키마만 만든 2개, 최종 단계의 5개로 나누었다. <code>allocation</code>은 일련번호 대신 주택형과 공급유형의 복합 기본키를 쓰고 합계 행을 저장하지 않게 했다. <code>apartment_trade</code>는 거래 해시와 순번을 중복 방지 키로 정했다. <code>ingestion_run</code>에는 전체 건수, 받은 건수, 제외 건수를 추가했고, <code>address_match</code>에는 매칭 방법과 공고당 현재 결과 1건 제약을 넣었다. 비교 상태는 <code>unit_comparison()</code> 함수로 계산하도록 했다.</p>`);

  // B. 데이터 사전
  const tables = await db.query<{ relname: string; comment: string | null; rows: string }>(`
    SELECT c.relname, obj_description(c.oid) AS comment, c.reltuples::bigint AS rows
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname <> 'schema_migration'`);
  const counts = new Map<string, string>();
  for (const t of order) counts.set(t, (await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${t}`)).rows[0]!.n);
  let dict = '<p>데이터베이스의 카탈로그와 컬럼 주석(마이그레이션 007)을 읽어 자동으로 만든 표다. [API: 필드]는 값을 가져온 원천 응답 필드이고, [NULL]은 값이 비어 있을 때의 의미다. 행 수는 2026년 11월 23일 적재 기준이다.</p>';
  for (const name of order) {
    const t = tables.rows.find(r => r.relname === name)!;
    const cols = await db.query<{ attname: string; type: string; notnull: boolean; def: string | null; comment: string | null; keys: string | null }>(`
      SELECT a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS notnull,
             CASE WHEN a.attidentity <> '' THEN 'identity' WHEN a.attgenerated <> '' THEN 'generated: ' || pg_get_expr(d.adbin, d.adrelid) ELSE pg_get_expr(d.adbin, d.adrelid) END AS def,
             col_description(a.attrelid, a.attnum) AS comment,
             (SELECT string_agg(CASE con.contype WHEN 'p' THEN 'PK' WHEN 'u' THEN 'UK' WHEN 'f' THEN 'FK ' || confrelid::regclass::text END, ' ' ORDER BY con.contype)
                FROM pg_constraint con WHERE con.conrelid = a.attrelid AND a.attnum = ANY (con.conkey) AND con.contype IN ('p','u','f')) AS keys
      FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`, [name]);
    dict += `<h3>${name} <span class="muted">· ${Number(counts.get(name)).toLocaleString('ko-KR')}행</span></h3><p class="tdesc">${esc(t.comment)}</p>
      <table><thead><tr><th style="width:17%">컬럼</th><th style="width:15%">자료형</th><th style="width:6%">NULL</th><th style="width:10%">키</th><th>설명</th></tr></thead><tbody>
      ${cols.rows.map(c => `<tr><td><code>${esc(c.attname)}</code></td><td class="mono">${esc(c.type)}${c.def ? `<div class="muted">${esc(c.def.length > 40 ? c.def.slice(0, 40) + '…' : c.def)}</div>` : ''}</td><td>${c.notnull ? 'NOT' : '허용'}</td><td class="mono">${esc(c.keys)}</td><td>${esc(c.comment)}</td></tr>`).join('')}
      </tbody></table>`;
  }
  add('B', '데이터 사전', dict);

  // C. 제약조건·인덱스
  const cons = await db.query<{ tbl: string; conname: string; type: string; def: string }>(`
    SELECT conrelid::regclass::text AS tbl, conname,
           CASE contype WHEN 'p' THEN 'PRIMARY KEY' WHEN 'u' THEN 'UNIQUE' WHEN 'f' THEN 'FOREIGN KEY' WHEN 'c' THEN 'CHECK' END AS type,
           pg_get_constraintdef(oid) AS def
    FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND conrelid::regclass::text <> 'schema_migration'
    ORDER BY array_position($1::text[], conrelid::regclass::text), contype, conname`, [order]);
  const idx = await db.query<{ tablename: string; indexname: string; indexdef: string }>(`
    SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename <> 'schema_migration'
      AND indexname NOT IN (SELECT conname FROM pg_constraint) ORDER BY array_position($1::text[], tablename::text), indexname`, [order]);
  const trig = await db.query<{ tgname: string; tbl: string; def: string }>(`SELECT tgname, tgrelid::regclass::text AS tbl, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE NOT tgisinternal`);
  add('C', '제약조건, 인덱스, 트리거 목록', `<p>제약조건 ${cons.rowCount}개, 보조 인덱스 ${idx.rowCount}개, 트리거 ${trig.rowCount}개를 카탈로그에서 그대로 옮겼다. 외래키의 삭제 정책은 정의 열에서 확인할 수 있다.</p>
    <table class="small"><thead><tr><th style="width:14%">테이블</th><th style="width:24%">이름</th><th style="width:11%">종류</th><th>정의</th></tr></thead><tbody>
    ${cons.rows.map(c => `<tr><td>${esc(c.tbl)}</td><td class="mono">${esc(c.conname)}</td><td>${c.type}</td><td class="mono">${esc(c.def)}</td></tr>`).join('')}
    ${idx.rows.map(i => `<tr><td>${esc(i.tablename)}</td><td class="mono">${esc(i.indexname)}</td><td>INDEX</td><td class="mono">${esc(i.indexdef.replace(/^CREATE (UNIQUE )?INDEX \S+ ON public\.\S+ USING /, '$1'))}</td></tr>`).join('')}
    ${trig.rows.map(t => `<tr><td>${esc(t.tbl)}</td><td class="mono">${esc(t.tgname)}</td><td>TRIGGER</td><td class="mono">${esc(t.def)}</td></tr>`).join('')}
    </tbody></table>`);

  // D. DDL
  const migDir = new URL('database/migrations/', root);
  const migs = (await readdir(migDir)).filter(f => f.endsWith('.sql')).sort();
  let ddl = '<p>마이그레이션 001부터 007까지의 원문이다. <code>npm run db:migrate</code>로 번호 순서대로 적용하며, 파일 하나를 하나의 트랜잭션으로 실행한다.</p>';
  for (const f of migs) ddl += `<h3>${f}</h3>${pre(await readFile(new URL(f, migDir), 'utf8'))}`;
  add('D', '전체 DDL', ddl);

  // E. 핵심 SQL과 검증 로그
  const logs = (await readdir(new URL('02_midterm/logs/', root))).filter(f => f.startsWith('verify-')).sort();
  add('E', '주요 SQL과 검증 로그', `<p><code>database/queries/core-queries.sql</code>을 psql로 실행한 기록이다. 실행한 SQL과 결과가 함께 남아 있고, 일부 질의는 LIMIT으로 출력 행 수를 줄였다.</p>
    <h3>실행 로그</h3>${pre(await read(`02_midterm/logs/${logs.at(-1)}`))}`);

  // F. 적재·재수집 실행 기록
  const runs = await db.query(`SELECT service, status, count(*) AS runs, sum(expected_count) AS expected, sum(fetched_count) AS fetched, sum(rejected_count) AS rejected, min(started_at)::timestamp(0) AS first, max(finished_at)::timestamp(0) AS last FROM ingestion_run GROUP BY 1, 2 ORDER BY 1, 2`);
  const re = await db.query(`SELECT r.id, r.scope_key, r.status, r.expected_count, r.fetched_count, r.rejected_count,
      (SELECT count(*) FROM source_record s WHERE s.ingestion_run_id = r.id) AS observations
    FROM ingestion_run r WHERE r.scope_key IN (SELECT scope_key FROM ingestion_run GROUP BY scope_key HAVING count(*) > 1) ORDER BY r.scope_key, r.id`);
  add('F', '적재와 재수집 기록', `<p>수집 대상별 실행 횟수와, 같은 범위를 두 번 이상 수집한 실행의 목록이다. 다시 수집한 실행에서는 새로 추가되거나 바뀐 행이 없었다.</p>
    <table class="small"><thead><tr>${Object.keys(runs.rows[0]).map(k => `<th>${k}</th>`).join('')}</tr></thead><tbody>${runs.rows.map(r => `<tr>${Object.values(r).map(v => `<td>${esc(v instanceof Date ? v.toISOString() : v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <h3>같은 범위의 반복 수집</h3>
    <table class="small"><thead><tr>${Object.keys(re.rows[0]).map(k => `<th>${k}</th>`).join('')}</tr></thead><tbody>${re.rows.map(r => `<tr>${Object.values(r).map(v => `<td class="mono">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);

  // G. 무결성 실패
  add('G', '잘못된 입력 실험 로그', `<p>모든 문장을 하나의 트랜잭션 안에서 실행하고 마지막에 되돌렸기 때문에 실제 데이터는 바뀌지 않았다. 12개 입력 모두 의도한 제약조건에서 오류가 났다.</p>
    <h3>입력 SQL</h3>${pre(await read('database/queries/integrity-failures.sql'))}<h3>출력</h3>${pre(await read('02_midterm/evidence/integrity-failures.txt'))}`);

  // H. 전용면적 대조표
  const csv = (await read('02_midterm/evidence/area-verification-3districts.csv')).trim().split('\n').map(l => l.split(','));
  add('H', '전용면적 대조표', `<p>관악구, 동작구, 금천구 공고의 주택형 132개를 청약홈 공고 상세 페이지와 비교한 결과다. 페이지에는 주택형이 주거전용면적이라는 설명이 있고, 주택형, 공급면적, 일반 및 특별공급 세대수, 분양가가 131개 모두 적재한 값과 같았다. 2024000586 공고는 상세 페이지가 없어 추정값으로 두었다. supply_ratio는 공급면적을 전용면적으로 나눈 값이다.</p>
    <table class="small"><thead><tr>${csv[0]!.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${csv.slice(1).map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);

  // I. 실행계획
  add('I', '실행계획 사전 측정', `<p>같은 데이터와 같은 질의에서 <code>apartment_trade_compare</code> 인덱스가 있을 때와 없을 때를 비교했다. 인덱스는 트랜잭션 안에서 지웠다가 되돌렸다. 한 번만 측정한 값이라 최종 단계에서 반복해서 다시 측정할 예정이다.</p>
    <h3>입력</h3>${pre(await read('database/queries/explain-compare.sql'))}<h3>출력</h3>${pre(await read('02_midterm/evidence/explain-compare.txt'))}`);

  // J. 테스트
  add('J', '자동 테스트 결과', `<p><code>npm test</code>로 실행한 결과다. API 모듈 테스트 14개와 데이터베이스 테스트 23개로 이루어져 있고, 데이터베이스 테스트는 실행할 때마다 테스트용 데이터베이스를 새로 만들어 고정된 표본을 넣는다.</p>${pre(await read('02_midterm/evidence/test-results.txt'))}`);

  // K. 문제 기록
  const md = (await read('02_midterm/issues-log.md')).split('\n').filter(l => l.startsWith('|') && !/^\|\s*-/.test(l));
  const cells = (l: string) => l.split('|').slice(1, -1).map(c => c.trim().replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>'));
  add('K', '구현 중 발견한 문제와 해결', `<table class="small"><thead><tr>${cells(md[0]!).map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${md.slice(1).map(l => `<tr>${cells(l).map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`);

  // L. 재현 방법
  const ver = (await db.query<{ version: string }>('SELECT version()')).rows[0]!.version;
  add('L', '재현 방법', `<table class="small"><tbody>
    <tr><th style="width:22%">환경</th><td>${esc(ver)}, Node.js 24, Next.js 16.4, pg 8</td></tr>
    <tr><th>인증키</th><td>저장소 루트의 <code>.env</code> 파일에 공공데이터포털 인증키(<code>DATA_GO_KR_SERVICE_KEY</code>)와 도로명주소 API 승인키(<code>JUSO_CONFIRM_KEY</code>, 선택)를 넣는다. 이 파일은 Git과 제출물에서 제외했다.</td></tr>
    </tbody></table>
    ${pre(`# 0) 설치
brew install postgresql@17 && brew services start postgresql@17
createdb cheongyak && createdb cheongyak_test
npm ci

# 1) 스키마
npm run db:migrate                       # 001~007 순서대로, 파일마다 트랜잭션

# 2) 적재 (외부 API 호출, 실행마다 ingestion_run 기록)
npm run ingest -- regions --sido=서울특별시
npm run ingest -- announcements
npm run ingest -- units --from=2025-01-01 --address=서울
npm run ingest -- trades --sgg=11620,11590,11545 --from=201905 --to=202611
npm run ingest -- address                # 법정동 명칭으로 매칭, 실패하면 도로명주소 API
psql cheongyak -f database-project/database/seed/area-verification-20261123.sql   # 공고 대조 결과 반영
npm run db:seed                          # 경량 범위 회원·관심 목록 시드

# 3) 재수집 검증: 같은 명령을 다시 실행하면 새 행이 생기지 않는다
npm run ingest -- announcements
npm run ingest -- trades --sgg=11620,11590,11545 --from=202608 --to=202611

# 4) 검증
npm test                                 # 37개 (테스트 DB를 매번 새로 생성)
npm run db:verify -- 2026-11-23          # 검증 질의 실행, 결과는 02_midterm/logs/
psql cheongyak -f database-project/database/queries/integrity-failures.sql
psql cheongyak -f database-project/database/queries/explain-compare.sql

# 5) 화면
npm run web                              # http://localhost:3100`)}
    <p class="small">공고와 실거래 자료는 원천에서 나중에 정정되거나 추가될 수 있어 수집 시점에 따라 건수가 달라질 수 있다. 보고서의 수치는 2026년 11월 23일 적재 기준이다.</p>`);

  // M. 화면
  const shots = ['01-home.png', '02-detail-dongjak.png', '03-detail-sinlim-juso.png', '04-detail-no-trades.png', '05-data-basis.png', '06-share-card.png'];
  const caps = ['공고 목록 화면', '공고 상세 화면 (비교 가능한 주택형)', '공고 상세 화면 (도로명주소 API로 법정동을 확인한 신림스카이아파트)', '공고 상세 화면 (조건에 맞는 거래가 없는 주택형)', '데이터 근거 화면', '링크 공유용 이미지'];
  add('M', '화면 캡처', shots.map((f, i) => `<figure class="shot"><img src="../screenshots/${f}" alt=""><figcaption>M-${i + 1}. ${caps[i]}</figcaption></figure>`).join(''));
} finally {
  await db.end();
}

const toc = sections.map(s => { const m = /<section id="(\w)"><h2><span>\w<\/span>([^<]+)/.exec(s)!; return `<li><b>${m[1]}</b> ${m[2]}</li>`; }).join('');
await writeFile(new URL('02_midterm/report/appendix.html', root), `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>청약 의사결정 노트 — 2차 중간 보고서 별첨</title><link rel="stylesheet" href="report.css"><link rel="stylesheet" href="appendix.css"></head><body>
<header class="cover"><div class="kicker">2026-2학기 데이터베이스 프로젝트 2차 중간 보고서</div><h1>별첨 자료</h1><p class="lead">청약 의사결정 노트</p></header>
<ol class="toc">${toc}</ol>${sections.join('\n')}</body></html>`);
console.log('appendix.html 생성');
