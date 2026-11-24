import 'server-only';
import pg from 'pg';

// DATE는 문자열로 받는다(시간대 이동 방지). bigint/numeric은 기본값대로 문자열.
pg.types.setTypeParser(1082, value => value);

const globalForPool = globalThis as unknown as { cheongyakPool?: pg.Pool };

export const pool = globalForPool.cheongyakPool ??= new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgres:///cheongyak',
  max: 5,
});

/** 화면은 DB만 조회한다(외부 API는 수집 명령에서만 호출). 모든 입력은 바인드 매개변수로 전달. */
export async function sql<T extends pg.QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const result = await pool.query<T>(text, params);
  return result.rows;
}
