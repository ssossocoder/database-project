'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCompareIds } from '@/components/CompareBasket';

const icons = {
  search: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>,
  compare: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="4" width="7" height="16" rx="2" /><rect x="14" y="8" width="7" height="12" rx="2" /></svg>,
  data: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3Z" /><path d="m9 12 2 2 4-4" /></svg>,
};

function useItems() {
  const pathname = usePathname();
  const count = useCompareIds().length;
  return [
    { href: '/', label: '공고 찾기', icon: icons.search, active: pathname === '/' || pathname.startsWith('/announcements') },
    { href: '/compare', label: '비교함', icon: icons.compare, active: pathname === '/compare', count },
    { href: '/data', label: '데이터 근거', icon: icons.data, active: pathname === '/data' },
  ];
}

export function TopNav() {
  return (
    <nav className="nav" aria-label="주요 메뉴">
      {useItems().map(item => (
        <Link key={item.href} href={item.href} aria-current={item.active ? 'page' : undefined}>
          {item.label}{item.count ? <span className="count">{item.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

export function BottomNav() {
  return (
    <nav className="bottomnav" aria-label="하단 메뉴">
      {useItems().map(item => (
        <Link key={item.href} href={item.href} aria-current={item.active ? 'page' : undefined}>
          {item.icon}<span>{item.label}</span>{item.count ? <span className="count">{item.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
