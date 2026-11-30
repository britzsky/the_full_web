import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { unstable_noStore as noStore } from "next/cache";
import SiteHeader, { SiteHeaderMenuItem } from "@/app/components/Common/SiteHeader";
import ScrollToTopButton from "@/app/components/Common/ScrollToTopButton";
import { appendContactManageMenu, appendSurveyManageMenu } from "@/app/components/Common/headerMenuUtils";
import { getContactManageAccess, getSurveyAiKeyAccess, getSurveyManageAccess } from "@/app/lib/adminAccess";
import SurveyManageClient from "./surveyManageClient";
import "./page.css";

// 설문관리 페이지 메타데이터
export const metadata: Metadata = {
  title: "(주)더채움 | 설문관리",
};

// 설문관리 페이지 헤더 좌측 메뉴
const surveyManageHeaderLeftItems: SiteHeaderMenuItem[] = [
  { label: "회사소개", href: "/company_profile" },
  { label: "사업영역", href: "/business_area" },
  { label: "급식서비스", href: "/catering_service" },
];

// 설문관리 페이지 헤더 우측 기본 메뉴
const surveyManageHeaderRightBaseItems: SiteHeaderMenuItem[] = [
  { label: "홍보", href: "/social" },
  { label: "채용", href: "/recruit" },
  { label: "고객문의", href: "/contact", isCta: true },
];

// 설문관리 페이지 렌더링(S/A 권한이 없으면 404)
export default async function SurveyManagePage() {
  noStore();

  // 설문관리 권한 확인
  const canManage = await getSurveyManageAccess();
  if (!canManage) {
    notFound();
  }

  const rightItems = appendSurveyManageMenu(appendContactManageMenu(surveyManageHeaderRightBaseItems, await getContactManageAccess()), canManage);

  return (
    <main
      id="survey_manage_scroll"
      className="survey-manage-page h-[100svh] overflow-x-hidden overflow-y-auto bg-[#FAFAF8] text-[#111111]"
    >
      {/* 설문관리 페이지 공통 헤더 영역 */}
      <section className="survey-manage-header-shell relative">
        <SiteHeader leftItems={surveyManageHeaderLeftItems} rightItems={rightItems} lightBackground />
      </section>

      {/* 설문관리 본문 섹션(마스터 관리 + 템플릿 편집) */}
      <section className="survey-manage-section">
        <SurveyManageClient canManageAiKey={await getSurveyAiKeyAccess()} />
      </section>

      <ScrollToTopButton targetId="survey_manage_scroll" />
    </main>
  );
}
