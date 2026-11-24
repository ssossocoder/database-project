// 수집 실행 → 원본 보존 → 업무 테이블 upsert.
// 원칙
//  1) ingestion_run은 먼저 'running'으로 커밋한다. 이후 무엇이 실패해도 실행 기록은 남는다.
//  2) API 수집이 끝까지 성공한 뒤에만 DB를 변경한다. 실패·부분 응답은 기존 업무 데이터를 건드리지 않는다.
//  3) 원본 저장 + 업무 반영 + 실행 성공 표시는 하나의 트랜잭션이다(전부 반영되거나 전부 취소).
import type { CollectedPages, PublicRow } from '../../app/src/lib/server/public-data/types.ts';
import { withTransaction, type Db, type Tx } from './db.ts';
import {
  announcementKey, assignOccurrences, normalizeAnnouncement, normalizeRegion, normalizeTradeRow, normalizeUnitType,
  NormalizeError, sha256, tradeFingerprint, unitKey,
} from './normalize.ts';

export type Service = 'applyhome_announcement' | 'applyhome_unit_type' | 'molit_trade' | 'mois_region';

export interface Item { row: PublicRow; sourceRecordId: number }
export interface LoadStats { inserted: number; updated: number; unchanged: number; rejected: number; markedMissing?: number; rejections: string[] }
export interface RunResult { runId: number; status: 'succeeded' | 'failed'; expected?: number; fetched?: number; stats?: LoadStats; errorCode?: string; errorMessage?: string }

type Loader = (tx: Tx, runId: number, items: Item[]) => Promise<LoadStats>;

const externalKey: Record<Service, (row: PublicRow) => string> = {
  applyhome_announcement: announcementKey,
  applyhome_unit_type: unitKey,
  molit_trade: row => `molit:${tradeFingerprint(row)}`,
  mois_region: row => `mois:${String(row.region_cd ?? '')}`,
};

function emptyStats(): LoadStats { return { inserted: 0, updated: 0, unchanged: 0, rejected: 0, rejections: [] }; }

function reject(stats: LoadStats, item: Item, error: unknown) {
  if (!(error instanceof NormalizeError)) throw error;
  stats.rejected++;
  if (stats.rejections.length < 20) stats.rejections.push(`source_record ${item.sourceRecordId}: ${error.message}`);
}

function errorInfo(error: unknown) {
  const code = (error as { code?: unknown })?.code;
  return {
    code: typeof code === 'string' && code ? code : (error as Error)?.name ?? 'ERROR',
    message: String((error as Error)?.message ?? error).slice(0, 500),
  };
}

export async function runIngestion(db: Db, options: {
  service: Service; scopeKey: string; scope: Record<string, unknown>;
  fetch: () => Promise<CollectedPages>; load: Loader;
}): Promise<RunResult> {
  const { rows: [run] } = await db.query<{ id: string }>(
    'INSERT INTO ingestion_run (service, scope_key, scope) VALUES ($1, $2, $3) RETURNING id',
    [options.service, options.scopeKey, options.scope]);
  const runId = Number(run!.id);

  let collected: CollectedPages;
  try {
    collected = await options.fetch();
  } catch (error) {
    // 수집 실패: 업무 데이터는 그대로 두고 실행만 실패로 기록한다(빈 응답 = 0건으로 해석하지 않음).
    const info = errorInfo(error);
    await db.query(`UPDATE ingestion_run SET status = 'failed', finished_at = now(), error_code = $2, error_message = $3 WHERE id = $1`, [runId, info.code, info.message]);
    return { runId, status: 'failed', errorCode: info.code, errorMessage: info.message };
  }

  try {
    const stats = await withTransaction(db, async tx => {
      const items = await saveSourceRecords(tx, runId, options.service, collected);
      const result = await options.load(tx, runId, items);
      await tx.query(
        `UPDATE ingestion_run SET status = 'succeeded', finished_at = clock_timestamp(), expected_count = $2, fetched_count = $3, rejected_count = $4 WHERE id = $1`,
        [runId, collected.totalCount, collected.rows.length, result.rejected]);
      return result;
    });
    return { runId, status: 'succeeded', expected: collected.totalCount, fetched: collected.rows.length, stats };
  } catch (error) {
    // 적재 중 오류: 트랜잭션 전체가 롤백됐다. 원본·업무 행 모두 이전 상태.
    const info = errorInfo(error);
    await db.query(`UPDATE ingestion_run SET status = 'failed', finished_at = now(), error_code = $2, error_message = $3, expected_count = $4, fetched_count = $5 WHERE id = $1`,
      [runId, info.code, info.message, collected.totalCount, collected.rows.length]);
    return { runId, status: 'failed', expected: collected.totalCount, fetched: collected.rows.length, errorCode: info.code, errorMessage: info.message };
  }
}

