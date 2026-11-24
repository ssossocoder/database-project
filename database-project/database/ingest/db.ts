import pg from 'pg';

// DATE는 문자열(YYYY-MM-DD)로 받는다. JS Date로 바꾸면 시간대 때문에 하루가 밀릴 수 있다.
pg.types.setTypeParser(1082, value => value);

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

export function connect(url = process.env.DATABASE_URL ?? 'postgres:///cheongyak'): Db {
  return new pg.Pool({ connectionString: url, max: 4 });
}

/** 하나의 DB 트랜잭션. 콜백이 예외를 던지면 전부 롤백한다. */
export async function withTransaction<T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.connect();
  try {
    await tx.query('BEGIN');
    const result = await work(tx);
    await tx.query('COMMIT');
    return result;
  } catch (error) {
    await tx.query('ROLLBACK');
    throw error;
  } finally {
    tx.release();
  }
}
