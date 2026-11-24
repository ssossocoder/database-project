// 원천 행(API 응답 항목) → DB 행. DB와 무관한 순수 함수만 둔다.
import { createHash } from 'node:crypto';
import { normalizeTrade, tenThousandWon, text } from '../../app/src/lib/server/public-data/parsers.ts';
import type { PublicRow } from '../../app/src/lib/server/public-data/types.ts';

export class NormalizeError extends Error {
  constructor(message: string) { super(message); this.name = 'NormalizeError'; }
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical((value as Record<string, unknown>)[key])]));
  return value;
}

export function sha256(value: unknown): string {
  return createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(canonical(value))).digest('hex');
}

function isoDate(value: unknown): string | null {
  const s = text(value);
  if (!s) return null;
  const compact = s.replaceAll('-', '');
  if (!/^\d{8}$/.test(compact)) throw new NormalizeError(`날짜 형식 오류: ${s}`);
  const iso = `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
  if (new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) !== iso) throw new NormalizeError(`존재하지 않는 날짜: ${s}`);
  return iso;
}

/** 실거래의 해제일·등기일: 'YY.MM.DD' 또는 'YYYYMMDD'/'YYYY-MM-DD' */
function tradeDate(value: unknown): string | null {
  const s = text(value);
  if (!s) return null;
  const short = /^(\d{2})\.(\d{2})\.(\d{2})$/.exec(s);
  return isoDate(short ? `20${short[1]}${short[2]}${short[3]}` : s.replaceAll('.', ''));
}

function count(value: unknown): number | null {
  const s = text(value);
  if (s === null) return null;
  if (!/^\d+$/.test(s)) throw new NormalizeError(`세대수 형식 오류: ${s}`);
  return Number(s);
}

function decimal(value: unknown): string | null {
  const s = text(value);
  if (s === null) return null;
  if (!/^\d+(\.\d+)?$/.test(s)) throw new NormalizeError(`면적 형식 오류: ${s}`);
  return s;
}

// ── 공고 ──────────────────────────────────────────────
export function announcementKey(row: PublicRow): string {
  return `applyhome:${text(row.HOUSE_MANAGE_NO)}:${text(row.PBLANC_NO)}`;
}

export function normalizeAnnouncement(row: PublicRow) {
  const record = {
    house_manage_no: text(row.HOUSE_MANAGE_NO),
    notice_no: text(row.PBLANC_NO),
    name: text(row.HOUSE_NM),
    house_secd: text(row.HOUSE_SECD),
    house_dtl_secd: text(row.HOUSE_DTL_SECD),
    house_dtl_secd_name: text(row.HOUSE_DTL_SECD_NM),
    supply_address: text(row.HSSPLY_ADRES),
    supply_zip: text(row.HSSPLY_ZIP),
    subscription_area_code: text(row.SUBSCRPT_AREA_CODE),
    subscription_area_name: text(row.SUBSCRPT_AREA_CODE_NM),
    total_households: count(row.TOT_SUPLY_HSHLDCO),
    notice_date: isoDate(row.RCRIT_PBLANC_DE),
    special_receipt_begin: isoDate(row.SPSPLY_RCEPT_BGNDE),
    special_receipt_end: isoDate(row.SPSPLY_RCEPT_ENDDE),
    receipt_begin: isoDate(row.RCEPT_BGNDE),
    receipt_end: isoDate(row.RCEPT_ENDDE),
    winner_date: isoDate(row.PRZWNER_PRESNATN_DE),
    contract_begin: isoDate(row.CNTRCT_CNCLS_BGNDE),
    contract_end: isoDate(row.CNTRCT_CNCLS_ENDDE),
    move_in_ym: text(row.MVN_PREARNGE_YM),
    notice_url: text(row.PBLANC_URL),
    homepage_url: text(row.HMPG_ADRES),
  };
  if (!record.house_manage_no || !record.notice_no || !record.name || !record.house_secd) throw new NormalizeError('공고 필수 필드(주택관리번호·공고번호·주택명·주택구분) 누락');
  if (record.house_secd !== '01') throw new NormalizeError(`현재 범위(APT 일반 공고 01) 밖의 주택구분: ${record.house_secd}`);
  return { ...record, content_hash: sha256(record) };
}

// ── 주택형·공급 세부유형 ───────────────────────────────
// 일반공급 + 특별공급 "말단" 유형만. SPSPLY_HSHLDCO(특별공급 합계)는 검증용 원문으로만 보관한다.
export const allocationFields = {
  general: 'SUPLY_HSHLDCO',
  special_multichild: 'MNYCH_HSHLDCO',
  special_newlywed: 'NWWDS_HSHLDCO',
  special_first_life: 'LFE_FRST_HSHLDCO',
  special_old_parent: 'OLD_PARNTS_SUPORT_HSHLDCO',
  special_institution: 'INSTT_RECOMEND_HSHLDCO',
  special_transfer: 'TRANSR_INSTT_ENFSN_HSHLDCO',
  special_youth: 'YGMN_HSHLDCO',
  special_newborn: 'NWBB_HSHLDCO',
  special_etc: 'ETC_HSHLDCO',
} as const;

/**
 * 전용면적 추정: 주택형 표기(예: 084.8786A)의 숫자부를 전용면적 후보로 보고,
 * 공급면적/후보 비율이 1.0 초과 1.6 이하일 때만 'inferred'. 아니면 미확인으로 둔다.
 * 원 공고문으로 확인한 값('verified')은 재수집이 덮어쓰지 않는다(loader에서 처리).
 */
export function inferExclusiveArea(houseType: string | null, supplyArea: string | null) {
  const match = houseType ? /^0*(\d{1,3}\.\d{1,4})/.exec(houseType) : null;
  if (!match || !supplyArea) return { exclusive_area_m2: null, exclusive_area_status: 'unverified' as const, exclusive_area_evidence: null };
  const candidate = Number(match[1]);
  const ratio = Number(supplyArea) / candidate;
  if (!(candidate > 0) || !(ratio > 1.0 && ratio <= 1.6)) return { exclusive_area_m2: null, exclusive_area_status: 'unverified' as const, exclusive_area_evidence: null };
  return {
    exclusive_area_m2: match[1]!,
    exclusive_area_status: 'inferred' as const,
    exclusive_area_evidence: `HOUSE_TY ${houseType} 숫자부, 공급/전용 비율 ${ratio.toFixed(3)}`,
  };
}

export function unitKey(row: PublicRow): string {
  return `applyhome:${text(row.HOUSE_MANAGE_NO)}:${text(row.PBLANC_NO)}:${text(row.MODEL_NO)}`;
}

export function normalizeUnitType(row: PublicRow) {
  const houseType = text(row.HOUSE_TY);
  const supply = decimal(row.SUPLY_AR);
  const record = {
    house_manage_no: text(row.HOUSE_MANAGE_NO),
    notice_no: text(row.PBLANC_NO),
    model_no: text(row.MODEL_NO),
    house_type: houseType,
    supply_area_m2: supply,
    max_price_won: tenThousandWon(row.LTTOT_TOP_AMOUNT),
    max_price_raw: text(row.LTTOT_TOP_AMOUNT),
    reported_general_households: count(row.SUPLY_HSHLDCO),
    reported_special_households: count(row.SPSPLY_HSHLDCO),
    ...inferExclusiveArea(houseType, supply),
  };
  if (!record.model_no || !record.house_type) throw new NormalizeError('주택형 필수 필드(모델번호·주택형) 누락');
  const allocations = Object.entries(allocationFields)
    .map(([category, field]) => ({ supply_category: category, household_count: count(row[field]) }))
    .filter(entry => entry.household_count !== null);  // 미제공은 행 없음, 0은 0세대 행
  return { ...record, allocations, content_hash: sha256({ ...record, allocations }) };
}

// ── 법정동 ────────────────────────────────────────────
export function regionLevel(code: string): 1 | 2 | 3 | 4 {
  if (code.endsWith('00000000')) return 1;
  if (code.endsWith('00000')) return 2;
  if (code.endsWith('00')) return 3;
  return 4;
}

export function normalizeRegion(row: PublicRow) {
  const code = text(row.region_cd);
  if (!code || !/^\d{10}$/.test(code)) throw new NormalizeError(`법정동 코드 형식 오류: ${code}`);
  const level = regionLevel(code);
  const high = text(row.locathigh_cd);
  const fullName = text(row.locatadd_nm);
  if (!fullName) throw new NormalizeError('법정동 명칭 누락');
  return {
    region_code: code,
    parent_code: level === 1 ? null : high && /^\d{10}$/.test(high) && high !== '0000000000' ? high : null,
    name: text(row.locallow_nm) ?? fullName.split(' ').at(-1)!,
    full_name: fullName,
    level,
    adopted_on: isoDate(row.adpt_de),
  };
}

// ── 실거래 ────────────────────────────────────────────
const fingerprintFields = ['sggCd', 'umdCd', 'aptSeq', 'aptNm', 'aptDong', 'jibun', 'floor', 'excluUseAr', 'dealYear', 'dealMonth', 'dealDay', 'dealAmount'] as const;

/** 해제 여부·등기일처럼 나중에 바뀔 수 있는 필드는 제외한 거래 지문 */
export function tradeFingerprint(row: PublicRow): string {
  return sha256(fingerprintFields.map(field => (text(row[field]) ?? '').replaceAll(',', '')).join('|'));
}

export function normalizeTradeRow(row: PublicRow) {
  const base = normalizeTrade(row);
  const year = text(row.dealYear), month = text(row.dealMonth), day = text(row.dealDay);
  if (!base.legalDongCode || !year || !month || !day || !base.priceWon || !base.exclusiveAreaM2 || !base.apartmentName) throw new NormalizeError('거래 필수 필드(법정동·계약일·금액·면적·단지명) 누락');
  const dealDate = isoDate(`${year}${month.padStart(2, '0')}${day.padStart(2, '0')}`)!;
  const floor = text(row.floor);
  const buildYear = text(row.buildYear);
  return {
    region_code: base.legalDongCode,
    apt_seq: base.apartmentSequence,
    apartment_name: base.apartmentName,
    apt_dong: text(row.aptDong),
    jibun: text(row.jibun),
    floor: floor && /^-?\d+$/.test(floor) ? Number(floor) : null,
    build_year: buildYear && /^\d{4}$/.test(buildYear) ? Number(buildYear) : null,
    deal_date: dealDate,
    price_won: base.priceWon,
    exclusive_area_m2: String(base.exclusiveAreaM2),
    cancellation_status: base.cancellationStatus,
    cancellation_date: base.cancellationStatus === 'reported_cancelled' ? tradeDate(base.cancellationDate) : null,
    registration_date: tradeDate(row.rgstDate),
    dealing_type: text(row.dealingGbn),
    trade_fingerprint: tradeFingerprint(row),
  };
}

/** 한 번의 완전한 수집 안에서 같은 지문의 거래에 1..k 순번을 붙인다(동일 조건의 별개 거래 보존). */
export function assignOccurrences<T extends { trade_fingerprint: string }>(rows: T[]): (T & { occurrence_no: number })[] {
  const seen = new Map<string, number>();
  return rows.map(row => {
    const next = (seen.get(row.trade_fingerprint) ?? 0) + 1;
    seen.set(row.trade_fingerprint, next);
    return { ...row, occurrence_no: next };
  });
}
