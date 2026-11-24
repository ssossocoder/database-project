// PostgreSQL 통합 테스트: 실제 DB(cheongyak_test)에 DDL을 적용하고 고정 표본(fixture)으로 적재·재적재·실패·제약을 검증한다.
// 외부 API를 호출하지 않으므로 인증키 없이 재현 가능하다.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { migrate } from '../scripts/db-migrate.ts';
import { connect, type Db } from '../database-project/database/ingest/db.ts';
import { loadAnnouncements, loadRegions, loadUnitTypes, runIngestion, tradeLoader } from '../database-project/database/ingest/load.ts';
import { matchAnnouncements } from '../database-project/database/ingest/address.ts';
import type { CollectedPages, PublicRow } from '../database-project/app/src/lib/server/public-data/types.ts';

const url = process.env.TEST_DATABASE_URL ?? 'postgres:///cheongyak_test';
let db: Db;

function collected(rows: PublicRow[], endpoint = 'fixture'): CollectedPages {
  const page = { service: 'molit' as const, endpoint, params: {}, fetchedAt: new Date().toISOString(), httpStatus: 200, contentType: 'application/json', raw: '', rows, page: 1, perPage: 1000, totalCount: rows.length };
  return { rows, pages: [page], totalCount: rows.length, complete: true };
}

const region = (code: string, full: string, high: string | null) => ({ region_cd: code, locatadd_nm: full, locallow_nm: full.split(' ').at(-1), locathigh_cd: high, adpt_de: '19880423' });
const regions = [
  region('1100000000', '서울특별시', null),
  region('1162000000', '서울특별시 관악구', '1100000000'),
  region('1162010100', '서울특별시 관악구 봉천동', '1162000000'),
  region('1162010200', '서울특별시 관악구 신림동', '1162000000'),
];

const announcementRow = (no: string, overrides: PublicRow = {}): PublicRow => ({
  HOUSE_MANAGE_NO: no, PBLANC_NO: no, HOUSE_NM: `테스트 단지 ${no}`, HOUSE_SECD: '01', HOUSE_DTL_SECD: '01', HOUSE_DTL_SECD_NM: '민영',
  HSSPLY_ADRES: '서울특별시 관악구 봉천동 100번지 일원', TOT_SUPLY_HSHLDCO: 100, RCRIT_PBLANC_DE: '2026-09-01',
  RCEPT_BGNDE: '2026-09-10', RCEPT_ENDDE: '2026-09-12', PRZWNER_PRESNATN_DE: '2026-09-20', MVN_PREARNGE_YM: '202901', ...overrides,
});

const unitRow = (no: string, model: string, overrides: PublicRow = {}): PublicRow => ({
  HOUSE_MANAGE_NO: no, PBLANC_NO: no, MODEL_NO: model, HOUSE_TY: '084.9800A', SUPLY_AR: '112.5000', LTTOT_TOP_AMOUNT: '95,000',
  SUPLY_HSHLDCO: '40', SPSPLY_HSHLDCO: '30', MNYCH_HSHLDCO: '10', NWWDS_HSHLDCO: '12', LFE_FRST_HSHLDCO: '5', OLD_PARNTS_SUPORT_HSHLDCO: '3',
  INSTT_RECOMEND_HSHLDCO: '0', ...overrides,
});

const tradeRow = (overrides: PublicRow = {}): PublicRow => ({
  sggCd: '11620', umdCd: '10100', aptSeq: '11620-1', aptNm: '봉천래미안', aptDong: '101', jibun: '1', floor: '7', excluUseAr: '84.97',
  dealYear: '2026', dealMonth: '8', dealDay: '15', dealAmount: '120,000', buildYear: '2010', cdealType: '', cdealDay: '', rgstDate: '', dealingGbn: '중개거래', ...overrides,
});

