import type { Metadata } from "next";
import SiteHeader, { SiteHeaderMenuItem } from "@/app/components/Common/SiteHeader";
import SiteFooter from "@/app/components/Common/SiteFooter";
import SurveyLinkClient from "../surveyLinkClient";
import "../page.css";

// 보호자 설문 페이지 메타데이터(문자로만 배포하므로 검색 노출 제외)
export const metadata: Metadata = {
  title: "(주)더채움 | 식단 선호 설문",
  robots: { index: false, follow: false },
};

// 보호자 설문 페이지 헤더 좌측 메뉴
const surveyLinkHeaderLeftItems: SiteHeaderMenuItem[] = [
  { label: "회사소개", href: "/company_profile" },
  { label: "사업영역", href: "/business_area" },
  { label: "급식서비스", href: "/catering_service" },
];

// 보호자 설문 페이지 헤더 우측 메뉴
const surveyLinkHeaderRightItems: SiteHeaderMenuItem[] = [
  { label: "홍보", href: "/social" },
  { label: "채용", href: "/recruit" },
  { label: "고객문의", href: "/contact", isCta: true },
];

// 보호자 문자 링크 설문 페이지(/survey/{코드}): 코드는 요양원 템플릿 키를 바꾼 값이고, 설문 조회·제출은 화면에서 한다
export default async function SurveyLinkPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ app?: string | string[] }>;
}) {
  const [{ code }, { app }] = await Promise.all([params, searchParams]);
  const inApp = app === "1";

  return (
    <main className={inApp ? "survey-trial-page survey-trial-page-in-app" : "survey-trial-page"}>
      {/* 공통 헤더 영역 */}
      {!inApp && <section className="survey-trial-header-shell relative">
        <SiteHeader leftItems={surveyLinkHeaderLeftItems} rightItems={surveyLinkHeaderRightItems} lightBackground />
      </section>}

      {/* 설문 본문 영역 */}
      <div className="survey-trial-wrap">
        <SurveyLinkClient key={`${code}:${inApp}`} code={code} inApp={inApp} />
      </div>
      {!inApp && <SiteFooter />}
    </main>
  );
}