async function saveSourceRecords(tx: Tx, runId: number, service: Service, collected: CollectedPages): Promise<Item[]> {
  const columns = { endpoint: [] as string[], key: [] as string[], page: [] as number[], row: [] as number[], payload: [] as string[], hash: [] as string[], observed: [] as string[] };
  const rows: PublicRow[] = [];
  for (const page of collected.pages) {
    page.rows.forEach((row, index) => {
      columns.endpoint.push(page.endpoint);
      columns.key.push(externalKey[service](row));
      columns.page.push(page.page);
      columns.row.push(index + 1);
      columns.payload.push(JSON.stringify(row));
      columns.hash.push(sha256(row));
      columns.observed.push(page.fetchedAt);
      rows.push(row);
    });
  }
  if (!rows.length) return [];
  const { rows: inserted } = await tx.query<{ id: string; page_no: number; row_no: number }>(
    `INSERT INTO source_record (ingestion_run_id, endpoint, external_key, page_no, row_no, payload, content_hash, observed_at)
     SELECT $1, * FROM unnest($2::text[], $3::text[], $4::int[], $5::int[], $6::jsonb[], $7::text[], $8::timestamptz[])
     RETURNING id, page_no, row_no`,
    [runId, columns.endpoint, columns.key, columns.page, columns.row, columns.payload, columns.hash, columns.observed]);
  const idByPosition = new Map(inserted.map(r => [`${r.page_no}:${r.row_no}`, Number(r.id)]));
  return rows.map((row, i) => ({ row, sourceRecordId: idByPosition.get(`${columns.page[i]}:${columns.row[i]}`)! }));
}

// ── 공고 ──────────────────────────────────────────────
const announcementColumns = ['house_manage_no', 'notice_no', 'name', 'house_secd', 'house_dtl_secd', 'house_dtl_secd_name', 'supply_address', 'supply_zip',
  'subscription_area_code', 'subscription_area_name', 'total_households', 'notice_date', 'special_receipt_begin', 'special_receipt_end', 'receipt_begin',
  'receipt_end', 'winner_date', 'contract_begin', 'contract_end', 'move_in_ym', 'notice_url', 'homepage_url', 'content_hash'] as const;

export const loadAnnouncements: Loader = async (tx, _runId, items) => {
  const stats = emptyStats();
  for (const item of items) {
    let record;
    try { record = normalizeAnnouncement(item.row); } catch (error) { reject(stats, item, error); continue; }
    const values = announcementColumns.map(column => record[column]);
    const { rows: [result] } = await tx.query<{ outcome: string }>(
      `WITH old AS (SELECT content_hash FROM announcement WHERE source = 'applyhome' AND house_manage_no = $1 AND notice_no = $2)
       INSERT INTO announcement (${announcementColumns.join(', ')}, last_source_record_id)
       VALUES (${announcementColumns.map((_, i) => `$${i + 1}`).join(', ')}, $${announcementColumns.length + 1})
       ON CONFLICT (source, house_manage_no, notice_no) DO UPDATE SET
         ${announcementColumns.filter(c => c !== 'house_manage_no' && c !== 'notice_no').map(c => `${c} = EXCLUDED.${c}`).join(', ')},
         last_seen_at = now(),
         content_changed_at = CASE WHEN announcement.content_hash <> EXCLUDED.content_hash THEN now() ELSE announcement.content_changed_at END,
         last_source_record_id = EXCLUDED.last_source_record_id
       RETURNING CASE WHEN NOT EXISTS (SELECT 1 FROM old) THEN 'inserted'
                      WHEN (SELECT content_hash FROM old) <> $${announcementColumns.indexOf('content_hash') + 1} THEN 'updated'
                      ELSE 'unchanged' END AS outcome`,
      [...values, item.sourceRecordId]);
    stats[result!.outcome as 'inserted' | 'updated' | 'unchanged']++;
  }
  return stats;
};

