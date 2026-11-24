// 공고 주소 → 법정동 매칭.
//  region_name_rule: 적재된 법정동 전체 명칭 중 공고 주소의 접두어로 가장 길게 일치하는 읍면동·리를 찾는다.
//                    후보 1개 → matched, 같은 길이 후보 여러 개 → ambiguous, 없음 → unmatched.
//  juso_api        : 도로명주소 검색 API(행정안전부)의 admCd(법정동코드 10자리). 승인키(JUSO_CONFIRM_KEY)가 있을 때만.
//  manual          : 사람이 원 공고문으로 확인한 결과.
// 이전 결과는 is_current=false로 보존하고, 공고당 현재 결과는 1건(부분 고유 인덱스).
import type { Db, Tx } from './db.ts';
import { withTransaction } from './db.ts';

const aliases: [RegExp, string][] = [
  [/^서울시\s/, '서울특별시 '], [/^서울\s/, '서울특별시 '],
  [/^경기\s/, '경기도 '], [/^인천시\s/, '인천광역시 '], [/^부산시\s/, '부산광역시 '],
];

export function normalizeAddress(raw: string): string {
  let s = raw.replace(/\s+/g, ' ').trim();
  for (const [pattern, replacement] of aliases) s = s.replace(pattern, replacement);
  return s;
}

interface MatchResult { status: 'matched' | 'unmatched' | 'ambiguous'; regionCode: string | null; evidence: Record<string, unknown> }

async function saveMatch(tx: Tx, announcementId: number, raw: string, method: string, result: MatchResult) {
  await tx.query('UPDATE address_match SET is_current = false WHERE announcement_id = $1 AND is_current', [announcementId]);
  await tx.query(
    `INSERT INTO address_match (announcement_id, raw_address, method, status, region_code, evidence) VALUES ($1, $2, $3, $4, $5, $6)`,
    [announcementId, raw, method, result.status, result.regionCode, result.evidence]);
}

export async function matchByRegionName(tx: Tx, raw: string): Promise<MatchResult> {
  const address = normalizeAddress(raw);
  const { rows } = await tx.query<{ region_code: string; full_name: string }>(
    `SELECT region_code, full_name FROM region
     WHERE level >= 3 AND ($1 = full_name OR $1 LIKE full_name || ' %')
     ORDER BY length(full_name) DESC`, [address]);
  if (!rows.length) return { status: 'unmatched', regionCode: null, evidence: { normalized: address, reason: '적재된 법정동 명칭과 접두 일치 없음' } };
  const best = rows.filter(r => r.full_name.length === rows[0]!.full_name.length);
  if (best.length > 1) return { status: 'ambiguous', regionCode: null, evidence: { normalized: address, candidates: best } };
  return { status: 'matched', regionCode: best[0]!.region_code, evidence: { normalized: address, matched_name: best[0]!.full_name } };
}

/** 현재 매칭이 없거나(rematch=true면 전부) 미매칭인 공고에 규칙 매칭을 시도한다. */
export async function matchAnnouncements(db: Db, options: { rematch?: boolean } = {}) {
  const { rows } = await db.query<{ id: string; supply_address: string | null }>(
    `SELECT a.id, a.supply_address FROM announcement a
     WHERE $1 OR NOT EXISTS (SELECT 1 FROM address_match m WHERE m.announcement_id = a.id AND m.is_current AND m.status = 'matched')
     ORDER BY a.id`, [options.rematch ?? false]);
  const summary = { matched: 0, unmatched: 0, ambiguous: 0, skippedNoAddress: 0 };
  for (const row of rows) {
    if (!row.supply_address) { summary.skippedNoAddress++; continue; }
    await withTransaction(db, async tx => {
      let result = await matchByRegionName(tx, row.supply_address!);
      let method = 'region_name_rule';
      // 법정동을 적재한 시도의 주소만 API로 재시도한다(그 외 지역은 매칭돼도 FK 대상이 없음).
      const { rowCount: covered } = await tx.query(`SELECT 1 FROM region WHERE level = 1 AND $1 LIKE full_name || ' %'`, [normalizeAddress(row.supply_address!)]);
      if (result.status !== 'matched' && covered && process.env.JUSO_CONFIRM_KEY) {
        const juso = await matchByJuso(tx, row.supply_address!);
        if (juso) { result = juso; method = 'juso_api'; }
      }
      await saveMatch(tx, Number(row.id), row.supply_address!, method, result);
      summary[result.status]++;
    });
  }
  return summary;
}

/** 도로명주소 검색 API. 결과의 법정동코드가 region에 없으면 matched로 기록하지 않는다(FK 보장). */
async function matchByJuso(tx: Tx, raw: string): Promise<MatchResult | null> {
  // 지번 뒤의 '일원', '외 n필지' 등 부지 설명을 제거해 검색어를 만든다.
  const keyword = normalizeAddress(raw).replace(/\s*(일원|일대|외\s*\d+\s*필지).*$/, '').replace(/번지/g, '');
  const url = new URL('https://business.juso.go.kr/addrlink/addrLinkApi.do');
  url.search = new URLSearchParams({ confmKey: process.env.JUSO_CONFIRM_KEY!, currentPage: '1', countPerPage: '10', keyword, resultType: 'json' }).toString();
  let body: { results?: { common?: { errorCode?: string; errorMessage?: string }; juso?: { admCd?: string; roadAddr?: string; jibunAddr?: string }[] | null } };
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    body = await response.json() as typeof body;
  } catch { return null; }
  const common = body.results?.common;
  if (common?.errorCode !== '0') return { status: 'unmatched', regionCode: null, evidence: { keyword, juso_error: common?.errorCode ?? 'UNKNOWN' } };
  const codes = [...new Set((body.results?.juso ?? []).map(j => j.admCd).filter((c): c is string => !!c && /^\d{10}$/.test(c)))];
  const sample = (body.results?.juso ?? []).slice(0, 3).map(j => ({ admCd: j.admCd, jibunAddr: j.jibunAddr }));
  if (!codes.length) return { status: 'unmatched', regionCode: null, evidence: { keyword, juso_results: 0 } };
  if (codes.length > 1) return { status: 'ambiguous', regionCode: null, evidence: { keyword, candidates: codes, sample } };
  const { rowCount } = await tx.query('SELECT 1 FROM region WHERE region_code = $1', [codes[0]]);
  if (!rowCount) return { status: 'unmatched', regionCode: null, evidence: { keyword, juso_code: codes[0], reason: '법정동 미적재 지역' } };
  return { status: 'matched', regionCode: codes[0]!, evidence: { keyword, sample } };
}
