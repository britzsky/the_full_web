import "server-only";

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSessionUserId, getSurveyAiKeyAccess, getSurveyManageAccess } from "@/app/lib/adminAccess";
import { forwardSurveyRequest } from "@/app/survey/surveyStore";
import { isSurveyTrialLimitOff, SURVEY_TRIAL_COOKIE } from "@/app/survey/types";

// 키별 호출 횟수와 창 종료 시각을 보관하는 메모리 저장소
const buckets = new Map<string, { count: number; resetAt: number }>();

// 고정 창 방식으로 호출 횟수를 세어 허용 여부를 돌려주는 함수(허용이면 true)
// ponytail: 서버 메모리 기반이라 재시작하면 초기화되고 단일 서버에서만 정확하다. 다중 서버가 되면 Redis 등으로 교체
const checkRateLimit = (key: string, limit: number, windowMs: number): boolean => {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    // 키가 5000개를 넘으면 만료된 버킷을 정리해 메모리가 무한히 늘지 않게 한다
    if (buckets.size > 5000) {
      for (const [k, b] of buckets) {
        if (b.resetAt <= now) buckets.delete(k);
      }
    }
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  if (bucket.count >= limit) {
    return false;
  }

  bucket.count += 1;
  return true;
};

// 허용된 설문 경로 목록(GET/POST 허용 메서드). 여기에 없는 경로는 모두 404
const ROUTES: { pattern: RegExp; methods: string[]; manage: boolean }[] = [
  { pattern: /^manage\/accounts$/, methods: ["GET"], manage: true },
  { pattern: /^manage\/categories$/, methods: ["GET", "POST"], manage: true },
  { pattern: /^manage\/categories\/\d+\/details$/, methods: ["GET", "POST"], manage: true },
  { pattern: /^manage\/items$/, methods: ["GET", "POST"], manage: true },
  { pattern: /^manage\/templates$/, methods: ["GET", "POST"], manage: true },
  { pattern: /^manage\/templates\/bulk-count$/, methods: ["GET"], manage: true },
  { pattern: /^manage\/ai-keys$/, methods: ["GET", "POST"], manage: true },
  // 설문통계 탭(거래처 하나 또는 전체의 분기 응답 통계)
  { pattern: /^manage\/stats$/, methods: ["GET"], manage: true },
  { pattern: /^trial$/, methods: ["GET"], manage: false },
  { pattern: /^trial\/analyze$/, methods: ["POST"], manage: false },
  { pattern: /^trial\/results$/, methods: ["POST"], manage: false },
  // thefull-m 앱 거래처 설문(로그인 없이 응답, 기기당 1회는 백엔드가 판정)
  { pattern: /^app\/accounts$/, methods: ["GET"], manage: false },
  { pattern: /^app\/survey$/, methods: ["GET"], manage: false },
  { pattern: /^app\/(submit|analyze)$/, methods: ["POST"], manage: false },
  // 보호자 문자 링크 및 앱에서 연 링크 설문
  { pattern: /^link\/survey$/, methods: ["GET"], manage: false },
  { pattern: /^link\/(analyze|regenerate|results)$/, methods: ["POST"], manage: false },
];

const errorJson = (error: string, status: number) => NextResponse.json({ error }, { status });

// 요청 IP 추출(nginx가 $remote_addr로 채우는 x-real-ip > x-forwarded-for 마지막 값 > unknown)
// x-forwarded-for 첫 값은 클라이언트가 임의로 넣을 수 있어 사용하지 않는다
const getClientIp = (request: Request) =>
  request.headers.get("x-real-ip")?.trim() ||
  request.headers.get("x-forwarded-for")?.split(",").pop()?.trim() ||
  "unknown";

