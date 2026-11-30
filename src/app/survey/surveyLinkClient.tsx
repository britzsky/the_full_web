"use client";

import { useEffect, useState } from "react";
import SurveyTrialClient, { getSurveyAppBridge, SurveyTrialNotice } from "./surveyTrialClient";
import { SURVEY_DEVICE_KEY, type SurveyLinkResponse } from "./types";

// 링크 설문 불러오기 상태(불러오는 중 / 열 수 없음 / 응답 가능)
type LinkState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; survey: SurveyLinkResponse; deviceId: string };

// 이 브라우저의 응답자 식별값을 읽고, 없으면 새로 만들어 저장하는 함수(저장소가 막힌 브라우저는 이번 화면에서만 사용)
const getDeviceId = () => {
  const created = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    const saved = window.localStorage.getItem(SURVEY_DEVICE_KEY);
    if (saved) return saved;
    const id = created();
    window.localStorage.setItem(SURVEY_DEVICE_KEY, id);
    return id;
  } catch {
    return created();
  }
};

// 보호자 문자 링크 설문: 링크 코드로 이번 분기 설문을 불러와 체험판과 같은 화면(링크 모드)으로 보여 주는 컴포넌트
export default function SurveyLinkClient({ code, inApp = false }: { code: string; inApp?: boolean }) {
  const [state, setState] = useState<LinkState>({ kind: "loading" });

  // 처음 들어올 때 브라우저 식별값을 정하고 설문을 조회
  useEffect(() => {
    const deviceId = inApp ? getSurveyAppBridge()?.deviceId : getDeviceId();
    if (!deviceId) {
      setState({ kind: "error", message: "앱에서 기기 정보를 확인할 수 없습니다." });
      return;
    }
    const controller = new AbortController();
    const query = new URLSearchParams({ code, deviceId });
    fetch(`/api/survey/link/survey?${query}`, { signal: controller.signal })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as Partial<SurveyLinkResponse> & { error?: string };
        if (controller.signal.aborted) return;
        if (!response.ok || !Array.isArray(data.questions)) {
          setState({ kind: "error", message: data.error || "잠시 후 다시 시도해 주세요." });
          return;
        }
        setState({ kind: "ready", survey: data as SurveyLinkResponse, deviceId });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ kind: "error", message: "잠시 후 다시 시도해 주세요." });
      });
    return () => controller.abort();
  }, [code, inApp]);

  // 설문을 불러오는 동안 표시
  if (state.kind === "loading") {
    return (
      <p className="survey-trial-loading" role="status">
        <span className="survey-trial-spinner" aria-hidden="true" />
        설문을 불러오고 있습니다…
      </p>
    );
  }

  // 잘못된 링크·조사 기간이 아닌 링크 안내
  if (state.kind === "error") {
    return (
      <SurveyTrialNotice
        tone="wait"
        eyebrow="식단 선호 설문"
        title="설문을 열 수 없습니다"
        text={state.message}
        sub={inApp ? "이전 화면에서 거래처를 다시 선택해 주세요." : "받으신 문자의 링크를 다시 확인해 주세요."}
        hideHomeLink={inApp}
      />
    );
  }

  return (
    <SurveyTrialClient
      survey={state.survey}
      initialView={state.survey.alreadyDone ? "already" : "survey"}
      link={{ code, deviceId: state.deviceId, inApp }}
    />
  );
}
