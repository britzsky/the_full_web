"use client";

import { useEffect, useRef, useState } from "react";
import { toPng } from "html-to-image";
import ActionFeedbackModal from "@/app/components/Common/ActionFeedbackModal";
import {
  SURVEY_TRIAL_COOKIE,
  type SurveyAiResult,
  type SurveyLinkAnalyzeResponse,
  type SurveyTrialAnalyzeResponse,
  type SurveyTrialQuestion,
  type SurveyTrialResponse,
  type SurveyTrialResultResponse,
} from "./types";
import { districtsOf } from "./regions";

// 화면 진행 단계(입력 → 분석 중 → 결과 → 제출 완료)
type Phase = "input" | "loading" | "result" | "done";

type Props = {
  survey: SurveyTrialResponse | null;
  initialView: "survey" | "already";
  // 테스트용 제한 해제 중이면 브라우저 체험 기록을 남기지도, 보지도 않는다
  limitOff?: boolean;
  // 링크 설문은 보호자 브라우저 또는 앱 기기 식별값을 사용하며 분석 후 저장 여부를 선택한다
  link?: { code: string; deviceId: string; inApp?: boolean };
};

const FALLBACK_ERROR = "잠시 후 다시 시도해 주세요.";

// 앱 WebView가 전달한 설문용 기기 식별값과 이미지 전달 함수
export const getSurveyAppBridge = () => {
  const bridge = (window as Window & {
    ReactNativeWebView?: { injectedObjectJson?: () => string; postMessage: (message: string) => void };
  }).ReactNativeWebView;
  try {
    const payload = JSON.parse(bridge?.injectedObjectJson?.() ?? "null") as { surveyDeviceId?: unknown } | null;
    const deviceId = payload?.surveyDeviceId;
    return bridge && typeof deviceId === "string" && deviceId && deviceId.length <= 100
      ? { deviceId, postMessage: (message: string) => bridge.postMessage(message) }
      : null;
  } catch {
    return null;
  }
};

// 모델별 분석 대기 안내에 쓰는 예상 범위(초)
const ANALYSIS_WAIT_SECONDS = new Map([
  ["gpt-4o-mini", "5~15"],
  ["gpt-4.1-mini", "5~15"],
  ["gpt-4o", "10~25"],
  ["gpt-4.1", "10~25"],
  ["gpt-5-mini", "10~30"],
  ["gpt-5", "20~45"],
  ["claude-haiku-5-5", "5~15"],
  ["claude-sonnet-5-5", "10~30"],
  ["claude-opus-5-5", "15~40"],
]);

// 날짜가 붙은 GPT 모델명도 같은 모델의 예상 범위를 사용한다
const analysisWaitText = (model?: string) => {
  const name = model?.trim().toLowerCase().replace(/-\d{4}-\d{2}-\d{2}$/, "") ?? "";
  const seconds = ANALYSIS_WAIT_SECONDS.get(name);
  return seconds ? `약 ${seconds}초 예상` : "약 5~45초 예상";
};

// 이미지 아래쪽 흰 줄을 잘라 내고 위쪽 여백(padding)만큼만 남기는 함수(결과 이미지 저장용)
// 화면을 본뜬 이미지는 실제 화면보다 조금 길게 그려질 수 있어, 높이를 미리 정하지 않고 그린 뒤 잘라 낸다
const trimBottom = (dataUrl: string, padding: number) =>
  new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, img.width, img.height);
      // 아래에서 위로 올라가며 흰색이 아닌 점이 있는 첫 줄을 찾는다(좌우 끝 몇 점은 테두리 자국이라 보지 않음)
      let last = img.height - 1;
      for (; last > 0; last--) {
        let blank = true;
        for (let x = 8; x < img.width - 8 && blank; x += 2) {
          const i = (last * img.width + x) * 4;
          if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) blank = false;
        }
        if (!blank) break;
      }
      const height = Math.min(img.height, last + 1 + Math.round(padding));
      const out = document.createElement("canvas");
      out.width = img.width;
      out.height = height;
      out.getContext("2d")?.drawImage(canvas, 0, 0);
      resolve(out.toDataURL("image/png"));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });

// 추천 메뉴 종류별 색(로고 3색): 국·찌개 파랑, 부찬 주황, 그 외(주찬) 초록
const menuTone = (type?: string) => (type?.includes("국") || type?.includes("찌개") ? "blue" : type?.includes("부찬") ? "orange" : "green");

// 글자 배열만 골라 내는 함수(AI 결과가 형식을 조금 어겨도 화면이 깨지지 않게)
const textList = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "") : []);

// 여러 개 선택 문항에서 다른 보기와 함께 고를 수 없는 보기인지(해당 없음·없음·모름, 띄어쓰기 무시)
const isNoneOption = (name: string) => /^(해당)?없음$|^(잘)?모름$/.test(name.replace(/\s/g, ""));

