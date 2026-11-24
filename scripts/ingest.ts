// 공공 API → PostgreSQL 적재 명령
//   npm run ingest -- regions --sido=서울특별시
//   npm run ingest -- announcements --from=2025-10-01 --through=2026-11-23 [--address=서울]
//   npm run ingest -- units [--from=2025-01-01] [--address=서울]   (주택형이 없는 공고. from/address는 '또는' 조건, --all이면 재수집)
//   npm run ingest -- trades --sgg=11620,11590,11545 --from=202510 --to=202609
//   npm run ingest -- address                       (공고 주소 → 법정동 매칭)
import { collectPages, getAptAnnouncements, getAptTrades, getAptUnitTypes, getLegalRegions } from '../database-project/app/src/lib/server/public-data/client.ts';
import { connect } from '../database-project/database/ingest/db.ts';
import { loadAnnouncements, loadRegions, loadUnitTypes, runIngestion, tradeLoader, type RunResult } from '../database-project/database/ingest/load.ts';
import { matchAnnouncements } from '../database-project/database/ingest/address.ts';

const [command, ...rest] = process.argv.slice(2);
const args = new Map(rest.map(a => /^--([a-z]+)(?:=(.*))?$/.exec(a)).filter(Boolean).map(m => [m![1]!, m![2] ?? 'true']));
const db = connect();

function report(label: string, result: RunResult) {
  const s = result.stats;
  console.log(`[${result.status}] ${label} run=${result.runId}` +
    (s ? ` 받은행=${result.fetched}/${result.expected} 신규=${s.inserted} 변경=${s.updated} 동일=${s.unchanged} 거절=${s.rejected}` + (s.markedMissing !== undefined ? ` 최신수집에없음=${s.markedMissing}` : '') : '') +
    (result.errorCode ? ` 오류=${result.errorCode} ${result.errorMessage}` : ''));
  for (const r of s?.rejections ?? []) console.log(`    거절: ${r}`);
}

function months(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4)), m = Number(from.slice(4));
  while (`${y}${String(m).padStart(2, '0')}` <= to) { out.push(`${y}${String(m).padStart(2, '0')}`); if (++m > 12) { m = 1; y++; } }
  return out;
}

try {
  switch (command) {
    case 'regions': {
      const sido = args.get('sido') ?? '서울특별시';
      report(`법정동 ${sido}`, await runIngestion(db, {
        service: 'mois_region', scopeKey: `mois_region:${sido}`, scope: { locatadd_nm: sido },
        fetch: () => collectPages(page => getLegalRegions(sido, { page, perPage: 1000 }), 100), load: loadRegions,
      }));
      break;
    }
    case 'announcements': {
      const from = args.get('from'), through = args.get('through'), address = args.get('address');
      report(`공고 ${from ?? ''}~${through ?? ''} ${address ?? ''}`, await runIngestion(db, {
        service: 'applyhome_announcement', scopeKey: `applyhome_announcement:${from ?? '*'}:${through ?? '*'}:${address ?? '*'}`, scope: { from, through, address },
        fetch: () => collectPages(page => getAptAnnouncements({ page, perPage: 100, from, through, addressContains: address }), 50), load: loadAnnouncements,
      }));
      break;
    }
    case 'units': {
      const { rows } = await db.query<{ house_manage_no: string; notice_no: string }>(
        `SELECT house_manage_no, notice_no FROM announcement a
         WHERE ($1 OR NOT EXISTS (SELECT 1 FROM unit_type u WHERE u.announcement_id = a.id))
           AND ($2::date IS NULL OR a.notice_date >= $2::date OR ($3::text IS NOT NULL AND a.supply_address LIKE '%' || $3 || '%'))
         ORDER BY id`, [args.has('all'), args.get('from') ?? null, args.get('address') ?? null]);
      for (const key of rows) {
        const k = { houseManageNo: key.house_manage_no, noticeNo: key.notice_no };
        report(`주택형 ${k.houseManageNo}/${k.noticeNo}`, await runIngestion(db, {
          service: 'applyhome_unit_type', scopeKey: `applyhome_unit_type:${k.houseManageNo}:${k.noticeNo}`, scope: k,
          fetch: () => collectPages(page => getAptUnitTypes(k, { page, perPage: 100 })), load: loadUnitTypes,
        }));
      }
      break;
    }
    case 'trades': {
      const sggs = (args.get('sgg') ?? '11620,11590,11545').split(',');
      for (const sgg of sggs) for (const month of months(args.get('from')!, args.get('to')!)) {
        report(`거래 ${sgg}/${month}`, await runIngestion(db, {
          service: 'molit_trade', scopeKey: `molit_trade:${sgg}:${month}`, scope: { LAWD_CD: sgg, DEAL_YMD: month },
          fetch: () => collectPages(page => getAptTrades(sgg, month, { page, perPage: 1000 })), load: tradeLoader(sgg, month),
        }));
      }
      break;
    }
    case 'address':
      console.log(await matchAnnouncements(db, { rematch: args.has('rematch') }));
      break;
    default:
      console.error('사용법: npm run ingest -- <regions|announcements|units|trades|address> [옵션]');
      process.exitCode = 1;
  }
} finally {
  await db.end();
}