async function count(table: string, where = 'true'): Promise<number> {
  const { rows } = await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${table} WHERE ${where}`);
  return Number(rows[0]!.n);
}

const trades = (rows: PublicRow[], month = '202608') => runIngestion(db, {
  service: 'molit_trade', scopeKey: `molit_trade:11620:${month}`, scope: {}, fetch: async () => collected(rows), load: tradeLoader('11620', month),
});

before(async () => {
  await migrate(url, true);
  db = connect(url);
  const r = await runIngestion(db, { service: 'mois_region', scopeKey: 'mois_region:test', scope: {}, fetch: async () => collected(regions), load: loadRegions });
  assert.equal(r.status, 'succeeded');
});
after(async () => { await db?.end(); });

describe('공고·주택형 적재', () => {
  test('같은 응답을 두 번 적재해도 업무 행은 늘지 않고 원본 관측만 쌓인다', async () => {
    const rows = [announcementRow('2026000001'), announcementRow('2026000002')];
    const first = await runIngestion(db, { service: 'applyhome_announcement', scopeKey: 'a', scope: {}, fetch: async () => collected(rows), load: loadAnnouncements });
    const second = await runIngestion(db, { service: 'applyhome_announcement', scopeKey: 'a', scope: {}, fetch: async () => collected(rows), load: loadAnnouncements });
    assert.deepEqual([first.stats!.inserted, second.stats!.inserted, second.stats!.unchanged], [2, 0, 2]);
    assert.equal(await count('announcement'), 2);
    assert.equal(await count('source_record', `external_key LIKE 'applyhome:%'`), 4);
  });

  test('원천 내용이 바뀌면 같은 행을 갱신하고 변경 시각을 남긴다', async () => {
    const r = await runIngestion(db, { service: 'applyhome_announcement', scopeKey: 'a', scope: {}, fetch: async () => collected([announcementRow('2026000001', { RCEPT_ENDDE: '2026-09-13' })]), load: loadAnnouncements });
    assert.equal(r.stats!.updated, 1);
    const { rows } = await db.query(`SELECT receipt_end, content_changed_at > first_seen_at AS changed FROM announcement WHERE house_manage_no = '2026000001'`);
    assert.deepEqual(rows[0], { receipt_end: '2026-09-13', changed: true });
  });

  test('주택형과 말단 공급유형을 적재하고, 확인된 전용면적은 재수집이 덮어쓰지 않는다', async () => {
    const load = () => runIngestion(db, { service: 'applyhome_unit_type', scopeKey: 'u', scope: {}, fetch: async () => collected([unitRow('2026000001', '01'), unitRow('2026000001', '02', { HOUSE_TY: '059.9900B', SUPLY_AR: '80.1000' })]), load: loadUnitTypes });
    assert.equal((await load()).stats!.inserted, 2);
    assert.equal(await count('allocation'), 12);   // 말단 6개 유형 × 2. 특별공급 합계(SPSPLY)는 행이 아님, 미제공 유형은 행 없음, 0세대는 행 있음
    await db.query(`UPDATE unit_type SET exclusive_area_m2 = 84.9712, exclusive_area_status = 'verified', exclusive_area_evidence = '모집공고문 p.3' WHERE model_no = '01'`);
    await load();
    const { rows } = await db.query(`SELECT exclusive_area_m2, exclusive_area_status FROM unit_type WHERE model_no = '01'`);
    assert.deepEqual(rows[0], { exclusive_area_m2: '84.9712', exclusive_area_status: 'verified' });
  });

  test('부모 공고가 없는 주택형은 거절하고 원본만 남긴다', async () => {
    const r = await runIngestion(db, { service: 'applyhome_unit_type', scopeKey: 'u2', scope: {}, fetch: async () => collected([unitRow('2099999999', '01')]), load: loadUnitTypes });
    assert.equal(r.status, 'succeeded');
    assert.equal(r.stats!.rejected, 1);
    assert.equal(await count('unit_type'), 2);
  });
});

describe('실거래 적재·재수집·정정', () => {
  test('속성이 모두 같은 두 거래를 하나로 합치지 않는다', async () => {
    const r = await trades([tradeRow(), tradeRow(), tradeRow({ floor: '9' })]);
    assert.equal(r.stats!.inserted, 3);
    const { rows } = await db.query(`SELECT occurrence_no FROM apartment_trade WHERE floor = 7 ORDER BY occurrence_no`);
    assert.deepEqual(rows.map(r => r.occurrence_no), [1, 2]);
  });

  test('같은 응답의 재적재는 행을 늘리지 않는다', async () => {
    const r = await trades([tradeRow(), tradeRow(), tradeRow({ floor: '9' })]);
    assert.deepEqual([r.stats!.inserted, r.stats!.unchanged, await count('apartment_trade')], [0, 3, 3]);
  });

  test('해제 표시는 같은 거래 행의 상태만 바꾼다', async () => {
    const r = await trades([tradeRow(), tradeRow(), tradeRow({ floor: '9', cdealType: 'O', cdealDay: '26.08.30' })]);
    assert.deepEqual([r.stats!.updated, await count('apartment_trade')], [1, 3]);
    const { rows } = await db.query(`SELECT cancellation_status, cancellation_date FROM apartment_trade WHERE floor = 9`);
    assert.deepEqual(rows[0], { cancellation_status: 'reported_cancelled', cancellation_date: '2026-08-30' });
  });

  test('금액 정정은 새 거래로 들어오고 이전 값은 삭제하지 않고 최신 수집에 없음으로 표시한다', async () => {
    const r = await trades([tradeRow(), tradeRow({ dealAmount: '118,000' }), tradeRow({ floor: '9', cdealType: 'O', cdealDay: '26.08.30' })]);
    assert.deepEqual([r.stats!.inserted, r.stats!.markedMissing], [1, 1]);
    assert.equal(await count('apartment_trade'), 4);
    assert.equal(await count('apartment_trade', 'is_present_in_latest'), 3);
  });

  test('API 실패는 기존 거래를 지우지 않고 실행만 실패로 남긴다', async () => {
    const before = await count('apartment_trade', 'is_present_in_latest');
    const r = await runIngestion(db, { service: 'molit_trade', scopeKey: 'molit_trade:11620:202608', scope: {}, fetch: async () => { throw Object.assign(new Error('timeout'), { code: 'TIMEOUT' }); }, load: tradeLoader('11620', '202608') });
    assert.deepEqual([r.status, r.errorCode], ['failed', 'TIMEOUT']);
    assert.equal(await count('apartment_trade', 'is_present_in_latest'), before);
  });

  test('적재 도중 오류가 나면 그 실행의 원본·업무 행이 모두 롤백된다', async () => {
    const before = [await count('source_record'), await count('apartment_trade')];
    // 두 번째 행이 DB CHECK(해제일 < 계약일)를 위반하도록 만든다.
    const r = await trades([tradeRow({ floor: '3' }), tradeRow({ floor: '4', cdealType: 'O', cdealDay: '26.08.01' })]);
    assert.equal(r.status, 'failed');
    assert.equal(r.errorCode, '23514');
    assert.deepEqual([await count('source_record'), await count('apartment_trade')], before);
    assert.equal(await count('source_record', `ingestion_run_id = ${r.runId}`), 0);
  });

  test('정상적인 0건 응답은 성공한 수집이며, 그 달의 거래가 없음을 뜻한다', async () => {
    const r = await trades([], '202607');
    assert.deepEqual([r.status, r.expected, r.fetched], ['succeeded', 0, 0]);
  });
});

describe('DB 제약조건이 잘못된 입력을 거절한다', () => {
  const rejects = async (sql: string, code: string) => {
    await assert.rejects(db.query(sql), (e: { code?: string }) => e.code === code);
  };
  test('중복 업무키(UNIQUE)', () => rejects(
    `INSERT INTO announcement (house_manage_no, notice_no, name, house_secd, content_hash, last_source_record_id)
     SELECT '2026000001', '2026000001', 'dup', '01', repeat('0', 64), min(id) FROM source_record`, '23505'));
  test('존재하지 않는 부모(FK)', () => rejects(
    `INSERT INTO unit_type (announcement_id, model_no, house_type, content_hash, last_source_record_id) SELECT 999999, '01', '084', repeat('0', 64), min(id) FROM source_record`, '23503'));
  test('음수 금액(CHECK)', () => rejects(`UPDATE unit_type SET max_price_won = -1 WHERE model_no = '01'`, '23514'));
  test('면적 상태와 값의 불일치(CHECK)', () => rejects(`UPDATE unit_type SET exclusive_area_m2 = NULL WHERE model_no = '01'`, '23514'));
  test('전용면적 > 공급면적(CHECK)', () => rejects(`UPDATE unit_type SET exclusive_area_m2 = 200 WHERE model_no = '01'`, '23514'));
  test('접수 시작 > 종료(CHECK)', () => rejects(`UPDATE announcement SET receipt_begin = '2026-09-30' WHERE house_manage_no = '2026000001'`, '23514'));
  test('공급 세부유형 목록 밖의 값(CHECK)', () => rejects(`INSERT INTO allocation SELECT id, 'special_total', 30, last_source_record_id FROM unit_type LIMIT 1`, '23514'));
  test('부분 성공을 성공으로 기록(CHECK)', () => rejects(`INSERT INTO ingestion_run (service, scope_key, status, finished_at, expected_count, fetched_count) VALUES ('molit_trade', 'x', 'succeeded', now(), 10, 7)`, '23514'));
  test('공고당 현재 주소 매칭 2건(부분 UNIQUE)', async () => {
    const { rows: [a] } = await db.query(`SELECT id FROM announcement WHERE house_manage_no = '2026000002'`);
    await db.query(`INSERT INTO address_match (announcement_id, raw_address, method, status) VALUES ($1, 'x', 'manual', 'unmatched')`, [a.id]);
    await assert.rejects(db.query(`INSERT INTO address_match (announcement_id, raw_address, method, status) VALUES ($1, 'x', 'manual', 'unmatched')`, [a.id]), (e: { code?: string }) => e.code === '23505');
    await db.query(`DELETE FROM address_match WHERE announcement_id = $1`, [a.id]);
  });
  test('시군구 단계 지역으로 주소 매칭(트리거)', () => rejects(
    `INSERT INTO address_match (announcement_id, raw_address, method, status, region_code) SELECT id, 'x', 'manual', 'matched', '1162000000' FROM announcement LIMIT 1`, '23514'));
});

describe('비교 가능 상태 4가지', () => {
  test('주소 매칭 → 미수집 → 0건 → 비교 가능 순으로 상태가 바뀐다', async () => {
    const status = async (asOf: string) => {
      const { rows } = await db.query(
        `SELECT c.comparison_status, c.trade_count, c.median_price_won, cardinality(c.missing_months) AS missing
         FROM unit_comparison($1) c JOIN unit_type u ON u.id = c.unit_type_id WHERE u.model_no = '01'`, [asOf]);
      return rows[0];
    };
    assert.equal((await status('2026-09-01')).comparison_status, 'not_comparable');   // 주소 매칭 전
    assert.deepEqual(await matchAnnouncements(db), { matched: 2, unmatched: 0, ambiguous: 0, skippedNoAddress: 0 });
    assert.deepEqual(await status('2026-09-01'), { comparison_status: 'not_collected', trade_count: null, median_price_won: null, missing: 10 });  // 202508~202606 미수집
    for (const m of ['202509', '202510', '202511', '202512', '202601', '202602', '202603', '202604', '202605', '202606', '202608']) {
      await db.query(`INSERT INTO ingestion_run (service, scope_key, status, finished_at, expected_count, fetched_count) VALUES ('molit_trade', $1, 'succeeded', now(), 0, 0)`, [`molit_trade:11620:${m}`]);
    }
    // 2026-08-01 기준: 202508~202607 필요. 202508 미수집 → not_collected
    assert.equal((await status('2026-08-01')).comparison_status, 'not_collected');
    await db.query(`INSERT INTO ingestion_run (service, scope_key, status, finished_at, expected_count, fetched_count) VALUES ('molit_trade', 'molit_trade:11620:202508', 'succeeded', now(), 0, 0)`);
    // 기준일 2026-08-01: 기간 2025-08-01~2026-07-31, 8월 거래는 기간 밖 → 0건
    assert.deepEqual(await status('2026-08-01'), { comparison_status: 'no_trades', trade_count: '0', median_price_won: null, missing: 0 });
    // 기준일 2026-09-01: 기간 2025-09-01~2026-08-31. 유효 거래 = 7층 2건(120,000 / 118,000 정정). 정정 전 값·해제 거래 제외
    assert.deepEqual(await status('2026-09-01'), { comparison_status: 'comparable', trade_count: '2', median_price_won: '1190000000', missing: 0 });
  });

  test('전용면적이 미확인인 주택형은 비교 불가로 남고 결과에서 사라지지 않는다', async () => {
    await runIngestion(db, { service: 'applyhome_unit_type', scopeKey: 'u3', scope: {}, fetch: async () => collected([unitRow('2026000002', '01', { HOUSE_TY: '타입A' })]), load: loadUnitTypes });
    const { rows } = await db.query(`SELECT comparison_status, status_reason FROM unit_comparison('2026-09-01') c JOIN unit_type u ON u.id = c.unit_type_id WHERE u.house_type = '타입A'`);
    assert.deepEqual(rows[0], { comparison_status: 'not_comparable', status_reason: '전용면적 미확인' });
    assert.equal(await count('unit_type'), await count(`unit_comparison('2026-09-01')`));
  });
});