// 설문 요청 통합 처리: 경로 허용 확인 → (설문관리 권한 | 체험판 제한 | 앱 제출 IP 상한) → 설문 서버(the_full_web_api)로 중계
async function handle(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const method = request.method;
  const path = ((await context.params).path ?? []).join("/");
  const route = ROUTES.find((r) => r.pattern.test(path) && r.methods.includes(method));
  if (!route) {
    return errorJson("찾을 수 없는 경로입니다.", 404);
  }
  const post = method === "POST";
  const isAnalyze = path === "trial/analyze";

  // 설문관리 경로는 S/A 권한자만 허용
  if (route.manage && !(await getSurveyManageAccess())) {
    return errorJson("설문관리 권한이 없습니다.", 403);
  }

  // AI 키 관리는 설문관리 권한 중에서도 지정된 user_id만 허용
  const isAiKey = path === "manage/ai-keys";
  if (isAiKey && !(await getSurveyAiKeyAccess())) {
    return errorJson("AI 키 관리 권한이 없습니다.", 403);
  }

  // 체험판 AI 분석: 브라우저당 1회(쿠키), IP당 하루 20회, 성공했을 때만 쿠키를 심음
  // (테스트용 SURVEY_TRIAL_LIMIT_OFF=true면 세 가지 모두 건너뜀)
  const limitOff = isSurveyTrialLimitOff();
  if (isAnalyze && !limitOff) {
    if ((await cookies()).get(SURVEY_TRIAL_COOKIE)) {
      return errorJson("이미 체험하셨습니다.", 409);
    }
    if (!checkRateLimit(`trial-analyze:${getClientIp(request)}`, 20, 24 * 60 * 60 * 1000)) {
      return errorJson("오늘 체험 가능 횟수를 초과했습니다. 내일 다시 시도해 주세요.", 429);
    }
  }

  // 앱 설문 제출(AI 호출)은 기기 식별자 조작으로 비용이 새지 않게 IP당 하루 50회까지만 허용
  // 보호자 링크 분석·결과 다시 받기(AI 호출)도 같은 IP 상한(앱과 같은 요양원에서 함께 응답해도 넉넉하도록 하나의 창으로 센다)
  if ((path === "app/submit" || path === "app/analyze" || path === "link/analyze" || path === "link/regenerate") && !checkRateLimit(`app-submit:${getClientIp(request)}`, 50, 24 * 60 * 60 * 1000)) {
    return errorJson("오늘 제출 가능 횟수를 초과했습니다. 내일 다시 시도해 주세요.", 429);
  }

  // POST 본문 읽기(설문관리는 형식 오류 400, 체험판은 빈 객체로 처리)
  let body: Record<string, unknown> | undefined;
  if (post) {
    const parsed = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (route.manage && (!parsed || typeof parsed !== "object" || Array.isArray(parsed))) {
      return errorJson("요청 형식이 올바르지 않습니다.", 400);
    }
    body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    // 등록자는 클라이언트 값 대신 항상 세션 userId
    if (route.manage) body.userId = await getSessionUserId();
  }

  // 일괄 저장 대상 건수 조회는 요양원(1)·산업체(4)·학교(5)만 허용
  // AI 키 목록 조회는 서버가 세션 user_id를 붙여 보낸다(백엔드도 한 번 더 확인)
  const query = isAiKey && !post
    ? `userId=${encodeURIComponent(await getSessionUserId())}`
    : new URL(request.url).search.replace(/^\?/, "");
  if (path === "manage/templates/bulk-count" && !["1", "4", "5"].includes(new URLSearchParams(query).get("accountType") ?? "")) {
    return errorJson("거래처 유형, 연도, 분기를 확인해 주세요.", 400);
  }

  const { status, data } = await forwardSurveyRequest(`/survey/${path}`, {
    method: post ? "POST" : "GET",
    query,
    body,
  });
  const response = NextResponse.json(data, { status });

  // 분석이 성공했을 때만 1년짜리 체험 완료 쿠키 설정
  if (isAnalyze && !limitOff && status >= 200 && status < 300) {
    response.cookies.set(SURVEY_TRIAL_COOKIE, "1", {
      httpOnly: true,
      maxAge: 60 * 60 * 24 * 365,
      path: "/",
      sameSite: "lax",
      // HTTPS로 들어온 요청일 때만 secure 적용(HTTP 운영에서 쿠키가 버려지는 것 방지)
      secure: request.headers.get("x-forwarded-proto") === "https" || new URL(request.url).protocol === "https:",
    });
  }
  return response;
}

export const GET = handle;
export const POST = handle;
