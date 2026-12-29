/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.SURVEY_DEV_DIST_DIR && {
    distDir: process.env.SURVEY_DEV_DIST_DIR,
    typescript: { tsconfigPath: "tsconfig.survey-dev.json" },
  }),
  reactStrictMode: false,
  // www 주소로 들어온 화면 요청을 대표 주소(thefull.co.kr)로 영구 이동시켜 검색엔진이 한 주소로 모으게 합니다.
  // 301은 POST를 GET으로 바꿀 수 있어 내부 API와 세션 경로는 이동 대상에서 제외합니다.
  async redirects() {
    return [
      {
        source: "/:path((?!api/|contact-api/|instagram-proxy|promotion/session|contact/manage/session|social/naver-blog).*)",
        has: [{ type: "host", value: "www.thefull.co.kr" }],
        destination: "https://thefull.co.kr/:path",
        statusCode: 301,
      },
    ];
  },
  webpack: (config, { dev }) => {
    if (dev) {
      // 빌드 결과(.next)·의존성 폴더 변경으로 다시 컴파일하지 않도록 감시에서 뺍니다.
      // 파일 변경 알림이 안 오는 PC에서만 WATCHPACK_POLLING=true로 1초마다 직접 확인합니다(CPU를 계속 씀).
      config.watchOptions = {
        ...(config.watchOptions ?? {}),
        ...(process.env.WATCHPACK_POLLING === "true" ? { poll: 1000 } : {}),
        aggregateTimeout: 300,
        ignored: ["**/node_modules/**", "**/.next/**"],
      };
    } else {
      // Tailwind v4 opacity modifier(bg-black/55 등)가 생성하는 rgb(X Y Z / alpha) 구문을
      // cssnano-simple이 파싱하지 못해 빌드가 실패하므로 CSS minimizer를 비활성화합니다.
      // Next.js가 CSS minimizer를 함수 래퍼로 등록하므로 toString()으로 식별합니다.
      config.optimization.minimizer = config.optimization.minimizer.filter(
        (m) =>
          m.__next_css_remove !== true &&
          !(typeof m === "function" && m.toString().includes("CssMinimizerPlugin"))
      );
    }

    return config;
  },
  images: {
    formats: ["image/webp"],
    minimumCacheTTL: 3600,
    qualities: [75, 80],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "blogthumb.pstatic.net",
      },
      // 인스타그램 미디어 CDN — SocialMediaClient에서 <Image> 컴포넌트 사용에 필요
      {
        protocol: "https",
        hostname: "**.cdninstagram.com",
      },
      {
        protocol: "https",
        hostname: "**.fbcdn.net",
      },
    ],
  },
};

export default nextConfig;
