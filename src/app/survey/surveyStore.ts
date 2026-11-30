import "server-only";

import type { SurveyTrialResponse } from "./types";

// the_full_web_api 기본 호출 주소
const DEFAULT_WEB_API_BASE_URL = "http://127.0.0.1:8090";

// the_full_web_api 베이스 URL(미설정 시 로컬 기본값 사용, promotionStore와 동일한 방식)
const getApiBaseUrl = () => {
  const raw = (process.env.WEB_API_BASE_URL ?? "").trim().replace(/\/+$/, "");
  return raw || DEFAULT_WEB_API_BASE_URL;
};

// 설문 서버 호출 공통 함수: 성공이면 응답 본문, 실패면 상태코드와 {error}를 그대로 돌려준다(연결 실패는 502)
export const forwardSurveyRequest = async (
  path: string,
  init: { method: "GET" | "POST"; query?: string; body?: unknown }
): Promise<{ status: number; data: unknown }> => {
  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}${init.query ? `?${init.query}` : ""}`, {
      method: init.method,
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    return { status: 502, data: { error: "설문 서버에 연결하지 못했습니다." } };
  }

  const payload = (await response.json().catch(() => ({}))) as { error?: unknown } | null;
  if (!response.ok) {
    const message = typeof payload?.error === "string" && payload.error.trim() ? payload.error : "설문 요청 처리 중 오류가 발생했습니다.";
    return { status: response.status, data: { error: message } };
  }
  return { status: response.status, data: payload };
};

// 이번 분기 체험판 설문을 조회(survey/page.tsx 서버 컴포넌트에서 사용, 실패하면 예외)
export const getTrialSurvey = async (): Promise<SurveyTrialResponse> => {
  const { status, data } = await forwardSurveyRequest("/survey/trial", { method: "GET" });
  if (status !== 200) {
    throw new Error("체험판 설문을 조회하지 못했습니다.");
  }
  return data as SurveyTrialResponse;
};