// ── 주택형 + 공급 세부유형 ─────────────────────────────
export const loadUnitTypes: Loader = async (tx, _runId, items) => {
  const stats = emptyStats();
  for (const item of items) {
    let unit;
    try { unit = normalizeUnitType(item.row); } catch (error) { reject(stats, item, error); continue; }
    const { rows: [parent] } = await tx.query<{ id: string }>(
      `SELECT id FROM announcement WHERE source = 'applyhome' AND house_manage_no = $1 AND notice_no = $2`, [unit.house_manage_no, unit.notice_no]);
    if (!parent) { reject(stats, item, new NormalizeError(`부모 공고 미적재: ${unit.house_manage_no}/${unit.notice_no}`)); continue; }
    const { rows: [result] } = await tx.query<{ id: string; outcome: string }>(
      `WITH old AS (SELECT content_hash FROM unit_type WHERE announcement_id = $1 AND model_no = $2)
       INSERT INTO unit_type (announcement_id, model_no, house_type, supply_area_m2, exclusive_area_m2, exclusive_area_status, exclusive_area_evidence,
                              max_price_won, max_price_raw, reported_general_households, reported_special_households, content_hash, last_source_record_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (announcement_id, model_no) DO UPDATE SET
         house_type = EXCLUDED.house_type, supply_area_m2 = EXCLUDED.supply_area_m2,
         -- 원 공고문으로 확인한 전용면적(verified)은 재수집의 추정값이 덮어쓰지 않는다.
         exclusive_area_m2       = CASE WHEN unit_type.exclusive_area_status = 'verified' THEN unit_type.exclusive_area_m2 ELSE EXCLUDED.exclusive_area_m2 END,
         exclusive_area_evidence = CASE WHEN unit_type.exclusive_area_status = 'verified' THEN unit_type.exclusive_area_evidence ELSE EXCLUDED.exclusive_area_evidence END,
         exclusive_area_status   = CASE WHEN unit_type.exclusive_area_status = 'verified' THEN 'verified' ELSE EXCLUDED.exclusive_area_status END,
         max_price_won = EXCLUDED.max_price_won, max_price_raw = EXCLUDED.max_price_raw,
         reported_general_households = EXCLUDED.reported_general_households, reported_special_households = EXCLUDED.reported_special_households,
         content_hash = EXCLUDED.content_hash, last_seen_at = now(), last_source_record_id = EXCLUDED.last_source_record_id
       RETURNING id, CASE WHEN NOT EXISTS (SELECT 1 FROM old) THEN 'inserted'
                          WHEN (SELECT content_hash FROM old) <> $12 THEN 'updated' ELSE 'unchanged' END AS outcome`,
      [parent.id, unit.model_no, unit.house_type, unit.supply_area_m2, unit.exclusive_area_m2, unit.exclusive_area_status, unit.exclusive_area_evidence,
        unit.max_price_won, unit.max_price_raw, unit.reported_general_households, unit.reported_special_households, unit.content_hash, item.sourceRecordId]);
    stats[result!.outcome as 'inserted' | 'updated' | 'unchanged']++;
    // 공급 세부유형은 최신 관측으로 맞춘다: 제공된 유형은 upsert, 더 이상 제공되지 않는 유형은 삭제.
    const categories = unit.allocations.map(a => a.supply_category);
    await tx.query(`DELETE FROM allocation WHERE unit_type_id = $1 AND NOT (supply_category = ANY ($2::text[]))`, [result!.id, categories]);
    for (const allocation of unit.allocations) {
      await tx.query(
        `INSERT INTO allocation (unit_type_id, supply_category, household_count, last_source_record_id) VALUES ($1, $2, $3, $4)
         ON CONFLICT (unit_type_id, supply_category) DO UPDATE SET household_count = EXCLUDED.household_count, last_source_record_id = EXCLUDED.last_source_record_id`,
        [result!.id, allocation.supply_category, allocation.household_count, item.sourceRecordId]);
    }
  }
  return stats;
};

// ── 법정동 ────────────────────────────────────────────
export const loadRegions: Loader = async (tx, _runId, items) => {
  const stats = emptyStats();
  const normalized: { item: Item; region: ReturnType<typeof normalizeRegion> }[] = [];
  for (const item of items) {
    try { normalized.push({ item, region: normalizeRegion(item.row) }); } catch (error) { reject(stats, item, error); }
  }
  normalized.sort((a, b) => a.region.level - b.region.level || a.region.region_code.localeCompare(b.region.region_code));  // 부모 먼저
  for (const { item, region: r } of normalized) {
    const { rows: [result] } = await tx.query<{ inserted: boolean }>(
      `INSERT INTO region (region_code, parent_code, name, full_name, level, adopted_on, last_source_record_id) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (region_code) DO UPDATE SET parent_code = EXCLUDED.parent_code, name = EXCLUDED.name, full_name = EXCLUDED.full_name,
         level = EXCLUDED.level, adopted_on = EXCLUDED.adopted_on, last_source_record_id = EXCLUDED.last_source_record_id
       RETURNING (xmax = 0) AS inserted`,
      [r.region_code, r.parent_code, r.name, r.full_name, r.level, r.adopted_on, item.sourceRecordId]);
    if (result!.inserted) stats.inserted++; else stats.updated++;
  }
  return stats;
};

