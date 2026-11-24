import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '청약 의사결정 노트',
    short_name: '청약노트',
    description: '청약 공고의 분양가를 같은 동네·같은 평형 실거래와 비교해 판단을 돕는 서비스',
    start_url: '/',
    display: 'standalone',
    background_color: '#f4f5f7',
    theme_color: '#2456d6',
    lang: 'ko',
    icons: [
      { src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/brand/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