// 척도 보기 이름을 숫자와 설명으로 나누는 함수("4 좋다" → 4, 좋다)
// 숫자로 시작하지 않는 보기(거의 안 마심 등 양·빈도 척도)는 점수처럼 보이지 않게 숫자 없이 글자만 쓴다
const splitScaleLabel = (name: string) => {
  const parts = /^(\d+)\s*(.*)$/.exec(name.trim());
  return parts ? { no: parts[1], text: parts[2] } : { no: null, text: name };
};

// 대분류 묶음 하나(제목이 없으면 대분류 없이 이어지는 문항들)
type QuestionGroup = { title: string | null; no: number | null; items: { q: SurveyTrialQuestion; no: string }[] };

// 문항을 대분류 묶음으로 나누고 번호를 정하는 함수
// 대분류가 바뀌는 곳에서 새 묶음을 시작하고, 번호는 질의서처럼 "1-1", 대분류가 없는 문항은 전체 순번을 쓴다.
const groupQuestions = (questions: SurveyTrialQuestion[]) => {
  const groups: QuestionGroup[] = [];
  let section = 0;
  questions.forEach((q, index) => {
    const name = q.sectionName?.trim() || null;
    let group = groups[groups.length - 1];
    if (!group || group.title !== name) {
      group = { title: name, no: name ? ++section : null, items: [] };
      groups.push(group);
    }
    group.items.push({ q, no: name ? `${group.no}-${group.items.length + 1}` : String(index + 1) });
  });
  return groups;
};

type NoticeProps = {
  tone: "wait" | "done";
  title: string;
  text: string;
  sub?: string;
  // 카드 위 작은 제목(체험판 / 보호자 설문)
  eyebrow?: string;
  hideHomeLink?: boolean;
};

// 안내 카드(준비 중·이미 체험·제출 완료)에 쓰는 공통 표시 영역
export function SurveyTrialNotice({ tone, title, text, sub, eyebrow = "식단 선호 설문 체험판", hideHomeLink = false }: NoticeProps) {
  return (
    <section className="survey-trial-notice">
      {/* 상태 아이콘 */}
      <span className={`survey-trial-notice-icon is-${tone}`} aria-hidden="true">
        {tone === "done" ? (
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.2 4.2L19 7" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="12" cy="12" r="8.5" />
            <path d="M12 7.5V12l3 2" />
          </svg>
        )}
      </span>
      <span className="survey-trial-eyebrow">{eyebrow}</span>
      <h1 className="survey-trial-notice-title">{title}</h1>
      <p className="survey-trial-notice-text">{text}</p>
      {sub && <p className="survey-trial-notice-sub">{sub}</p>}
      {!hideHomeLink && <a className="survey-trial-link" href="/">홈으로 돌아가기</a>}
    </section>
  );
}

