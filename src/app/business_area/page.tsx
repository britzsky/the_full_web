// Next.js 이미지·메타데이터
import Image from "next/image";
import type { Metadata } from "next";
// 공통 컴포넌트
import SiteHeader, { SiteHeaderMenuItem } from "@/app/components/Common/SiteHeader";
import ScrollToTopButton from "@/app/components/Common/ScrollToTopButton";
import SiteFooter from "@/app/components/Common/SiteFooter";
import SectionTitle from "@/app/components/Common/SectionTitle";
import EmphasisCopy from "@/app/components/Common/EmphasisCopy";
// 사업영역 전용 컴포넌트
import BusinessPanelReveal from "./BusinessPanelReveal";
import EventRing from "./EventRing";
// 유틸·권한
import { appendContactManageMenu, appendSurveyManageMenu } from "@/app/components/Common/headerMenuUtils";
import { getContactManageAccess, getSurveyManageAccess } from "@/app/lib/adminAccess";
import "./page.css";

// 1번 화면 핵심 강점 카드 데이터
const businessValueCards = [
  {
    title: "운영 부담 없는 안정적인 급식 관리",
    descriptionHtml:
      "전문 인력이 상시 운영을 <strong>책임지기 때문에</strong> <br /> 직접 운영 시 발생하는 <strong>인력 관리, 채용, 공백</strong>에 <br /> 대한 부담을 줄일 수 있습니다.",
  },
  {
    title: "전문성과 시스템이 만든 일관된 품질",
    descriptionHtml:
      "표준화된 운영 시스템을 바탕으로 <br /> <strong>사업장별 편차 없이</strong> 항상 일정한 <strong>맛과</strong> <br /> 품질의 급식을 제공합니다.",
  },
  {
    title: "전문 영양사가 설계하는 맞춤형 식단",
    descriptionHtml:
      "사업장 특성과 구성원에 맞춰 <br /> <strong>전문 영양사가 체계적으로 식단을 설계</strong>하여 <br /> 건강과 만족을 모두 고려한 급식을 제공합니다.",
  },
  {
    title: "비용 절감과 효율적인 운영",
    descriptionHtml:
      "계획적인 급식 운영을 통해 직접 운영 시 <br /> 발생하는 <strong>인건비, 관리비</strong> 등 불필요한 <br /> <strong>운영 비용을 효과적으로 절감</strong>할 수 있습니다.",
  },
  {
    title: "본사 영양팀 중심의 신속한 메뉴 개선",
    descriptionHtml:
      "본사 영양팀을 분리·운영하여 <strong>신메뉴 개발과</strong> <br /> <strong>고객 니즈 파악</strong>이 신속하게 이루어지며, <br /> 현장 적용까지 빠르게 연결됩니다.",
  },
  {
    title: "엄선된 식자재와 안정적인 공급",
    descriptionHtml:
      "식자재 유통을 직접 운영하여 <strong>품질 기준을</strong> <br /> <strong>충족한 식자재만을 엄선</strong>하고, 안정적인 공급으로 <br /> 식사의 완성도를 높입니다.",
  },
];

// 모바일 1번 화면 카드 그룹 — 6개를 한 화면에 3행 2열로 노출
const businessValueMobileGroups = [businessValueCards];

// 2번 화면 급식서비스 패널 데이터
const cateringPanels = [
  {
    title: "산업체",
    description:
      "근로자의 근무 환경과 활동량을 고려한 맞춤형 메뉴와\n테마 식단을 합리적인 가격으로 제공하여\n만족도 높은 급식 서비스를 실현합니다.",
    image: "/images/business_area/business_area_1.webp",
  },
  {
    title: "학교",
    description:
      "성장기 학생을 위한 균형 잡힌 영양 관리를\n최우선으로 하며, 철저한 위생 관리로\n안심할 수 있는 급식을 제공합니다.",
    image: "/images/business_area/business_area_2.webp",
  },
  {
    title: "요양원",
    description:
      "최상의 실버식 메뉴 편성을 기반으로 제철 식재료를\n활용한 식단과 다진찬, 갈찬, 죽 등 어르신의\n섭취 특성을 고려한 맞춤형 급식을 제공합니다.",
    image: "/images/business_area/business_area_3.webp",
  },
];