// ── 실거래 ────────────────────────────────────────────
export function tradeLoader(sggCode: string, dealYm: string): Loader {
  return async (tx, runId, items) => {
    const stats = emptyStats();
    const accepted: (ReturnType<typeof normalizeTradeRow> & { item: Item })[] = [];
    for (const item of items) {
      try {
        const trade = normalizeTradeRow(item.row);
        if (!trade.region_code.startsWith(sggCode) || trade.deal_date.slice(0, 7).replace('-', '') !== dealYm) throw new NormalizeError(`수집 범위(${sggCode}/${dealYm}) 밖의 거래`);
        accepted.push({ ...trade, item });
      } catch (error) { reject(stats, item, error); }
    }
    const { rows: known } = await tx.query<{ region_code: string }>(`SELECT region_code FROM region WHERE region_code = ANY ($1::text[])`, [[...new Set(accepted.map(t => t.region_code))]]);
    const knownCodes = new Set(known.map(r => r.region_code));
    for (const trade of assignOccurrences(accepted)) {
      if (!knownCodes.has(trade.region_code)) { reject(stats, trade.item, new NormalizeError(`법정동 미적재: ${trade.region_code}`)); continue; }
      const { rows: [result] } = await tx.query<{ outcome: string }>(
        `WITH old AS (SELECT cancellation_status, cancellation_date, registration_date, is_present_in_latest FROM apartment_trade WHERE trade_fingerprint = $13 AND occurrence_no = $14)
         INSERT INTO apartment_trade (region_code, sgg_code, deal_ym, apt_seq, apartment_name, apt_dong, jibun, floor, build_year, deal_date, price_won, exclusive_area_m2,
                                      trade_fingerprint, occurrence_no, cancellation_status, cancellation_date, registration_date, dealing_type,
                                      first_seen_run_id, last_seen_run_id, last_source_record_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $19, $20)
         ON CONFLICT (trade_fingerprint, occurrence_no) DO UPDATE SET
           cancellation_status = EXCLUDED.cancellation_status, cancellation_date = EXCLUDED.cancellation_date,
           registration_date = EXCLUDED.registration_date, dealing_type = EXCLUDED.dealing_type,
           last_seen_run_id = EXCLUDED.last_seen_run_id, is_present_in_latest = true, last_source_record_id = EXCLUDED.last_source_record_id
         RETURNING CASE WHEN NOT EXISTS (SELECT 1 FROM old) THEN 'inserted'
                        WHEN EXISTS (SELECT 1 FROM old WHERE cancellation_status = $15 AND cancellation_date IS NOT DISTINCT FROM $16::date
                                     AND registration_date IS NOT DISTINCT FROM $17::date AND is_present_in_latest) THEN 'unchanged'
                        ELSE 'updated' END AS outcome`,
        [trade.region_code, sggCode, dealYm, trade.apt_seq, trade.apartment_name, trade.apt_dong, trade.jibun, trade.floor, trade.build_year, trade.deal_date,
          trade.price_won, trade.exclusive_area_m2, trade.trade_fingerprint, trade.occurrence_no, trade.cancellation_status, trade.cancellation_date,
          trade.registration_date, trade.dealing_type, runId, trade.item.sourceRecordId]);
      stats[result!.outcome as 'inserted' | 'updated' | 'unchanged']++;
    }
    // 이번 완전한 수집에 나타나지 않은 기존 거래: 삭제하지 않고 "최신 수집에 없음"으로 표시(정정 전 값·원천 삭제 가능성).
    const { rowCount } = await tx.query(
      `UPDATE apartment_trade SET is_present_in_latest = false
       WHERE sgg_code = $1 AND deal_ym = $2 AND last_seen_run_id <> $3 AND is_present_in_latest`, [sggCode, dealYm, runId]);
    stats.markedMissing = rowCount ?? 0;
    return stats;
  };
}
