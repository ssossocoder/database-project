/** @type {import('next').NextConfig} */
const nextConfig = {
  // pg는 Node 런타임에서만 사용(서버 컴포넌트). 번들하지 않는다.
  serverExternalPackages: ['pg'],
  devIndicators: false,
  // 로컬에서는 저장소 루트의 node_modules를 쓰고, Vercel에서는 이 폴더만 올라가므로 지정하지 않는다.
  ...(process.env.VERCEL ? {} : { turbopack: { root: new URL('../..', import.meta.url).pathname } }),
};
export default nextConfig;
