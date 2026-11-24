import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { BottomNav, TopNav } from '@/components/Nav';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3100',
  ),
  title: { default: '청약 의사결정 노트', template: '%s · 청약 의사결정 노트' },
  description: '청약 공고의 분양가를 같은 동네·같은 평형의 실거래와 비교해 판단을 돕는 서비스',
  applicationName: '청약 의사결정 노트',
  appleWebApp: { capable: true, title: '청약노트', statusBarStyle: 'default' },
  openGraph: { title: '청약 의사결정 노트', description: '이 분양가, 주변 시세와 비교하면? 같은 동네·같은 평형 실거래로 확인하세요.', images: ['/brand/og.png'], locale: 'ko_KR', type: 'website' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#2456d6',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <header className="topbar">
          <div className="wrap topbar-inner">
            <Link href="/" className="brand"><img src="/brand/logo-64.png" alt="" className="brand-logo" width={32} height={32} /><span className="brand-text">청약 의사결정 노트</span></Link>
            <TopNav />
          </div>
        </header>
        <main className="wrap">{children}</main>
        <footer className="wrap footer">
          분양가는 공고의 주택형별 <b>분양최고금액</b>이며 옵션·세금은 포함하지 않습니다. 주변 거래는 공고 주소와 <b>같은 법정동</b>, 전용면적 ±5%,
          모집공고일 직전 12개월의 국토교통부 실거래(해제 거래 제외)입니다. 이 서비스는 청약 자격·당첨 가능성·향후 수익을 판정하지 않습니다.
          자세한 기준은 <Link href="/data">데이터 근거</Link>에서 확인할 수 있습니다.
        </footer>
        <BottomNav />
      </body>
    </html>
  );
}
