// 체험판 1회 분석 완료 여부를 기록하는 쿠키(localStorage 키도 동일하게 사용)
export const SURVEY_TRIAL_COOKIE = "survey_trial_done";

// 테스트용으로 체험 1회·IP 하루 횟수 제한을 끄는 서버 환경변수(.env.local에 SURVEY_TRIAL_LIMIT_OFF=true, 운영에는 넣지 않는다)
export const isSurveyTrialLimitOff = () => process.env.SURVEY_TRIAL_LIMIT_OFF === "true";

// 템플릿 거래처 선택 목록 항목(accountType: 0=체험판, 1=요양원, 4=산업체, 5=학교)
export type SurveyAccount = {
  accountId: string;
  accountName: string;
  accountType: number;
  accountTypeName: string;
};

// 분류(카테고리의 상위) 마스터
export type SurveyCategory = {
  categoryKey: number;
  categoryName: string;
  useYn: string;
  regDt?: string;
  userId?: string | null;
};

// 카테고리(분류 하위, 답변 보기) 마스터
export type SurveyCategoryDetail = {
  categoryDetailKey: number;
  categoryKey?: number;
  detailName: string;
  // 직접 입력 보기 여부(Y면 이 보기를 고를 때 글 입력칸 표시)
  inputYn?: string;
  useYn: string;
  regDt?: string;
  userId?: string | null;
};

// 문항 응답 방식(하나 선택 / 여러 개 선택 / 척도: 하나 선택을 1~5처럼 가로로 펼침 / 지역: 시/도를 고르고 시군구를 이어서 고름)
export type SurveyAnswerType = "SINGLE" | "MULTI" | "SCALE" | "REGION";

// 항목(문항) 마스터
export type SurveyItem = {
  itemKey: number;
  itemContent: string;
  // 대분류명(설문 화면에서 문항을 묶는 제목, 없으면 null)
  sectionName?: string | null;
  // 응답 방식과 복수 선택 최대 개수(null이면 제한 없음)
  answerType?: SurveyAnswerType;
  maxSelect?: number | null;
  useYn: string;
  regDt?: string;
  userId?: string | null;
};

// 마스터 목록 응답
export type SurveyCategoriesResponse = { categories: SurveyCategory[] };
export type SurveyCategoryDetailsResponse = { details: SurveyCategoryDetail[] };
export type SurveyItemsResponse = { items: SurveyItem[] };
export type SurveyAccountsResponse = { accounts: SurveyAccount[] };

// 템플릿 상세 1행(항목 + 분류 + 카테고리 조합)
export type SurveyTemplateRow = {
  templateDetailKey: number;
  itemKey: number;
  itemContent: string;
  itemUseYn: string;
  categoryKey: number;
  categoryName: string;
  categoryUseYn: string;
  categoryDetailKey: number;
  detailName: string;
  detailUseYn: string;
  sortNo: number;
};

// 템플릿 조회 응답(저장된 템플릿이 없으면 templateKey·조사 기간은 null, 조사 기간은 yyyy-MM-dd)
export type SurveyTemplateResponse = {
  templateKey: string | null;
  surveyStartDt: string | null;
  surveyEndDt: string | null;
  rows: SurveyTemplateRow[];
};

// 일괄 저장 모달 문구용 건수 응답
export type SurveyBulkCountResponse = { accountCount: number; existingCount: number };

// 템플릿 저장 응답
export type SurveyTemplateSaveResponse = { savedCount: number };

// 체험판 문항의 답변 보기
export type SurveyTrialOption = {
  categoryKey: number;
  categoryName: string;
  categoryDetailKey: number;
  detailName: string;
  // 직접 입력 보기 여부(Y면 고를 때 글 입력칸 표시)
  inputYn?: string;
};

// 체험판 문항(응답 방식이 MULTI면 여러 개 선택, maxSelect가 있으면 그 개수까지)
export type SurveyTrialQuestion = {
  itemKey: number;
  itemContent: string;
  // 대분류명(바로 앞 문항과 다르면 그 위에 대분류 제목을 붙인다)
  sectionName?: string | null;
  answerType?: SurveyAnswerType;
  maxSelect?: number | null;
  options: SurveyTrialOption[];
};

// 체험판 설문 조회 응답
export type SurveyTrialResponse = {
  year: number;
  quarter: number;
  templateKey: string;
  questions: SurveyTrialQuestion[];
  aiModel?: string;
};

// 보호자 링크 설문 조회 응답(체험판 응답 + 거래처·조사 기간·이 브라우저 응답 여부)
export type SurveyLinkResponse = SurveyTrialResponse & {
  accountId: string;
  surveyStartDt: string;
  surveyEndDt: string;
  alreadyDone: boolean;
};

// 보호자 링크 설문 분석·결과 다시 받기 응답(분석 ID는 분석 때만, 저장은 결과 저장하기에서 따로)
export type SurveyLinkAnalyzeResponse = { analysisId?: string; aiResult: SurveyAiResult; retriesLeft: number };

// 설문통계: 보기 한 줄(숫자 척도면 score가 점수)
export type SurveyStatsOption = { categoryDetailKey: number; detailName: string; count: number; score?: number };

// 설문통계: 문항 하나(scored면 숫자 척도라 평균·보기 순서, 아니면 응답 수 많은 순서)
export type SurveyStatsQuestion = {
  itemKey: number;
  itemContent: string;
  sectionName: string | null;
  answerType: SurveyAnswerType;
  respondents: number;
  scored: boolean;
  average?: number | null;
  options: SurveyStatsOption[];
  // 직접 입력 글·지역 시군구(많이 나온 순서)
  inputs: { option: string; text: string; count: number }[];
};

// 설문통계 조회 응답(accountId가 ALL이면 체험판을 뺀 전체, accounts는 거래처별 응답 수)
export type SurveyStatsResponse = {
  accountId: string;
  year: number;
  quarter: number;
  total: number;
  platforms: Record<string, number>;
  lastRegDt: string | null;
  accounts: { accountId: string; accountName: string; count: number }[];
  questions: SurveyStatsQuestion[];
};

// 브라우저마다 한 번 만들어 두는 응답자 식별값(localStorage 키, 템플릿당 1회 응답 판정용)
export const SURVEY_DEVICE_KEY = "survey_device_id";

// 템플릿 키(거래처ID+연도+분기)를 보호자 문자 링크 코드로 바꾸는 함수(base64url, 패딩 없음, 백엔드 templateKeyOfLink와 짝)
export const toSurveyLinkCode = (templateKey: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(templateKey)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

// AI 분석 결과 형식
// (예전 결과에는 cookingTips·type 등이 없을 수 있어 화면은 있는 항목만 그린다)
export type SurveyAiResult = {
  summary: string;
  recommendedMenus: { menu: string; type?: string; reason?: string }[];
  cookingTips?: string[];
};

// 체험판 분석 응답
export type SurveyTrialAnalyzeResponse = { analysisId: string; aiResult: SurveyAiResult };

// 체험판 결과 저장 응답
export type SurveyTrialResultResponse = { resultKey: string };

// 설문 AI 제공사
export type SurveyAiProvider = "OPENAI" | "CLAUDE";

// 설문 AI 키 정보(키 원문은 내려오지 않고 끝 4자리만)
export type SurveyAiKey = {
  provider: SurveyAiProvider;
  keyLast4: string;
  model: string | null;
  activeYn: string;
  regDt: string;
  modDt: string | null;
  userId: string;
};

// 설문 AI 키 목록 응답
export type SurveyAiKeysResponse = { keys: SurveyAiKey[]; defaultModels: Record<SurveyAiProvider, string> };