// 3번 화면 이벤트 안내 데이터
const eventGroups = [
  {
    title: "학교",
    description: "창립기념일 이벤트,\n어린이날 이벤트,\n스승의날 이벤트",
  },
  {
    title: "산업체",
    description: "창립기념일 이벤트,\n새해 이벤트,\n크리스마스 이벤트",
  },
  {
    title: "요양원",
    description: "김장이벤트, 어르신 생일 이벤트",
  },
];

// 4번 화면 식자재유통 상단 pill 데이터 (호버 툴팁 포함)
const distributionTopBadges = [
  {
    label: "업무협약",
    tooltip: "HACCP인증 최대규모 식자재업체들과 업무협약을 통해 매일 새벽 경매시장에서 구입한 신선한 재료를 공급합니다."
  },
  {
    label: "구매관리",
    tooltip: "전문 벤더가 엄선한 안전하고 신선한 제품을 확보하고, 전문 협력사의 다양한 구매 경로를 활용해 품질 경쟁력과 가격 경쟁력을 동시에 강화합니다.\n\n또한 경매 참여를 통해 신선도는 높이고 원가와 운영 비용은 효율적으로 관리합니다."
  },
  {
    label: "식자재유통 시스템",
    tooltip: "대기업 물류사와의 복수 거래 체계를 통해 최상의 식자재를 안정적으로 확보하고, 가격 경쟁력을 지속적으로 강화하고 있습니다.\n\n다양한 기업과의 협력을 바탕으로 고품질 식자재를 보다 합리적인 가격에 선점하며, 분기별 상품 가격 리뷰를 통해 항상 최적의 품질과 가격을 제시합니다."
  },
];

// 4번 화면 안전 기준 칩 데이터 (1~2번)
const distributionBottomBadgesTop = [
  "1. 전 분야 HACCP 시스템 준용, ISO 품질 인증, 식품 안전 관련 무사고 2000일",
  "2. 식자재 구매부터 검수, 출하, 배송 전 분야에 HACCP 시스템 적용",
];

// 4번 화면 안전 기준 칩 데이터 (3~5번)
const distributionBottomBadgesBottom = [
  "3. 위해 요소를 분석하여 중요 관리 포인트를 기준으로 통제",
  "4. ISO 품질 관리 시행",
  "5. 각종 위생 설비 구축",
];

// 모바일 5번 화면 안전 기준 통합 목록 (1~5번 한 화면 노출)
const distributionComplianceMobileItems = [...distributionBottomBadgesTop, ...distributionBottomBadgesBottom];

// 헤더 좌측 메뉴
const businessHeaderLeftItems: SiteHeaderMenuItem[] = [
  { label: "회사소개", href: "/company_profile" },
  { label: "사업영역", href: "#business-overview" },
  { label: "급식서비스", href: "/catering_service" },
];

// 헤더 우측 메뉴 기본값 (고객문의 관리 메뉴는 권한에 따라 추가)
const businessHeaderRightBaseItems: SiteHeaderMenuItem[] = [
  { label: "홍보", href: "/social" },
  { label: "채용", href: "/recruit" },
  { label: "고객문의", href: "/contact", isCta: true },
];

// 페이지 메타데이터
export const metadata: Metadata = {
  title: "(주)더채움 | 사업영역",
};

