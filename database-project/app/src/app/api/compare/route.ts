import { NextResponse } from 'next/server';
import { sql } from '@/lib/server/db';

export const dynamic = 'force-dynamic';

// 비교함: 주택형 ID 목록 → 비교 요약. 입력은 숫자 ID 최대 4개만 허용하고 바인드 매개변수로 전달한다.
export async function GET(request: Request) {
  const ids = (new URL(request.url).searchParams.get('ids') ?? '').split(',').filter(id => /^\d{1,12}$/.test(id)).slice(0, 4);
  if (!ids.length) return NextResponse.json({ units: [] });
  const units = await sql(`
    SELECT c.unit_type_id, c.announcement_id, a.name, a.supply_address, r.full_name AS dong, a.notice_date,
           coalesce(a.special_receipt_begin, a.receipt_begin) AS begin_date, a.receipt_end, a.winner_date, a.move_in_ym,
           u.house_type, coalesce(u.exclusive_area_m2, substring(u.house_type from '^0*([0-9]+\\.[0-9]+)')::numeric) AS area,
           u.supply_area_m2, u.max_price_won, u.reported_general_households AS general, u.reported_special_households AS special,
           c.comparison_status, c.status_reason, c.trade_count, c.median_price_won, c.period_start, c.period_end, c.area_basis
    FROM unit_comparison() c
    JOIN unit_type u ON u.id = c.unit_type_id
    JOIN announcement a ON a.id = c.announcement_id
    LEFT JOIN address_match am ON am.announcement_id = a.id AND am.is_current
    LEFT JOIN region r ON r.region_code = am.region_code
    WHERE c.unit_type_id = ANY ($1::bigint[])`, [ids]);
  // 요청한 순서(담은 순서)대로 돌려준다.
  const order = new Map(ids.map((id, i) => [id, i]));
  units.sort((x, y) => (order.get(String(x.unit_type_id)) ?? 0) - (order.get(String(y.unit_type_id)) ?? 0));
  return NextResponse.json({ units });
}
