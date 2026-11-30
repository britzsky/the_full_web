import type { SiteHeaderMenuItem } from "@/app/components/Common/SiteHeader";

// 문의관리 권한이 있을 때 헤더 우측에 문의관리 메뉴를 추가
export const appendContactManageMenu = (items: SiteHeaderMenuItem[], canManage: boolean): SiteHeaderMenuItem[] => {
  if (!canManage) {
    return items;
  }

  return [...items, { label: "문의관리", href: "/contact/manage", isCta: true }];
};

// 설문관리 권한(S/A)이 있을 때 헤더 우측에 설문관리 메뉴를 추가
export const appendSurveyManageMenu = (items: SiteHeaderMenuItem[], canManage: boolean): SiteHeaderMenuItem[] => {
  if (!canManage) {
    return items;
  }

  return [...items, { label: "설문관리", href: "/survey/manage", isCta: true }];
};