export default async function BusinessPage() {
  // 고객문의 관리 권한 확인 및 헤더 메뉴 구성
  const canManageContact = await getContactManageAccess();
  const businessHeaderRightItems = appendSurveyManageMenu(appendContactManageMenu(businessHeaderRightBaseItems, canManageContact), await getSurveyManageAccess());

  return (
    <main
      id="business-scroll"
      className="business-page h-[100svh] overflow-x-hidden overflow-y-auto snap-y snap-mandatory scroll-smooth bg-[#FAFAF8] text-[#111111]"
    >
      {/* 해시 앵커 */}
      <div id="business-overview" className="business-screen-anchor" aria-hidden="true" />

      {/* ─── 1번 화면: 핵심 강점 카드 (데스크톱·태블릿) ─── */}
      <section className="business-screen business-screen-with-header business-desktop-only snap-start relative">
        {/* 배경 이미지 — 섹션 전체(헤더 포함) 덮음 */}
        <div className="business-overview-background">
          <Image
            src="/images/business_area/business_area_5.webp"
            alt="사업 영역 소개 배경 이미지"
            fill
            priority
            sizes="100vw"
            className="object-cover business-overview-background-image"
          />
        </div>
        {/* 데스크톱 헤더 */}
        <div className="business-header-desktop-only">
          <SiteHeader
            leftItems={businessHeaderLeftItems}
            rightItems={businessHeaderRightItems}
            lightBackground
          />
        </div>
        {/* 태블릿 헤더 */}
        <div className="business-header-tablet-only">
          <SiteHeader
            leftItems={businessHeaderLeftItems}
            rightItems={businessHeaderRightItems}
            lightBackground
          />
        </div>
        <div className="business-screen-body">
          {/* 카드 그리드 */}
          <div className="business-screen-inner">
            <div className="business-value-grid">
              {businessValueCards.map((card, index) => (
                <article key={card.title} className="business-value-card">
                  <h2 className="business-value-title">
                    {index + 1}. {card.title}
                  </h2>
                  <EmphasisCopy html={card.descriptionHtml} className="business-value-copy" />
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ─── 모바일 1번 화면: 핵심 강점 카드 (3행 2열) ─── */}
      {businessValueMobileGroups.map((group, index) => (
        <section
          key={`business-mobile-group-${index + 1}`}
          className={`business-screen business-mobile-only snap-start relative ${
            index === 0 ? "business-screen-with-header" : ""
          }`}
        >
          <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
            <Image
              src="/images/main/main_last_1.webp"
              alt=""
              fill
              sizes="100vw"
              className="page-bg-image"
            />
          </div>
          {index === 0 && (
            <SiteHeader
              leftItems={businessHeaderLeftItems}
              rightItems={businessHeaderRightItems}
              lightBackground
            />
          )}
          <div className="business-screen-body">
            <div className="business-mobile-inner business-mobile-overview-inner">
              <div className="business-mobile-value-grid">
                {group.map((card, cardIndex) => (
                  <article key={card.title} className="business-value-card business-mobile-value-card">
                    <h2 className="business-value-title business-mobile-value-title">
                      {index * 3 + cardIndex + 1}. {card.title}
                    </h2>
                    <EmphasisCopy html={card.descriptionHtml} className="business-value-copy" />
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>
      ))}

      {/* ─── 2번 화면: 급식서비스 3분할 이미지 (데스크톱·태블릿) ─── */}
      <section id="business-catering" className="business-screen business-screen-catering business-desktop-only snap-start">
        <BusinessPanelReveal sectionId="business-catering" />
        <div className="business-screen-body">
          <div className="business-panel-fullbleed">
            <div className="business-panel-grid">
              {cateringPanels.map((panel) => (
                <article key={panel.title} className="business-panel-card">
                  <Image
                    src={panel.image}
                    alt={`${panel.title} 급식서비스`}
                    fill
                    quality={80}
                    sizes="(max-width: 1024px) 100vw, 33vw"
                    className="object-cover business-catering-image"
                  />
                  <div className="business-panel-dim" />
                  <div className="business-panel-copy">
                    <h3 className="business-panel-title">{panel.title}</h3>
                    <p className="business-panel-description">{panel.description}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ─── 모바일 2번 화면: 급식서비스 세로 3단 스트립 ─── */}
      <section id="business-mobile-catering" className="business-screen business-mobile-only snap-start">
        <BusinessPanelReveal sectionId="business-mobile-catering" />
        <div className="business-screen-body business-mobile-catering-screen-body">
          <div className="business-mobile-catering-strips">
            {cateringPanels.map((panel) => (
              <article key={panel.title} className="business-mobile-catering-strip">
                <Image
                  src={panel.image}
                  alt={`${panel.title} 급식서비스`}
                  fill
                  quality={80}
                  sizes="100vw"
                  className="object-cover business-catering-image"
                />
                <div className="business-panel-dim" />
                <div className="business-mobile-catering-copy">
                  <h2 className="business-mobile-catering-title">{panel.title}</h2>
                  <p className="business-mobile-catering-description">{panel.description}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ─── 3번 화면: 이벤트 안내 + 토성 고리 (데스크톱·태블릿) ─── */}
      <section id="business-event" className="business-screen business-desktop-only snap-start relative">
        <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
          <Image
            src="/images/main/main_last_1.webp"
            alt=""
            fill
            sizes="100vw"
            className="page-bg-image"
          />
        </div>
        <BusinessPanelReveal sectionId="business-event" />
        <SectionTitle englishLabel="Event Planning" wrapClassName="relative z-[1]">이벤트</SectionTitle>
        <div className="business-screen-body">
          <div className="business-screen-inner business-event-inner">
            {/* 이미지·고리·문구 절대 좌표 기준판 */}
            <div className="business-event-orbit">
              {/* 좌상단 문구 — 학교 */}
              <article className="business-event-copy business-event-copy-11">
                <h3 className="business-event-title">{eventGroups[0].title}</h3>
                <p className="business-event-description">{eventGroups[0].description}</p>
              </article>

              {/* 우상단 문구 — 산업체 */}
              <article className="business-event-copy business-event-copy-1">
                <h3 className="business-event-title">{eventGroups[1].title}</h3>
                <p className="business-event-description">{eventGroups[1].description}</p>
              </article>

              {/* 중앙 원형 이미지 + 토성 고리 */}
              <div className="business-event-visual">
                <div className="business-event-image-frame">
                  <Image
                    src="/images/business_area/business_area_4.webp"
                    alt="이벤트 이미지"
                    fill
                    quality={80}
                    sizes="(max-width: 1024px) 76vw, 26vw"
                    className="object-cover business-event-image"
                  />
                </div>
                <EventRing />
              </div>

              {/* 하단 문구 — 요양원 */}
              <article className="business-event-copy business-event-copy-6">
                <h3 className="business-event-title">{eventGroups[2].title}</h3>
                <p className="business-event-description">{eventGroups[2].description}</p>
              </article>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 모바일 3번 화면: 이벤트 안내 + 토성 고리 ─── */}
      <section id="business-mobile-event" className="business-screen business-mobile-only snap-start relative">
        <BusinessPanelReveal sectionId="business-mobile-event" />
        <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
          <Image
            src="/images/main/main_last_1.webp"
            alt=""
            fill
            sizes="100vw"
            className="page-bg-image"
          />
        </div>
        <SectionTitle englishLabel="Event Planning" wrapClassName="relative z-[1]">이벤트</SectionTitle>
        <div className="business-screen-body">
          <div className="business-mobile-inner business-mobile-event-inner">
            {/* 상단 문구 2개 — 학교·산업체 */}
            <div className="business-mobile-event-top">
              {eventGroups.slice(0, 2).map((group) => (
                <article key={group.title} className="business-mobile-event-copy">
                  <h3 className="business-mobile-event-heading">{group.title}</h3>
                  <p className="business-mobile-event-description">{group.description}</p>
                </article>
              ))}
            </div>

            {/* 중앙 원형 이미지 + 토성 고리 */}
            <div className="business-mobile-event-visual">
              <div className="business-event-image-frame">
                <Image
                  src="/images/business_area/business_area_4.webp"
                  alt="이벤트 이미지"
                  fill
                  quality={80}
                  sizes="100vw"
                  className="object-cover business-event-image"
                />
              </div>
              {/* 토성 고리 + 스파클 별 궤도 */}
              <svg
                className="business-event-ring business-mobile-event-ring"
                viewBox="0 0 800 800"
                overflow="visible"
                aria-hidden="true"
                focusable="false"
              >
                <defs>
                  {/* 별 궤도 경로 — 베지어 타원 근사 */}
                  <path
                    id="event-orbit-path-mobile"
                    d="M 790 400 C 790 329.3 615.4 272 400 272 C 184.6 272 10 329.3 10 400 C 10 470.7 184.6 528 400 528 C 615.4 528 790 470.7 790 400 Z"
                  />
                </defs>
                {/* 고리 선 */}
                <ellipse cx="400" cy="400" rx="390" ry="128" fill="none" stroke="#3f3026" strokeWidth="1.5" />
                {/* 궤도 이동 스파클 별 */}
                <g>
                  <path
                    className="business-event-sparkle"
                    fill="#3f3026"
                    d="M0,-14 C3,-3 3,-3 14,0 C3,3 3,3 0,14 C-3,3 -3,3 -14,0 C-3,-3 -3,-3 0,-14 Z"
                  />
                  <animateMotion dur="10s" repeatCount="indefinite" rotate="auto">
                    <mpath href="#event-orbit-path-mobile" />
                  </animateMotion>
                </g>
              </svg>
            </div>

            {/* 하단 문구 — 요양원 */}
            <div className="business-mobile-event-bottom">
              <article className="business-mobile-event-copy business-mobile-event-copy-bottom">
                <h3 className="business-mobile-event-heading">{eventGroups[2].title}</h3>
                <p className="business-mobile-event-description">{eventGroups[2].description}</p>
              </article>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 4번 화면: 식자재유통 (데스크톱·태블릿) ─── */}
      <section id="business-distribution" className="business-screen business-desktop-only snap-start relative">
        <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
          <Image
            src="/images/main/main_last_1.webp"
            alt=""
            fill
            sizes="100vw"
            className="page-bg-image"
          />
        </div>
        <BusinessPanelReveal sectionId="business-distribution" />
        <SectionTitle englishLabel="Food Distribution" wrapClassName="relative z-[1]">식자재유통</SectionTitle>
        <div className="business-screen-body">
          <div className="business-screen-inner business-distribution-inner">
            {/* 상단 pill 3개 — 호버 시 툴팁 표시 */}
            <div className="business-distribution-top">
              {distributionTopBadges.map((item, index) => (
                <div key={item.label} className="business-dist-pill-wrap">
                  <div className={`business-distribution-pill business-hover-anchor business-dist-anim business-dist-anim-d${index + 1}`} tabIndex={0}>
                    <span>{item.label}</span>
                  </div>
                  <div className="business-hover-tooltip" role="tooltip">
                    <p className="business-hover-tooltip-text">{item.tooltip}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* 중앙 식자재 구매기준 박스 */}
            <div className="business-distribution-center business-dist-anim business-dist-anim-d4">
              <h3 className="business-distribution-center-title">식자재 구매기준</h3>
              <div className="business-distribution-center-box">
                <p>
                  대기업 물류사와의 복수 거래를 기반으로, 대한민국 최대 농산물 유통 허브인
                  <br />
                  가락시장 새벽 경매에 매일 참여하며 축적된 구매 노하우를 바탕으로
                  <br />
                  우수한 품질과 합리적인 가격의 식자재를 선별합니다. 또한 각 지역 농·수산물 시장과의 네트워크를 구축해
                  <br />
                  전국 어디서나 동일한 기준의 안전하고 신선한 식자재를 안정적으로 공급하는
                  <br />
                  더채움만의 유통 시스템을 운영하고 있습니다.
                </p>
              </div>
            </div>

            {/* 하단 안전 기준 칩 목록 (1~5번) — 칩별 순서 등장 */}
            <div className="business-distribution-bottom">
              <div className="business-distribution-bottom-top">
                {distributionBottomBadgesTop.map((item, index) => (
                  <div
                    key={item}
                    className={`business-distribution-chip business-distribution-chip-top business-distribution-chip-top-${index + 1} business-dist-anim business-dist-chip-d${index + 1}`}
                  >
                    {item}
                  </div>
                ))}
              </div>
              <div className="business-distribution-bottom-bottom">
                {distributionBottomBadgesBottom.map((item, index) => (
                  <div
                    key={item}
                    className={`business-distribution-chip business-distribution-chip-bottom business-distribution-chip-bottom-${index + 1} business-dist-anim business-dist-chip-d${index + 3}`}
                  >
                    {item}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── 모바일 4번 화면: 식자재유통 핵심 정보 카드 ─── */}
      <section id="business-mobile-distribution" className="business-screen business-mobile-only snap-start relative">
        <BusinessPanelReveal sectionId="business-mobile-distribution" />
        <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
          <Image
            src="/images/main/main_last_1.webp"
            alt=""
            fill
            sizes="100vw"
            className="page-bg-image"
          />
        </div>
        <SectionTitle englishLabel="Food Distribution" wrapClassName="relative z-[1]">식자재유통</SectionTitle>
        <div className="business-screen-body">
          <div className="business-mobile-inner">
            <div className="business-mobile-info-grid">
              {distributionTopBadges.map((item) => (
                <article key={item.label} className="business-mobile-info-card">
                  <h3 className="business-mobile-info-card-title">{item.label}</h3>
                  <p className="business-mobile-info-card-copy">{item.tooltip}</p>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ─── 모바일 5번 화면: 식자재 구매기준 + 안전 기준 목록 ─── */}
      <section id="business-mobile-criteria" className="business-screen business-mobile-only snap-start relative">
        <BusinessPanelReveal sectionId="business-mobile-criteria" />
        <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
          <Image
            src="/images/main/main_last_1.webp"
            alt=""
            fill
            sizes="100vw"
            className="page-bg-image"
          />
        </div>
        <div className="business-screen-body business-mobile-criteria-screen-body">
          <div className="business-mobile-inner business-mobile-criteria-inner">
            {/* 구매기준 본문 */}
            <div className="business-mobile-criteria-box">
              <h3 className="business-distribution-center-title">식자재 구매기준</h3>
              <p className="business-mobile-criteria-copy">
                대기업 물류사와의 복수 거래를 기반으로,
                <br />
                대한민국 최대 농산물 유통 허브인
                <br />
                가락시장 새벽 경매에 매일 참여하며,
                <br />
                축적된 구매 노하우를 바탕으로 우수한 품질과 합리적인 가격의 식자재를 선별합니다.
                <br />
                또한 각 지역 농·수산물 시장 네트워크를 통해 전국 어디서나
                <br />
                동일한 기준의 안전하고 신선한 식자재를 안정적으로 공급합니다.
              </p>
            </div>
            {/* 안전 기준 칩 목록 */}
            <div className="business-mobile-criteria-compliance">
              <div className="business-mobile-compliance-list">
                {distributionComplianceMobileItems.map((item) => (
                  <div key={item} className="business-mobile-compliance-item">
                    {item}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 상단 이동 버튼 */}
      <ScrollToTopButton targetId="business-scroll" />
      <SiteFooter snap />
    </main>
  );
}
