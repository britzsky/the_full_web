import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const pretendard = localFont({
  src: [
    { path: "../../public/fonts/Pretendard-ExtraLight.woff2", weight: "200", style: "normal" },
    { path: "../../public/fonts/Pretendard-Regular.woff2", weight: "400", style: "normal" },
    { path: "../../public/fonts/Pretendard-Medium.woff2", weight: "500", style: "normal" },
    { path: "../../public/fonts/Pretendard-SemiBold.woff2", weight: "600", style: "normal" },
    { path: "../../public/fonts/Pretendard-Bold.woff2", weight: "700", style: "normal" },
    { path: "../../public/fonts/Pretendard-ExtraBold.woff2", weight: "800", style: "normal" },
  ],
  variable: "--font-pretendard",
  display: "block",
});

// 공통 레이아웃 화면: 페이지 메타데이터
export const metadata: Metadata = {
  // 미리보기 이미지 등 상대 주소를 완성할 기준 도메인
  metadataBase: new URL("https://thefull.co.kr"),
  // 기본 사이트 타이틀
  title: "(주)더채움",
  description: "모두가 행복한 식사문화를 누릴 수 있는 안전하고 맛있는 식품과 서비스를 제공합니다.",
  // 카카오톡 등 링크 공유 시 표시되는 미리보기 정보 (이미지 교체 시 v 값을 올려 캐시를 갱신)
  openGraph: {
    type: "website",
    siteName: "(주)더채움",
    title: "(주)더채움",
    description: "모두가 행복한 식사문화를 누릴 수 있는 안전하고 맛있는 식품과 서비스를 제공합니다.",
    images: [{ url: "/og.jpg?v=1", width: 1200, height: 630, alt: "더채움 로고" }],
  },
  icons: {
    icon: "/favicon.png",
  },
};

// 공통 레이아웃 화면: 함수 로직
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className={pretendard.variable}>
      {/* CKEditor5 CSS: cssnano 충돌 방지를 위해 webpack 처리 없이 직접 로드 */}
      <head>
        <link rel="stylesheet" href="/ckeditor5.css" />
      </head>
      <body>{children}</body>
    </html>
  );
}