// 체험판 설문 화면: 문항 답변, AI 분석 결과 표시, 결과 저장을 처리하는 클라이언트 컴포넌트
export default function SurveyTrialClient({ survey, initialView, limitOff = false, link }: Props) {
  // 이미 체험한 브라우저인지 여부(서버 쿠키 또는 localStorage)
  const [alreadyDone, setAlreadyDone] = useState(initialView === "already");
  // 현재 진행 단계
  const [phase, setPhase] = useState<Phase>("input");
  // 문항별 선택한 보기 목록(itemKey → categoryDetailKey 목록, 하나 선택 문항은 1개)
  const [answers, setAnswers] = useState<Record<number, number[]>>({});
  // 직접 입력 보기에 적은 글("문항키:보기키" → 입력 글)
  // 같은 분류(예/아니오 등)를 여러 문항이 함께 써도 보기 키가 같으므로 문항 키까지 붙여 문항마다 따로 둔다
  const [inputs, setInputs] = useState<Record<string, string>>({});
  // 결과보기로 누락 여부를 확인한 뒤부터 비어 있는 문항과 입력칸을 표시한다
  const [showMissing, setShowMissing] = useState(false);
  // 지역 문항에서 펼쳐 둔 선택 목록(시/도 또는 시군구, 닫혀 있으면 null)
  const [regionOpen, setRegionOpen] = useState<{ itemKey: number; kind: "province" | "district" } | null>(null);
  const inputKey = (itemKey: number, categoryDetailKey: number) => `${itemKey}:${categoryDetailKey}`;
  // 분석 결과와 저장용 분석 ID
  const [analysisId, setAnalysisId] = useState("");
  const [aiResult, setAiResult] = useState<SurveyAiResult | null>(null);
  // 결과 저장 요청 진행 여부
  const [saving, setSaving] = useState(false);
  // 보호자 링크: 남은 결과 다시 받기 횟수, 다시 받는 중 여부, 결과 저장 완료 여부
  const [retriesLeft, setRetriesLeft] = useState(0);
  const [regenerating, setRegenerating] = useState(false);
  const [linkSaved, setLinkSaved] = useState(false);
  // 결과 이미지 만드는 중 여부와 이미지로 담을 결과 영역
  const [imageSaving, setImageSaving] = useState(false);
  const resultRef = useRef<HTMLElement | null>(null);
  // 오류 알림 모달 메시지(빈 문자열이면 닫힘)
  const [errorMessage, setErrorMessage] = useState("");

  // 처음 진입 시 localStorage 기록이 있으면 이미 체험 화면으로 전환
  useEffect(() => {
    if (limitOff || link) return;
    try {
      if (window.localStorage.getItem(SURVEY_TRIAL_COOKIE)) {
        setAlreadyDone(true);
      }
    } catch {
      // 저장소 접근이 막힌 브라우저는 서버 쿠키 판정만 사용
    }
  }, [limitOff]);

  const questions = survey?.questions ?? [];
  // 대분류 묶음과 문항 번호(1-1 형식)
  const questionGroups = groupQuestions(questions);
  // 문항에서 고른 보기 목록
  const picked = (q: SurveyTrialQuestion) => answers[q.itemKey] ?? [];
  // 문항에 답했는지 여부(보기를 1개 이상 골랐는지)
  const isAnswered = (q: SurveyTrialQuestion) => picked(q).length > 0;
  const isInputBlank = (itemKey: number, optionKey: number) => !(inputs[inputKey(itemKey, optionKey)] ?? "").trim();
  // 고른 보기 중 채워야 할 칸을 비워 둔 것이 있는지 여부
  // 직접 입력 보기는 입력 글, 지역 문항은 시군구가 있는 시/도를 골랐을 때 시군구 선택이 필요하다
  const hasEmptyInput = (q: SurveyTrialQuestion) =>
    q.options.some((o) => {
      if (!picked(q).includes(o.categoryDetailKey)) return false;
      const needs = q.answerType === "REGION" ? districtsOf(o.detailName).length > 0 : o.inputYn === "Y";
      return needs && isInputBlank(q.itemKey, o.categoryDetailKey);
    });
  const missingQuestions = questions.filter((q) => !isAnswered(q) || hasEmptyInput(q));
  const waitText = analysisWaitText(survey?.aiModel);
  // 보기 선택 가능 여부(입력 단계에서만 가능)
  const inputLocked = phase !== "input";

  // 보기 선택을 상태에 반영하는 함수(여러 개 선택 문항은 누를 때마다 넣고 빼며, 최대 개수를 넘기면 무시)
  const handleSelect = (q: SurveyTrialQuestion, categoryDetailKey: number) => {
    setAnswers((prev) => {
      const current = prev[q.itemKey] ?? [];
      if (q.answerType !== "MULTI") {
        return { ...prev, [q.itemKey]: [categoryDetailKey] };
      }
      if (current.includes(categoryDetailKey)) {
        return { ...prev, [q.itemKey]: current.filter((key) => key !== categoryDetailKey) };
      }
      // 해당 없음·없음·모름 보기는 혼자만 고를 수 있다(고르면 나머지 해제, 다른 보기를 고르면 이 보기 해제)
      const isNone = (key: number) => isNoneOption(q.options.find((o) => o.categoryDetailKey === key)?.detailName ?? "");
      if (isNone(categoryDetailKey)) {
        return { ...prev, [q.itemKey]: [categoryDetailKey] };
      }
      const kept = current.filter((key) => !isNone(key));
      if (q.maxSelect && kept.length >= q.maxSelect) {
        return prev;
      }
      return { ...prev, [q.itemKey]: [...kept, categoryDetailKey] };
    });
  };

  // 선택한 답변을 서버에 보내 AI 분석 결과를 받는 함수
  const handleAnalyze = async () => {
    if (phase !== "input" || questions.length === 0) return;
    const firstMissing = missingQuestions[0];
    if (firstMissing) {
      setShowMissing(true);
      setRegionOpen(firstMissing.answerType === "REGION"
        ? { itemKey: firstMissing.itemKey, kind: isAnswered(firstMissing) ? "district" : "province" }
        : null);
      // 누락 표시가 그려진 뒤 첫 문항 또는 그 안의 누락된 입력칸으로 이동한다
      requestAnimationFrame(() => {
        const question = document.getElementById(`survey-question-${firstMissing.itemKey}`);
        const field = question?.querySelector<HTMLElement>('[aria-invalid="true"]');
        const target = field ?? question;
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({
          block: field ? "center" : "start",
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        });
      });
      return;
    }
    setShowMissing(false);
    setPhase("loading");
    try {
      const analysisPath = link ? (link.inApp ? "app" : "link") : "trial";
      const response = await fetch(`/api/survey/${analysisPath}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // 고른 보기마다 1건씩 보낸다(여러 개 선택 문항은 같은 itemKey로 여러 건, 직접 입력 보기는 입력 글 포함)
        body: JSON.stringify({
          ...(link ? { code: link.code, deviceId: link.deviceId } : {}),
          selections: questions.flatMap((q) =>
            picked(q).map((categoryDetailKey) => ({
              itemKey: q.itemKey,
              categoryDetailKey,
              // 직접 입력 보기는 입력 글, 지역 문항은 고른 시군구
              inputText:
                q.answerType === "REGION" || q.options.some((o) => o.categoryDetailKey === categoryDetailKey && o.inputYn === "Y")
                  ? (inputs[inputKey(q.itemKey, categoryDetailKey)] ?? "").trim() || undefined
                  : undefined,
            }))
          ),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as Partial<SurveyTrialAnalyzeResponse & SurveyLinkAnalyzeResponse> & {
        error?: string;
      };

      if (response.status === 409) {
        setAlreadyDone(true);
        return;
      }
      // 링크 설문은 결과를 보고 다시 받거나 저장하므로 분석 ID와 남은 다시 받기 횟수를 함께 둔다
      if (link) {
        if (!response.ok || !data.analysisId || !data.aiResult) {
          setErrorMessage(data.error || FALLBACK_ERROR);
          setPhase("input");
          return;
        }
        setAnalysisId(data.analysisId);
        setAiResult(data.aiResult);
        setRetriesLeft(data.retriesLeft ?? 0);
        setPhase("result");
        return;
      }
      if (!response.ok || !data.analysisId || !data.aiResult) {
        setErrorMessage(data.error || FALLBACK_ERROR);
        setPhase("input");
        return;
      }

      try {
        if (!limitOff) window.localStorage.setItem(SURVEY_TRIAL_COOKIE, "1");
      } catch {
        // 저장소 접근이 막힌 브라우저는 서버 쿠키만 사용
      }
      setAnalysisId(data.analysisId);
      setAiResult(data.aiResult);
      setPhase("result");
    } catch {
      setErrorMessage(FALLBACK_ERROR);
      setPhase("input");
    }
  };

  // 보호자 링크: 같은 답변으로 AI 결과를 다시 받는 함수(서버가 3번까지만 허용)
  const handleRegenerate = async () => {
    if (!link || regenerating || saving || linkSaved || retriesLeft <= 0) return;
    setRegenerating(true);
    try {
      const response = await fetch("/api/survey/link/regenerate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ analysisId }),
      });
      const data = (await response.json().catch(() => ({}))) as Partial<SurveyLinkAnalyzeResponse> & { error?: string };
      if (!response.ok || !data.aiResult) {
        // 횟수를 다 썼으면(409) 버튼을 막는다
        if (response.status === 409) setRetriesLeft(0);
        setErrorMessage(data.error || FALLBACK_ERROR);
        return;
      }
      setAiResult(data.aiResult);
      setRetriesLeft(data.retriesLeft ?? 0);
      resultRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    } catch {
      setErrorMessage(FALLBACK_ERROR);
    } finally {
      setRegenerating(false);
    }
  };

  // 결과 영역을 이미지(PNG)로 만들어 휴대폰은 공유 창(사진 저장), 컴퓨터는 바로 내려받기로 저장하는 함수
  // 이미지에는 이미지 저장 버튼과 아래 버튼 영역(data-capture-skip)을 빼고 담는다
  const handleSaveImage = async () => {
    const node = resultRef.current;
    if (!node || imageSaving) return;
    setImageSaving(true);
    try {
      // 이미지에는 카드 테두리 없이 흰 바탕만 쓰고, 버튼을 뺀 만큼 남는 아래 빈 줄은 trimBottom이 잘라 낸다
      const options = {
        pixelRatio: 2,
        backgroundColor: "#ffffff",
        style: { border: "0", borderRadius: "0", margin: "0" },
        filter: (el: HTMLElement) => el.dataset?.captureSkip === undefined,
      };
      // 글꼴을 담다가 실패하면 글꼴 없이 한 번 더 만든다
      const rawUrl = await toPng(node, options).catch(() => toPng(node, { ...options, skipFonts: true }));
      const dataUrl = await trimBottom(rawUrl, parseFloat(window.getComputedStyle(node).paddingTop) * 2);
      const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10).replace(/-/g, "");
      const fileName = `더채움_식단분석_${today}.png`;
      if (link?.inApp) {
        const bridge = getSurveyAppBridge();
        if (!bridge) throw new Error("앱 공유 기능을 사용할 수 없습니다.");
        bridge.postMessage(JSON.stringify({ type: "survey-image", dataUrl, fileName }));
        return;
      }
      const file = new File([await (await fetch(dataUrl)).blob()], fileName, { type: "image/png" });
      if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: "식단 분석 결과" });
          return;
        } catch (e) {
          // 공유 창을 닫은 경우는 그대로 끝, 그 밖의 실패는 내려받기로 넘어간다
          if (e instanceof Error && e.name === "AbortError") return;
        }
      }
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = fileName;
      a.click();
    } catch {
      setErrorMessage("이미지를 만들지 못했습니다. 화면을 캡처해 저장해 주세요.");
    } finally {
      setImageSaving(false);
    }
  };

  // 분석 결과를 저장하는 함수(보호자 링크는 저장 뒤에도 결과 화면을 그대로 두고 저장 완료만 표시)
  const handleSave = async () => {
    if (saving || regenerating || !analysisId) return;
    setSaving(true);
    try {
      const response = await fetch(link ? "/api/survey/link/results" : "/api/survey/trial/results", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ analysisId }),
      });
      const data = (await response.json().catch(() => ({}))) as Partial<SurveyTrialResultResponse> & { error?: string };

      if (link) {
        if (response.ok) {
          setLinkSaved(true);
        } else {
          // 이미 저장했거나 이미 응답한 브라우저(409)면 더 저장할 수 없으므로 저장 버튼을 닫는다
          if (response.status === 409) setLinkSaved(true);
          setErrorMessage(data.error || FALLBACK_ERROR);
        }
        return;
      }
      if (response.status === 409) {
        setPhase("done");
      } else if (response.status === 404) {
        setErrorMessage("결과 보관 시간이 지났습니다.");
      } else if (!response.ok) {
        setErrorMessage(data.error || FALLBACK_ERROR);
      } else {
        setPhase("done");
      }
    } catch {
      setErrorMessage(FALLBACK_ERROR);
    } finally {
      setSaving(false);
    }
  };

  // 오류 알림 모달 (공통 컴포넌트)
  const errorModal = (
    <ActionFeedbackModal open={errorMessage !== ""} tone="error" message={errorMessage} onConfirm={() => setErrorMessage("")} />
  );

  // 이미 체험한 브라우저 안내 화면
  if (alreadyDone) {
    return (
      link ? (
        <SurveyTrialNotice
          tone="done"
          eyebrow="식단 선호 설문"
          title="이미 응답하셨습니다"
          text="이 설문은 한 번만 응답할 수 있습니다. 참여해 주셔서 감사합니다."
          hideHomeLink={link.inApp}
        />
      ) : (
        <SurveyTrialNotice
          tone="done"
          title="이미 체험하셨습니다"
          text="체험은 브라우저당 1회만 가능합니다."
          sub="실제 설문은 더채움 앱에서 진행됩니다."
        />
      )
    );
  }

  // 제출 완료 안내 화면
  if (phase === "done") {
    return (
      <SurveyTrialNotice
        tone="done"
        title="제출되었습니다. 감사합니다"
        text="소중한 응답은 식단 구성에 참고하겠습니다."
        sub="실제 설문은 더채움 앱에서 진행됩니다."
      />
    );
  }

  // 문항 하나(번호·질문·응답 영역·직접 입력칸)를 그리는 함수
  const renderQuestion = (q: SurveyTrialQuestion, no: string) => {
    const multi = q.answerType === "MULTI";
    const questionId = `survey-question-${q.itemKey}`;
    const errorId = `${questionId}-error`;
    const missing = showMissing && (!isAnswered(q) || hasEmptyInput(q));
    // 최대 개수까지 고른 여러 개 선택 문항이면 고르지 않은 보기는 막는다
    const full = multi && !!q.maxSelect && picked(q).length >= q.maxSelect;
    // 고른 직접 입력 보기(입력칸을 보기 아래에 연다, 지역 문항은 시군구 선택 상자로 대신함)
    const inputOptions =
      q.answerType === "REGION" ? [] : q.options.filter((o) => o.inputYn === "Y" && picked(q).includes(o.categoryDetailKey));
    const selectionMessage = q.answerType === "REGION" ? "시/도를 선택해 주세요." : "답변을 선택해 주세요.";
    const inputMessage = q.answerType === "REGION" ? "시·군·구를 선택해 주세요." : "직접 입력란을 채워 주세요.";
    return (
      <fieldset
        key={q.itemKey}
        id={questionId}
        className="survey-trial-question"
        disabled={inputLocked}
        tabIndex={-1}
        aria-invalid={missing || undefined}
        aria-describedby={missing ? errorId : undefined}
      >
        <legend className="survey-trial-question-title">
          <span className="survey-trial-question-no">{no}</span>
          <span>
            {q.itemContent}
            {/* 여러 개 선택 문항 안내(최대 개수가 있으면 함께 표시) */}
            {multi && <span className="survey-trial-question-tag">{q.maxSelect ? `최대 ${q.maxSelect}개` : "여러 개 선택"}</span>}
          </span>
        </legend>
        {q.answerType === "SCALE" ? (
          /* 척도 문항: 동그라미를 선으로 이은 가로 척도(고른 보기까지 선과 테두리를 칠한다), 라벨은 동그라미 아래 */
          <div className="survey-trial-scale" style={{ gridTemplateColumns: `repeat(${q.options.length}, minmax(0, 1fr))` }}>
            {q.options.map((option, index) => {
              const selected = picked(q).includes(option.categoryDetailKey);
              const selectedIndex = q.options.findIndex((o) => picked(q).includes(o.categoryDetailKey));
              const label = splitScaleLabel(option.detailName);
              return (
                <label
                  key={option.categoryDetailKey}
                  className={[
                    "survey-trial-scale-option",
                    index <= selectedIndex ? "is-passed" : "",
                    selected ? "is-selected" : "",
                  ].filter(Boolean).join(" ")}
                >
                  <input
                    type="radio"
                    name={`survey-item-${q.itemKey}`}
                    checked={selected}
                    disabled={inputLocked}
                    aria-label={option.detailName}
                    onChange={() => handleSelect(q, option.categoryDetailKey)}
                  />
                  {/* 동그라미: 숫자 척도면 숫자, 숫자 없는 척도(거의 안 마심 등)는 고를 때 가운데 점 */}
                  <span className="survey-trial-scale-dot" aria-hidden="true">{label.no}</span>
                  {label.text && <span className="survey-trial-scale-text">{label.text}</span>}
                </label>
              );
            })}
          </div>
        ) : q.answerType === "REGION" ? (
          renderRegion(q, missing, errorId)
        ) : (
          /* 보기 칩 영역: 글자 길이만큼의 칩이 줄을 바꿔 가며 이어진다(하나 선택은 동그라미, 여러 개 선택은 네모 표시) */
          <div className="survey-trial-options">
            {q.options.map((option) => {
              const selected = picked(q).includes(option.categoryDetailKey);
              const blocked = full && !selected;
              return (
                <label
                  key={option.categoryDetailKey}
                  className={["survey-trial-option", multi ? "is-multi" : "", selected ? "is-selected" : "", blocked ? "is-blocked" : ""]
                    .filter(Boolean)
                    .join(" ")}
                >
                  <input
                    type={multi ? "checkbox" : "radio"}
                    name={`survey-item-${q.itemKey}`}
                    checked={selected}
                    disabled={inputLocked || blocked}
                    onChange={() => handleSelect(q, option.categoryDetailKey)}
                  />
                  <span className="survey-trial-option-mark" aria-hidden="true" />
                  <span className="survey-trial-option-label">{option.detailName}</span>
                </label>
              );
            })}
          </div>
        )}
        {/* 고른 직접 입력 보기의 글 입력칸 영역 */}
        {inputOptions.map((option) => (
          <input
            key={option.categoryDetailKey}
            type="text"
            className="survey-trial-input"
            aria-label={`${option.detailName} 직접 입력`}
            aria-invalid={(missing && isInputBlank(q.itemKey, option.categoryDetailKey)) || undefined}
            aria-describedby={missing && isInputBlank(q.itemKey, option.categoryDetailKey) ? errorId : undefined}
            placeholder="내용을 입력해 주세요."
            maxLength={100}
            disabled={inputLocked}
            value={inputs[inputKey(q.itemKey, option.categoryDetailKey)] ?? ""}
            onChange={(e) => setInputs((prev) => ({ ...prev, [inputKey(q.itemKey, option.categoryDetailKey)]: e.target.value }))}
          />
        ))}
        {missing && (
          <p id={errorId} className="survey-trial-question-error">
            {isAnswered(q) ? inputMessage : selectionMessage}
          </p>
        )}
      </fieldset>
    );
  };

  // 지역 문항: 시/도 칸 + 시군구 칸, 칸을 누르면 그 아래에 고를 목록이 칩 격자로 펼쳐진다
  // 시/도를 고르면 시군구 목록으로 바로 넘어가고, 시군구는 입력 글 자리에 담는다
  const renderRegion = (q: SurveyTrialQuestion, missing: boolean, errorId: string) => {
    const provinceKey = picked(q)[0];
    const province = q.options.find((o) => o.categoryDetailKey === provinceKey);
    const districts = province ? districtsOf(province.detailName) : [];
    const district = provinceKey !== undefined ? inputs[inputKey(q.itemKey, provinceKey)] ?? "" : "";
    const open = regionOpen?.itemKey === q.itemKey ? regionOpen.kind : null;
    const districtDisabled = inputLocked || !province || districts.length === 0;

    // 시/도를 고르는 함수(바꾸면 고른 시군구는 비우고, 시군구가 있으면 시군구 목록을 이어서 연다)
    const chooseProvince = (key: number, name: string) => {
      if (provinceKey !== undefined && provinceKey !== key) {
        setInputs((prev) => ({ ...prev, [inputKey(q.itemKey, provinceKey)]: "" }));
      }
      handleSelect(q, key);
      setRegionOpen(districtsOf(name).length > 0 ? { itemKey: q.itemKey, kind: "district" } : null);
    };

    // 시군구를 고르고 목록을 닫는 함수
    const chooseDistrict = (name: string) => {
      if (provinceKey === undefined) return;
      setInputs((prev) => ({ ...prev, [inputKey(q.itemKey, provinceKey)]: name }));
      setRegionOpen(null);
    };

    // 칸을 누르면 그 목록을 열고, 열려 있으면 닫는다
    const toggle = (kind: "province" | "district") =>
      setRegionOpen(open === kind ? null : { itemKey: q.itemKey, kind });

    const items =
      open === "province"
        ? q.options.map((o) => ({ key: String(o.categoryDetailKey), label: o.detailName, selected: o.categoryDetailKey === provinceKey, pick: () => chooseProvince(o.categoryDetailKey, o.detailName) }))
        : open === "district"
          ? districts.map((name) => ({ key: name, label: name, selected: name === district, pick: () => chooseDistrict(name) }))
          : [];

    return (
      <>
        <div className="survey-trial-region">
          <button
            type="button"
            className={["survey-trial-region-field", province ? "is-filled" : "", open === "province" ? "is-open" : ""].filter(Boolean).join(" ")}
            aria-expanded={open === "province"}
            aria-invalid={(missing && !province) || undefined}
            aria-describedby={missing && !province ? errorId : undefined}
            disabled={inputLocked}
            onClick={() => toggle("province")}
          >
            <span className="survey-trial-region-label">시/도</span>
            <span className="survey-trial-region-value">{province ? province.detailName : "선택"}</span>
          </button>
          <button
            type="button"
            className={["survey-trial-region-field", district ? "is-filled" : "", open === "district" ? "is-open" : ""].filter(Boolean).join(" ")}
            aria-expanded={open === "district"}
            aria-invalid={(missing && !districtDisabled) || undefined}
            aria-describedby={missing && !districtDisabled ? errorId : undefined}
            disabled={districtDisabled}
            onClick={() => toggle("district")}
          >
            <span className="survey-trial-region-label">시·군·구</span>
            <span className="survey-trial-region-value">{district || (province && districts.length === 0 ? "없음" : "선택")}</span>
          </button>
        </div>
        {/* 펼친 선택 목록: 시/도 또는 시군구 칩 격자(ESC로 닫기) */}
        {open && (
          <div
            className="survey-trial-region-panel"
            role="listbox"
            aria-label={open === "province" ? "시/도 목록" : "시·군·구 목록"}
            onKeyDown={(e) => e.key === "Escape" && setRegionOpen(null)}
          >
            {items.map((item) => (
              <button
                key={item.key}
                type="button"
                role="option"
                aria-selected={item.selected}
                className={item.selected ? "survey-trial-region-item is-selected" : "survey-trial-region-item"}
                onClick={item.pick}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </>
    );
  };

  // 응답한 문항 수(진행 표시용)
  const answeredCount = questions.length - missingQuestions.length;
  const progressPercent = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  return (
    <>
      {/* 상단 소개 카드 영역 */}
      <header className="survey-trial-hero">
        <span className="survey-trial-eyebrow">{link ? "AI 식단 선호 설문" : "AI 식단 선호 설문 · 체험판"}</span>
        <h1 className="survey-trial-title">어떤 식단을 좋아하시나요?</h1>
        <p className="survey-trial-desc">
          질문에 답하시면 AI가 식단 선호를 분석해 드립니다.
        </p>
        <ul className="survey-trial-meta">
          <li>문항 {questions.length}개</li>
          <li>약 5분</li>
          <li>{link ? "1회 응답" : "1회 체험"}</li>
        </ul>
      </header>

      {/* 응답 진행률 영역 */}
      {phase === "input" || phase === "loading" ? (
        <div className="survey-trial-progress" aria-label={`${questions.length}문항 중 ${answeredCount}문항 응답`}>
          <div className="survey-trial-progress-bar">
            <span style={{ width: `${progressPercent}%` }} />
          </div>
          <span className="survey-trial-progress-text">
            {answeredCount} / {questions.length}
          </span>
        </div>
      ) : null}

      {/* 문항 목록 영역: 대분류마다 한 장의 카드로 묶고, 카드 안 문항은 구분선으로 잇는다 */}
      <div className="survey-trial-questions">
        {questionGroups.map((group) => (
          <section key={group.items[0].q.itemKey} className="survey-trial-section" aria-label={group.title ?? undefined}>
            {/* 대분류 머리말: 번호·제목·이 묶음에서 답한 문항 수 */}
            {group.title && (
              <header className="survey-trial-section-head">
                <span className="survey-trial-section-no">{group.no}</span>
                <h2 className="survey-trial-section-title">{group.title}</h2>
                <span className="survey-trial-section-count">
                  {group.items.filter(({ q }) => isAnswered(q) && !hasEmptyInput(q)).length}/{group.items.length}
                </span>
              </header>
            )}
            {group.items.map(({ q, no }) => renderQuestion(q, no))}
          </section>
        ))}
      </div>

      {/* 결과보기 버튼 영역 (입력/분석 중 단계, 화면 아래 고정) */}
      {(phase === "input" || phase === "loading") && (
        <div className="survey-trial-actions">
          {phase === "loading" ? (
            <p className="survey-trial-loading" role="status">
              <span className="survey-trial-spinner" aria-hidden="true" />
              <span>AI가 결과를 분석하고 있습니다… <strong>{waitText}</strong></span>
            </p>
          ) : (
            showMissing && missingQuestions.length > 0 && (
              <p className="survey-trial-question-error survey-trial-missing-hint" role="status">
                응답이 필요한 문항이 {missingQuestions.length}개 있습니다.
              </p>
            )
          )}
          <button
            type="button"
            className="survey-trial-button"
            disabled={questions.length === 0 || phase === "loading"}
            onClick={handleAnalyze}
          >
            결과보기
          </button>
        </div>
      )}

      {/* AI 분석 결과 영역(로고 3색: 요약·조리 요령 초록, 국·찌개 파랑, 부찬·다시 받기 주황) */}
      {phase === "result" && aiResult && (
        <section
          ref={resultRef}
          className={regenerating ? "survey-trial-result is-busy" : "survey-trial-result"}
          aria-busy={regenerating}
        >
          {/* 결과 머리: 왼쪽 제목·이미지로 저장 버튼, 오른쪽 위 캐릭터(아래 요약 말풍선으로 결과를 알려 줌) */}
          <div className="survey-trial-result-head">
            <div className="survey-trial-result-intro">
              <span className="survey-trial-eyebrow">AI 분석 결과</span>
              <h2 className="survey-trial-result-title">이런 식단을 좋아하실 것 같아요</h2>
              <button
                type="button"
                className="survey-trial-image-btn"
                data-capture-skip=""
                disabled={imageSaving || regenerating}
                onClick={handleSaveImage}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
                </svg>
                {imageSaving ? "만드는 중…" : "이미지로 저장"}
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- 이미지 저장(html-to-image)에 그대로 담기도록 일반 img 사용 */}
            <img className="survey-trial-mascot" src="/images/survey/mascot.png" alt="" width={240} height={301} />
          </div>

          {/* 요약 말풍선: 캐릭터가 알려 주는 식단 방향·좋아하시는 음식·피할 음식·주의점(줄바꿈마다 한 문단) */}
          {typeof aiResult.summary === "string" && aiResult.summary.trim() && (
            <div className="survey-trial-summary">
              {aiResult.summary.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
          )}

          {/* 추천 메뉴: 번호(종류별 색) + 메뉴명 + 종류 + 추천 이유 */}
          {Array.isArray(aiResult.recommendedMenus) && aiResult.recommendedMenus.length > 0 && (
            <div className="survey-trial-block">
              <h3 className="survey-trial-block-title">추천 메뉴</h3>
              <ol className="survey-trial-menu-list">
                {aiResult.recommendedMenus.map((m, i) => (
                  <li key={i} className={`survey-trial-menu is-${menuTone(m.type)}`}>
                    <span className="survey-trial-menu-no">{i + 1}</span>
                    <div className="survey-trial-menu-body">
                      <div className="survey-trial-menu-top">
                        {typeof m.menu === "string" && m.menu && <strong className="survey-trial-card-title">{m.menu}</strong>}
                        {typeof m.type === "string" && m.type && <span className="survey-trial-menu-type">{m.type}</span>}
                      </div>
                      {typeof m.reason === "string" && m.reason && <p className="survey-trial-reason">{m.reason}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* 조리 요령: 초록 체크 목록 */}
          {textList(aiResult.cookingTips).length > 0 && (
            <div className="survey-trial-block is-green">
              <h3 className="survey-trial-block-title">이렇게 조리하면 좋아요</h3>
              <ul className="survey-trial-tips">
                {textList(aiResult.cookingTips).map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </div>
          )}

          {/* 버튼 영역: 링크 설문은 왼쪽 결과 다시 받기(주황) / 오른쪽 결과 저장하기(초록), 저장 뒤에는 완료 안내 */}
          {link ? (
            linkSaved ? (
              <p className="survey-trial-saved" role="status" data-capture-skip="">
                결과가 저장되었습니다. 참여해 주셔서 감사합니다.
              </p>
            ) : (
              <div className="survey-trial-result-actions" data-capture-skip="">
                <button
                  type="button"
                  className="survey-trial-button is-retry"
                  disabled={regenerating || saving || retriesLeft <= 0}
                  onClick={handleRegenerate}
                >
                  {regenerating ? "다시 분석 중…" : "결과 다시 받기"}
                  <small>{regenerating ? waitText : retriesLeft > 0 ? `남은 횟수 ${retriesLeft}번` : "모두 사용했어요"}</small>
                </button>
                <button type="button" className="survey-trial-button" disabled={saving || regenerating} onClick={handleSave}>
                  {saving ? "저장 중…" : "결과 저장하기"}
                </button>
              </div>
            )
          ) : (
            <div className="survey-trial-actions" data-capture-skip="">
              <button type="button" className="survey-trial-button" disabled={saving} onClick={handleSave}>
                {saving ? "저장 중…" : "결과저장"}
              </button>
            </div>
          )}
        </section>
      )}

      {errorModal}
    </>
  );
}
