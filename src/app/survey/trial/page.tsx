import type { Metadata } from "next";
import { unstable_noStore as noStore } from "next/cache";
import { cookies } from "next/headers";
import SiteHeader, { SiteHeaderMenuItem } from "@/app/components/Common/SiteHeader";
import SiteFooter from "@/app/components/Common/SiteFooter";
import { appendContactManageMenu, appendSurveyManageMenu } from "@/app/components/Common/headerMenuUtils";
import { getContactManageAccess, getSurveyManageAccess } from "@/app/lib/adminAccess";
import { getTrialSurvey } from "../surveyStore";
import { isSurveyTrialLimitOff, SURVEY_TRIAL_COOKIE, type SurveyTrialResponse } from "../types";
import SurveyTrialClient, { SurveyTrialNotice } from "../surveyTrialClient";
import "../page.css";

// 식단 선호 설문 체험판 페이지 메타데이터(검색 노출 제외)
export const metadata: Metadata = {
  title: "(주)더채움 | 식단 선호 설문 체험판",
  robots: { index: false, follow: false },
};

// 체험판 페이지 헤더 좌측 메뉴
const surveyTrialHeaderLeftItems: SiteHeaderMenuItem[] = [
  { label: "회사소개", href: "/company_profile" },
  { label: "사업영역", href: "/business_area" },
  { label: "급식서비스", href: "/catering_service" },
];

// 체험판 페이지 헤더 우측 메뉴
const surveyTrialHeaderRightItems: SiteHeaderMenuItem[] = [
  { label: "홍보", href: "/social" },
  { label: "채용", href: "/recruit" },
  { label: "고객문의", href: "/contact", isCta: true },
];

// 식단 선호 설문 체험판 페이지: 쿠키와 이번 분기 체험판 템플릿을 읽어 화면에 전달하는 서버 컴포넌트
export default async function SurveyTrialPage() {
  noStore();

  // 권한에 맞는 관리 메뉴(문의관리·설문관리)를 서버에서 미리 붙인 우측 메뉴
  const [canManageContact, canManageSurvey] = await Promise.all([getContactManageAccess(), getSurveyManageAccess()]);
  const rightItems = appendSurveyManageMenu(appendContactManageMenu(surveyTrialHeaderRightItems, canManageContact), canManageSurvey);

  // 이미 체험을 마친 브라우저인지 확인하는 쿠키
  const cookieStore = await cookies();
  // 테스트용 제한 해제 중이면 체험 기록을 보지 않는다
  const limitOff = isSurveyTrialLimitOff();
  const alreadyDone = !limitOff && Boolean(cookieStore.get(SURVEY_TRIAL_COOKIE));

  // 이번 분기 체험판 설문(없거나 조회 실패하면 준비 중 화면)
  let survey: SurveyTrialResponse | null = null;
  if (!alreadyDone) {
    try {
      survey = await getTrialSurvey();
    } catch {
      survey = null;
    }
  }

  return (
    <main className="survey-trial-page">
      {/* 체험판 페이지 공통 헤더 영역 */}
      <section className="survey-trial-header-shell relative">
        <SiteHeader leftItems={surveyTrialHeaderLeftItems} rightItems={rightItems} lightBackground />
      </section>

      {/* 체험판 본문 영역 */}
      <div className="survey-trial-wrap">
        {alreadyDone ? (
          <SurveyTrialClient survey={null} initialView="already" />
        ) : survey && survey.questions?.length > 0 ? (
          <SurveyTrialClient survey={survey} initialView="survey" limitOff={limitOff} />
        ) : (
          <SurveyTrialNotice
                tone="wait"
                title="체험판을 준비하고 있습니다"
                text="빠른 시일 내에 찾아뵙겠습니다."
                // sub="조금만 기다려 주시면 곧 열어 드리겠습니다."
          />
        )}
      </div>
      <SiteFooter />
    </main>
  );
}
