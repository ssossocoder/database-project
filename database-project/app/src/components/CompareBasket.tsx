'use client';
// 후보 비교함: 2차에서는 로그인 없이 브라우저(localStorage)에 주택형 ID만 저장한다.
// 최종 단계에서 회원별 관심 목록·판단 노트(DB, 소유권 검사)로 옮긴다.
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';

const KEY = 'cheongyak.compare.v1';
const MAX = 4;
const listeners = new Set<() => void>();

function read(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value.filter(v => typeof v === 'string' && /^\d+$/.test(v)).slice(0, MAX) : [];
  } catch { return []; }
}
function write(ids: string[]) {
  try { localStorage.setItem(KEY, JSON.stringify(ids.slice(0, MAX))); } catch { /* 저장 불가 환경 */ }
  cache = null;
  listeners.forEach(l => l());
}
let cache: string | null = null;
function snapshot(): string {
  cache ??= JSON.stringify(read());
  return cache;
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { cache = null; listener(); } };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); window.removeEventListener('storage', onStorage); };
}

export function useCompareIds(): string[] {
  const raw = useSyncExternalStore(subscribe, snapshot, () => '[]');
  return JSON.parse(raw) as string[];
}

export function removeFromCompare(id: string) { write(read().filter(x => x !== id)); }
export function clearCompare() { write([]); }

export function CompareNavLink() {
  const ids = useCompareIds();
  return <Link href="/compare">비교함{ids.length > 0 && <span className="count">{ids.length}</span>}</Link>;
}

export function CompareButton({ unitId }: { unitId: string }) {
  const ids = useCompareIds();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const inBasket = ids.includes(unitId);
  const full = ids.length >= MAX && !inBasket;
  if (!mounted) return <button className="btn btn-sm" disabled>비교함에 담기</button>;
  return (
    <button
      className={`btn btn-sm ${inBasket ? '' : 'btn-primary'}`}
      disabled={full}
      title={full ? `비교함은 최대 ${MAX}개까지 담을 수 있습니다` : undefined}
      onClick={() => write(inBasket ? ids.filter(x => x !== unitId) : [...ids, unitId])}
    >
      {inBasket ? '✓ 비교함에 담김' : full ? '비교함이 가득 참' : '+ 비교함에 담기'}
    </button>
  );
}
