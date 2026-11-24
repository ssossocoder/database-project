// 마이그레이션 적용: database-project/database/migrations/*.sql 을 번호순으로, 파일마다 하나의 트랜잭션으로 실행한다.
//   npm run db:migrate              → 아직 적용하지 않은 파일만
//   npm run db:migrate -- --reset   → public 스키마를 지우고 처음부터(개발·테스트 DB 전용)
import { readdir, readFile } from 'node:fs/promises';
import { connect, withTransaction } from '../database-project/database/ingest/db.ts';

const dir = new URL('../database-project/database/migrations/', import.meta.url);

export async function migrate(url?: string, reset = false) {
  const db = connect(url);
  try {
    if (reset) await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.query(`CREATE TABLE IF NOT EXISTS schema_migration (file text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const { rows } = await db.query<{ file: string }>('SELECT file FROM schema_migration');
    const applied = new Set(rows.map(r => r.file));
    const files = (await readdir(dir)).filter(f => /^\d{3}_.+\.sql$/.test(f)).sort();
    const done: string[] = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await readFile(new URL(file, dir), 'utf8');
      await withTransaction(db, async tx => {
        await tx.query(sql);
        await tx.query('INSERT INTO schema_migration (file) VALUES ($1)', [file]);
      });
      done.push(file);
    }
    return done;
  } finally {
    await db.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const done = await migrate(undefined, process.argv.includes('--reset'));
  console.log(done.length ? `적용: ${done.join(', ')}` : '적용할 마이그레이션 없음');
}
