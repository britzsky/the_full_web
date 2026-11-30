"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ActionConfirmModal from "@/app/components/Common/ActionConfirmModal";
import ActionFeedbackModal from "@/app/components/Common/ActionFeedbackModal";
import TheFullLogo from "@/app/components/Common/TheFullLogo";
import type {
  SurveyAccount,
  SurveyAccountsResponse,
  SurveyAiProvider,
  SurveyAiKeysResponse,
  SurveyBulkCountResponse,
  SurveyCategoriesResponse,
  SurveyCategory,
  SurveyCategoryDetail,
  SurveyCategoryDetailsResponse,
  SurveyItem,
  SurveyItemsResponse,
  SurveyStatsQuestion,
  SurveyStatsResponse,
  SurveyTemplateResponse,
  SurveyTemplateSaveResponse,
} from "@/app/survey/types";
import { toSurveyLinkCode } from "@/app/survey/types";
import { createSurveyStatsWorkbook, percentOf, type SurveyStatsGroup } from "./surveyStatsWorkbook";

// 설문 관리 화면에서 Next 설문 관리 API를 호출하는 공통 fetch 함수(오류 응답은 한글 메시지로 던진다)
async function surveyManageFetch<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/survey/manage/${path}`, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data?.error === "string" && data.error ? data.error : "요청을 처리하지 못했습니다.");
  }
  return data as T;
}

// 마스터 모달 표 한 줄(key가 없으면 아직 저장되지 않은 신규 행)
// sectionName·answerType·maxSelect는 항목 표, inputYn은 카테고리 표에서만 쓴다(maxSelect는 입력칸 글자 그대로, 빈 값은 제한 없음)
type MasterRow = { key?: number; name: string; useYn: string; sectionName?: string; answerType?: string; maxSelect?: string; inputYn?: string };

// 템플릿 표 한 행: 항목 1개 + 분류 1개(빈 문자열은 미선택)
// 설문 보기는 그 분류에서 카테고리 관리 사용여부가 Y인 카테고리 전체다(/survey/trial이 열 때마다 최신 목록으로 펼침).
type TemplateRow = { rowId: number; itemKey: string; categoryKey: string };

// 피드백 모달 상태
type Feedback = { tone: "success" | "error"; message: string } | null;

// 현재 KST 기준 연도와 분기
const getKstYearQuarter = () => {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return { year: kst.getUTCFullYear(), quarter: Math.floor(kst.getUTCMonth() / 3) + 1 };
};

// 분기의 첫날·마지막 날(yyyy-MM-dd). 조사 기간이 없는 템플릿의 기본값으로 쓴다
const quarterRange = (year: number, quarter: number) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  const startMonth = (quarter - 1) * 3 + 1;
  const lastDay = new Date(Date.UTC(year, startMonth + 2, 0)).getUTCDate();
  return { start: `${year}-${pad(startMonth)}-01`, end: `${year}-${pad(startMonth + 2)}-${pad(lastDay)}` };
};

// 조사 시작일과 종료일을 시간대 변환 없이 한글 요일과 함께 표시합니다.
const getKoreanDateLabel = (value: string) => {
  const parts = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(value);
  if (!parts) return undefined;

  const [year, month, day] = parts.slice(1).map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (
    year === 0 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) return undefined;

  return `${value} (${"일월화수목금토"[date.getUTCDay()]})`;
};

// 미사용(N) 마스터 이름 뒤에 붙일 표시
const withUnused = (name: string, useYn: string) => (useYn === "N" ? `${name} (미사용)` : name);

// 사용여부 드롭다운 선택지
const USE_YN_OPTIONS = [
  { value: "Y", label: "Y" },
  { value: "N", label: "N" },
];

// 항목 응답 방식 드롭다운 선택지
const ANSWER_TYPE_OPTIONS = [
  { value: "SINGLE", label: "하나 선택" },
  { value: "MULTI", label: "여러 개 선택" },
  { value: "SCALE", label: "척도" },
  { value: "REGION", label: "지역(시/도·시군구)" },
];

// 복수 선택 최대 개수 상한(백엔드 검증과 같은 값)
const MAX_SELECT_LIMIT = 50;

// 항목 마스터를 모달 표 행으로 바꾸는 함수
const toItemRow = (item: SurveyItem): MasterRow => ({
  key: item.itemKey,
  name: item.itemContent,
  useYn: item.useYn,
  sectionName: item.sectionName ?? "",
  answerType: item.answerType ?? "SINGLE",
  maxSelect: item.maxSelect == null ? "" : String(item.maxSelect),
});

// 행 목록에서 한 행을 to 자리로 옮긴 새 목록을 돌려주는 함수(행 순서가 곧 저장되는 표시 순서)
// 옮길 행의 현재 위치는 최신 목록에서 다시 찾는다(연달아 들어오는 끌기 이벤트에도 엉뚱한 행이 옮겨지지 않게)
const moveRowTo = <T,>(rows: T[], row: T, to: number): T[] => {
  const from = rows.indexOf(row);
  if (from < 0 || from === to || to < 0 || to >= rows.length) return rows;
  const next = [...rows];
  next.splice(from, 1);
  next.splice(to, 0, row);
  return next;
};

// 마스터 표(분류·카테고리·항목)의 순서 손잡이: 끌어서 순서를 바꾸고, 손잡이에서 위·아래 화살표 키로도 한 칸씩 옮긴다
function OrderHandle({
  index,
  label,
  onDragStart,
  onDragEnd,
  onMove,
}: {
  index: number;
  label: string;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMove: (to: number) => void;
}) {
  return (
    <button
      type="button"
      className="survey-manage-order-handle"
      draggable
      aria-label={`${index + 1}번 ${label} 순서 바꾸기`}
      title="끌어서 순서 바꾸기"
      onDragStart={(e) => {
        onDragStart();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(index));
        const tr = e.currentTarget.closest("tr");
        if (tr) e.dataTransfer.setDragImage(tr, 24, 24);
      }}
      onDragEnd={onDragEnd}
      onKeyDown={(e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          onMove(index + (e.key === "ArrowUp" ? -1 : 1));
        }
      }}
    >
      <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
        <circle cx="2.5" cy="3" r="1.5" /><circle cx="7.5" cy="3" r="1.5" />
        <circle cx="2.5" cy="8" r="1.5" /><circle cx="7.5" cy="8" r="1.5" />
        <circle cx="2.5" cy="13" r="1.5" /><circle cx="7.5" cy="13" r="1.5" />
      </svg>
      <span>{index + 1}</span>
    </button>
  );
}

// 설문관리 모달 공통 동작: 열리면 포커스를 모달로 옮기고(뒤 버튼에 키 입력이 가지 않게) ESC로 닫는다.
// 저장 중(busy)이거나, 위에 다른 모달(완료 안내 등)이 떠 있거나, 드롭다운이 ESC를 먼저 처리했으면 닫지 않는다.
// 돌려주는 ref는 모달 배경(role="dialog") 요소에 붙인다.
function useModalEscape(open: boolean, onClose: () => void, busy = false) {
  const ref = useRef<HTMLDivElement | null>(null);
  // 최신 닫기 함수·저장 중 여부(키 이벤트를 다시 붙이지 않고 최신 값을 읽기 위함)
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    if (!open) return undefined;
    ref.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || busyRef.current) return;
      // 화면에 보이는 대화상자 중 맨 위(가장 나중에 붙은 것)가 이 모달일 때만 닫는다
      const dialogs = document.querySelectorAll('[aria-modal="true"]:not([aria-hidden="true"])');
      if (dialogs[dialogs.length - 1] !== ref.current) return;
      event.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return ref;
}

// 설문 관리 화면(마스터 관리 모달 + 거래처·연도·분기별 템플릿 편집)
// canManageAiKey: AI 키 관리 버튼을 보여 줄지(서버가 지정된 user_id인지 확인해 넘긴다)
export default function SurveyManageClient({ canManageAiKey }: { canManageAiKey: boolean }) {
  const initial = useMemo(getKstYearQuarter, []);
  // 거래처 선택 목록(맨 앞은 체험판)
  const [accounts, setAccounts] = useState<SurveyAccount[]>([]);
  // 선택한 거래처 ID
  const [accountId, setAccountId] = useState("TRIAL");
  // 선택한 연도와 분기
  const [year, setYear] = useState(initial.year);
  const [quarter, setQuarter] = useState(initial.quarter);
  // 화면 탭(설문관리 / 설문통계), 주소의 ?tab=stats와 맞춘다
  const [tab, setTab] = useState<"manage" | "stats">("manage");

  // 처음 들어올 때 주소의 탭 값을 읽는다(새로고침·주소 공유해도 같은 탭)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "stats") setTab("stats");
  }, []);

  // 탭을 바꾸고 주소에 남기는 함수
  const changeTab = (next: "manage" | "stats") => {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "stats") url.searchParams.set("tab", "stats");
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
  };
  // 분류·항목 마스터 전체 목록(미사용 포함)
  const [categories, setCategories] = useState<SurveyCategory[]>([]);
  const [items, setItems] = useState<SurveyItem[]>([]);
  // 분류별 카테고리 목록 캐시(분류 키 → 카테고리 목록)
  const [detailsByCategory, setDetailsByCategory] = useState<Record<string, SurveyCategoryDetail[]>>({});
  // 마스터를 다시 불러올 때 이미 받아 둔 분류 목록을 알기 위한 최신 값
  const detailsByCategoryRef = useRef(detailsByCategory);
  detailsByCategoryRef.current = detailsByCategory;
  // 템플릿 표 행 목록
  const [rows, setRows] = useState<TemplateRow[]>([]);
  const [nextRowId, setNextRowId] = useState(1);
  // 행추가 직후 스크롤해 보여 줄 행 id(없으면 null)
  const [scrollRowId, setScrollRowId] = useState<number | null>(null);
  // 앱 설문 조사 기간(거래처 템플릿만, yyyy-MM-dd)
  const [surveyStartDt, setSurveyStartDt] = useState("");
  const [surveyEndDt, setSurveyEndDt] = useState("");
  // 템플릿 조회(그 템플릿이 쓰는 분류의 카테고리 포함)·저장 중 여부
  const [loading, setLoading] = useState(true);
  // 처음 진입할 때 마스터·거래처 목록을 받았는지 여부(실패해도 끝나면 true)
  const [mastersReady, setMastersReady] = useState(false);
  const [accountsReady, setAccountsReady] = useState(false);
  const [saving, setSaving] = useState(false);
  // 일괄 저장 건수 조회 중 여부
  const [countLoading, setCountLoading] = useState(false);
  // 분류·카테고리·항목 모달에서 저장 중인지 여부(저장 중 화면 하나를 같이 쓴다)
  const [masterSaving, setMasterSaving] = useState(false);
  // 템플릿 조회 실패 여부(성공적으로 다시 조회하기 전에는 저장·행추가 막음)
  const [loadError, setLoadError] = useState(false);
  // 이미 조회했거나 조회 중인 분류 키(마스터를 다시 불러올 때까지 한 번만 조회)
  const requestedCategoriesRef = useRef<Set<string>>(new Set());
  // 최신 거래처·연도·분기(늦게 끝난 비동기 응답이 현재 선택과 같은지 비교)
  const selectionRef = useRef({ accountId: "TRIAL", year: initial.year, quarter: initial.quarter });
  selectionRef.current = { accountId, year, quarter };
  // 마스터 모달 열림 상태
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  // AI 키 관리 모달 열림 여부
  const [aiKeyModalOpen, setAiKeyModalOpen] = useState(false);
  // 일괄 저장 모달에 보여줄 건수 정보(null이면 닫힘)
  const [bulkInfo, setBulkInfo] = useState<SurveyBulkCountResponse | null>(null);
  // 결과 안내 모달
  const [feedback, setFeedback] = useState<Feedback>(null);

  const showError = useCallback((error: unknown, fallback: string) => {
    setFeedback({ tone: "error", message: error instanceof Error ? error.message : fallback });
  }, []);

  // 마스터 모달에서 저장을 마쳤을 때 완료 안내 모달을 띄우는 함수
  const showSaved = useCallback((message: string) => setFeedback({ tone: "success", message }), []);

  // 선택한 거래처·연도·분기의 보호자 문자 링크(/survey/{코드})를 클립보드에 복사하는 함수
  const handleCopyLink = async () => {
    const url = `${window.location.origin}/survey/${toSurveyLinkCode(`${accountId}${year}${quarter}`)}`;
    try {
      await navigator.clipboard.writeText(url);
      setFeedback({ tone: "success", message: `링크를 복사했습니다\n${url}` });
    } catch {
      // 클립보드를 쓸 수 없는 브라우저는 링크를 보여 주고 직접 복사하게 한다
      setFeedback({ tone: "success", message: url });
    }
  };

  // 분류·항목 마스터와 이미 받아 둔 분류의 카테고리를 다시 불러오는 함수
  // 기존 목록은 새 목록이 올 때까지 그대로 두어 템플릿 표가 비었다가 다시 그려지지 않게 한다.
  const loadMasters = useCallback(async () => {
    try {
      const cachedKeys = Object.keys(detailsByCategoryRef.current);
      const [categoryData, itemData, detailList] = await Promise.all([
        surveyManageFetch<SurveyCategoriesResponse>("categories"),
        surveyManageFetch<SurveyItemsResponse>("items"),
        Promise.all(cachedKeys.map((key) => surveyManageFetch<SurveyCategoryDetailsResponse>(`categories/${key}/details`))),
      ]);
      setCategories(categoryData.categories);
      setItems(itemData.items);
      setDetailsByCategory((prev) => {
        const next = { ...prev };
        cachedKeys.forEach((key, index) => {
          next[key] = detailList[index].details;
        });
        return next;
      });
    } catch (error) {
      showError(error, "마스터를 불러오지 못했습니다.");
    } finally {
      setMastersReady(true);
    }
  }, [showError]);

  // 처음 진입할 때 거래처 목록과 마스터 조회
  useEffect(() => {
    void loadMasters();
    surveyManageFetch<SurveyAccountsResponse>("accounts")
      .then((data) => setAccounts(data.accounts))
      .catch((error) => {
        // 거래처 조회가 실패해도 체험판 선택지는 유지
        setAccounts([{ accountId: "TRIAL", accountName: "홈페이지 체험판", accountType: 0, accountTypeName: "체험판" }]);
        showError(error, "거래처를 불러오지 못했습니다.");
      })
      .finally(() => setAccountsReady(true));
  }, [loadMasters, showError]);

  // 거래처·연도·분기가 바뀔 때 해당 템플릿을 다시 조회
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    surveyManageFetch<SurveyTemplateResponse>(
      `templates?accountId=${encodeURIComponent(accountId)}&year=${year}&quarter=${quarter}`
    )
      .then(async (data) => {
        if (cancelled) return;
        // 저장된 상세 줄(카테고리 1개씩)을 같은 항목·분류끼리 한 행으로 묶는다(처음 나온 순서 유지)
        const grouped: TemplateRow[] = [];
        data.rows.forEach((row) => {
          const itemKey = String(row.itemKey);
          const categoryKey = String(row.categoryKey);
          if (!grouped.some((g) => g.itemKey === itemKey && g.categoryKey === categoryKey)) {
            grouped.push({ rowId: grouped.length + 1, itemKey, categoryKey });
          }
        });
        // 표를 그리기 전에 이 템플릿이 쓰는 분류의 카테고리를 먼저 받아, 행과 카테고리가 한 번에 보이게 한다
        const missing = Array.from(new Set(grouped.map((g) => g.categoryKey))).filter(
          (key) => detailsByCategoryRef.current[key] === undefined && !requestedCategoriesRef.current.has(key)
        );
        missing.forEach((key) => requestedCategoriesRef.current.add(key));
        const results = await Promise.allSettled(
          missing.map((key) => surveyManageFetch<SurveyCategoryDetailsResponse>(`categories/${key}/details`))
        );
        const loaded: Record<string, SurveyCategoryDetail[]> = {};
        results.forEach((result, index) => {
          if (result.status === "fulfilled") loaded[missing[index]] = result.value.details;
        });
        const failed = results.find((result) => result.status === "rejected");
        // 받아 온 카테고리는 선택이 바뀌었어도 캐시에 넣는다(조회 표시를 남겨 두었으므로 다시 받지 않음)
        setDetailsByCategory((prev) => ({ ...prev, ...loaded }));
        if (cancelled) return;
        if (failed) showError(failed.reason, "카테고리를 불러오지 못했습니다.");
        setRows(grouped);
        setNextRowId(grouped.length + 1);
        // 저장된 조사 기간이 없으면 선택한 분기 전체를 기본값으로 채운다
        const range = quarterRange(year, quarter);
        setSurveyStartDt(data.surveyStartDt ?? range.start);
        setSurveyEndDt(data.surveyEndDt ?? range.end);
      })
      .catch((error) => {
        if (!cancelled) {
          setRows([]);
          setLoadError(true);
          showError(error, "템플릿을 불러오지 못했습니다.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, year, quarter, showError]);

  // 표에 쓰인 분류의 카테고리 목록이 캐시에 없으면 조회
  useEffect(() => {
    const missing = Array.from(new Set(rows.map((r) => r.categoryKey).filter(Boolean))).filter(
      (key) => detailsByCategory[key] === undefined && !requestedCategoriesRef.current.has(key)
    );
    missing.forEach((key) => {
      requestedCategoriesRef.current.add(key);
      surveyManageFetch<SurveyCategoryDetailsResponse>(`categories/${key}/details`)
        .then((data) => setDetailsByCategory((prev) => ({ ...prev, [key]: data.details })))
        .catch((error) => showError(error, "카테고리를 불러오지 못했습니다."));
    });
  }, [rows, detailsByCategory, showError]);

  // 마스터 모달을 닫고 마스터 목록을 다시 불러오는 함수
  const closeMasterModal = (close: () => void) => {
    close();
    void loadMasters();
  };

  // 템플릿 표 행의 값을 바꾸는 함수
  const updateRow = (rowId: number, patch: Partial<TemplateRow>) =>
    setRows((prev) => prev.map((row) => (row.rowId === rowId ? { ...row, ...patch } : row)));

  // 빈 행을 표 아래에 추가하는 함수
  // 삭제 확인 모달을 띄운 행(rowId, 닫혀 있으면 null)
  const [deleteRowId, setDeleteRowId] = useState<number | null>(null);

  // 순번 손잡이로 끌고 있는 행(rowId, 끌지 않으면 null)
  const [dragRowId, setDragRowId] = useState<number | null>(null);

  // 행을 다른 행 자리로 옮기는 함수(행 순서가 곧 저장되는 순번)
  const moveRow = (fromId: number, toIndex: number) =>
    setRows((prev) => {
      const from = prev.findIndex((r) => r.rowId === fromId);
      if (from < 0 || toIndex < 0 || toIndex >= prev.length || from === toIndex) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });

  // 행추가: 빈 행을 맨 아래에 붙이고, 그려진 뒤 그 행으로 스크롤한다
  const addRow = () => {
    setRows((prev) => [...prev, { rowId: nextRowId, itemKey: "", categoryKey: "" }]);
    setScrollRowId(nextRowId);
    setNextRowId((id) => id + 1);
  };

  // 방금 추가한 행이 화면에 그려지면 그 행이 보이도록 스크롤(동작 줄이기 설정이면 바로 이동)
  useEffect(() => {
    if (scrollRowId === null) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelector(`[data-row-id="${scrollRowId}"]`)?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
    setScrollRowId(null);
  }, [scrollRowId]);

  // 선택한 거래처 정보
  const account = accounts.find((a) => a.accountId === accountId);
  const bulkTypeName = account?.accountTypeName ?? "";

  // 분류에서 사용여부가 Y인 카테고리 목록(카테고리 관리 순서)
  const usableDetails = (categoryKey: string) => (detailsByCategory[categoryKey] ?? []).filter((d) => d.useYn === "Y");

  // 화면 한 행을 그 분류의 Y 카테고리 수만큼 저장용 줄로 펼친다(템플릿 상세는 카테고리 단위로 저장됨)
  const toSaveRows = () =>
    rows.flatMap((row) =>
      usableDetails(row.categoryKey).map((d) => ({
        itemKey: Number(row.itemKey),
        categoryKey: Number(row.categoryKey),
        categoryDetailKey: d.categoryDetailKey,
      }))
    );

  // 템플릿을 저장 API로 보내는 함수(bulk가 true면 같은 유형 거래처 전체에 저장)
  const doSave = async (bulk: boolean) => {
    if (!account) return;
    setSaving(true);
    setBulkInfo(null);
    try {
      const result = await surveyManageFetch<SurveyTemplateSaveResponse>("templates", {
        accountId,
        year,
        quarter,
        bulkAccountType: bulk ? account.accountType : undefined,
        surveyStartDt: account.accountType === 0 ? undefined : surveyStartDt,
        surveyEndDt: account.accountType === 0 ? undefined : surveyEndDt,
        rows: toSaveRows(),
      });
      setFeedback({ tone: "success", message: `${result.savedCount}곳에 저장되었습니다` });
    } catch (error) {
      showError(error, "저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  };

  // 저장 버튼 동작: 입력 검사 후 체험판이면 바로 저장, 그 외에는 일괄 저장 모달을 띄운다
  const handleSave = async () => {
    if (!account || loadError || countLoading) return;
    if (rows.some((row) => !row.itemKey || !row.categoryKey)) {
      setFeedback({ tone: "error", message: "모든 행의 항목·분류를 선택해 주세요" });
      return;
    }
    if (rows.some((row) => !detailsByCategory[row.categoryKey])) {
      setFeedback({ tone: "error", message: "카테고리를 불러오는 중입니다. 잠시 후 다시 저장해 주세요" });
      return;
    }
    if (rows.some((row) => usableDetails(row.categoryKey).length === 0)) {
      setFeedback({ tone: "error", message: "사용여부가 Y인 카테고리가 없는 분류가 있습니다" });
      return;
    }
    // 같은 항목에 같은 분류가 두 번 들어가면 보기가 겹치므로 막는다.
    const pairs = rows.map((r) => `${r.itemKey}-${r.categoryKey}`);
    if (new Set(pairs).size !== pairs.length) {
      setFeedback({ tone: "error", message: "같은 항목에 같은 분류를 두 번 넣을 수 없습니다" });
      return;
    }
    if (account.accountType === 0) {
      await doSave(false);
      return;
    }
    if (!surveyStartDt || !surveyEndDt) {
      setFeedback({ tone: "error", message: "조사 기간(시작일·종료일)을 입력해 주세요" });
      return;
    }
    if (surveyStartDt > surveyEndDt) {
      setFeedback({ tone: "error", message: "조사 종료일은 시작일보다 빠를 수 없습니다" });
      return;
    }
    const requested = { accountId, year, quarter };
    const isSame = () => {
      const now = selectionRef.current;
      return now.accountId === requested.accountId && now.year === requested.year && now.quarter === requested.quarter;
    };
    setCountLoading(true);
    try {
      const count = await surveyManageFetch<SurveyBulkCountResponse>(
        `templates/bulk-count?accountType=${account.accountType}&year=${year}&quarter=${quarter}`
      );
      if (isSame()) {
        setBulkInfo(count);
      }
    } catch (error) {
      if (isSame()) {
        showError(error, "일괄 저장 대상을 조회하지 못했습니다.");
      }
    } finally {
      setCountLoading(false);
    }
  };

  const accountOptions = accounts.map((a) => ({
    value: a.accountId,
    label: a.accountType === 0 ? a.accountName : `[${a.accountTypeName}] ${a.accountName}`,
  }));
  const yearOptions = [initial.year - 1, initial.year, initial.year + 1];

  // 항목 셀렉트 옵션: 사용 중인 항목 + 현재 행이 쓰는 미사용 항목(다른 행에서 이미 고른 항목은 뺀다)
  const itemOptionsFor = (rowId: number, current: string) =>
    items.filter(
      (i) =>
        String(i.itemKey) === current ||
        (i.useYn === "Y" && !rows.some((r) => r.rowId !== rowId && r.itemKey === String(i.itemKey)))
    );
  // 분류 셀렉트 옵션: 사용 중인 분류 + 현재 행이 쓰는 미사용 분류
  // 같은 분류(예: 5점 척도, 예/아니오)를 여러 문항에서 함께 쓸 수 있다
  const categoryOptionsFor = (current: string) =>
    categories.filter((c) => String(c.categoryKey) === current || c.useYn === "Y");

  return (
    <div className="survey-manage-wrap">
      {/* 페이지 제목 및 설명 영역 */}
      <div className="survey-manage-heading">
        <h1 className="survey-manage-title">설문관리</h1>
        <p className="survey-manage-subtitle">분류·카테고리·항목을 관리하고, 거래처별 분기 설문 템플릿과 응답 통계를 확인합니다.</p>
      </div>

      {/* 화면 탭: 설문관리(마스터·템플릿) / 설문통계(응답 집계) */}
      <div className="survey-manage-tabs" role="tablist" aria-label="설문관리 화면">
        {([
          ["manage", "설문관리"],
          ["stats", "설문통계"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`survey-manage-tab-${key}`}
            aria-selected={tab === key}
            className={tab === key ? "survey-manage-tab is-active" : "survey-manage-tab"}
            onClick={() => changeTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "manage" ? (
        <>
      {/* 헤더 한 줄: 마스터 관리 버튼(좌) + 거래처·연도·분기·행추가·저장(우) */}
      <div className="survey-manage-toolbar">
        {/* 마스터 관리 모달 열기 버튼 영역 */}
        <div className="survey-manage-toolbar-left">
          <button type="button" className="survey-manage-btn" onClick={() => setCategoryModalOpen(true)}>분류/카테고리 관리</button>
          <button type="button" className="survey-manage-btn" onClick={() => setItemModalOpen(true)}>항목 관리</button>
          {/* 지정된 관리자에게만 보이는 AI 키 관리 버튼 */}
          {canManageAiKey && (
            <button type="button" className="survey-manage-btn" onClick={() => setAiKeyModalOpen(true)}>AI 키 관리</button>
          )}
        </div>
        {/* 템플릿 대상 선택 및 행추가·저장 영역 */}
        <div className="survey-manage-toolbar-right">
          <label className="survey-manage-sr-only" htmlFor="survey-manage-account">거래처</label>
          <AccountAutocomplete id="survey-manage-account" options={accountOptions} value={accountId} onChange={setAccountId} />
          <SurveyDropdown
            ariaLabel="연도"
            variant="pill"
            value={String(year)}
            options={yearOptions.map((y) => ({ value: String(y), label: `${y}년` }))}
            onChange={(v) => setYear(Number(v))}
          />
          <SurveyDropdown
            ariaLabel="분기"
            variant="pill"
            value={String(quarter)}
            options={[1, 2, 3, 4].map((q) => ({ value: String(q), label: `${q}분기` }))}
            onChange={(v) => setQuarter(Number(v))}
          />
          <button type="button" className="survey-manage-btn" onClick={addRow} disabled={loadError}>행추가</button>
          <button type="button" className="survey-manage-btn survey-manage-btn-primary" onClick={handleSave} disabled={saving || loading || loadError || countLoading}>저장</button>
        </div>
      </div>

      {/* 템플릿 표 영역(항목·분류·카테고리 선택) */}
      <div className="survey-manage-panel">
        <div className="survey-manage-panel-head">
          <h2 className="survey-manage-panel-title">템플릿 구성</h2>
          {/* 앱 설문 조사 기간 입력 영역(거래처 템플릿만, 이 기간에만 앱에서 응답 가능) */}
          {account && account.accountType !== 0 && (
            <div className="survey-manage-period">
              <span className="survey-manage-period-label">조사 기간</span>
              <input
                type="date"
                className="survey-manage-period-input"
                aria-label="조사 시작일"
                value={surveyStartDt}
                data-date-label={getKoreanDateLabel(surveyStartDt)}
                max={surveyEndDt || undefined}
                disabled={loading}
                onChange={(e) => setSurveyStartDt(e.target.value)}
              />
              <span aria-hidden="true">~</span>
              <input
                type="date"
                className="survey-manage-period-input"
                aria-label="조사 종료일"
                value={surveyEndDt}
                data-date-label={getKoreanDateLabel(surveyEndDt)}
                min={surveyStartDt || undefined}
                disabled={loading}
                onChange={(e) => setSurveyEndDt(e.target.value)}
              />
              {/* 보호자 문자 링크 복사 버튼(이 거래처·연도·분기 템플릿, 저장된 조사 기간 안에서만 열림) */}
              <button type="button" className="survey-manage-btn survey-manage-link-btn" onClick={handleCopyLink}>
                링크 복사
              </button>
            </div>
          )}
          <span className="survey-manage-panel-count">{loading ? "불러오는 중" : `${rows.length}개 행 · 보기 ${rows.reduce((sum, r) => sum + usableDetails(r.categoryKey).length, 0)}개`}</span>
        </div>
      <div className="survey-manage-table-wrap">
        <table className="survey-manage-table survey-manage-template-table">
          <thead>
            <tr>
              <th className="survey-manage-col-order">순번</th>
              <th className="survey-manage-col-item">항목</th>
              <th className="survey-manage-col-category">분류</th>
              <th>카테고리</th>
              <th className="survey-manage-col-action">삭제</th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={5} className="survey-manage-empty">템플릿을 불러오는 중입니다.</td></tr>}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={5} className="survey-manage-empty">등록된 템플릿이 없습니다. 행을 추가해 새로 만드세요</td></tr>
            )}
            {!loading && rows.map((row, index) => (
              <tr
                key={row.rowId}
                data-row-id={row.rowId}
                className={dragRowId === row.rowId ? "is-dragging" : undefined}
                // 끌고 있는 행이 이 행 위로 오면 이 자리로 옮긴다
                onDragOver={(e) => {
                  if (dragRowId === null) return;
                  e.preventDefault();
                  moveRow(dragRowId, index);
                }}
                onDrop={(e) => e.preventDefault()}
              >
                {/* 순번 셀: 끌어서 순서를 바꾸는 손잡이 + 순번(손잡이에서 위·아래 화살표 키로도 이동) */}
                <td className="survey-manage-col-order">
                  <button
                    type="button"
                    className="survey-manage-order-handle"
                    draggable
                    aria-label={`${index + 1}번 행 순서 바꾸기`}
                    title="끌어서 순서 바꾸기"
                    onDragStart={(e) => {
                      setDragRowId(row.rowId);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", String(row.rowId));
                      const tr = e.currentTarget.closest("tr");
                      if (tr) e.dataTransfer.setDragImage(tr, 24, 24);
                    }}
                    onDragEnd={() => setDragRowId(null)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                        e.preventDefault();
                        moveRow(row.rowId, index + (e.key === "ArrowUp" ? -1 : 1));
                      }
                    }}
                  >
                    <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
                      <circle cx="2.5" cy="3" r="1.5" /><circle cx="7.5" cy="3" r="1.5" />
                      <circle cx="2.5" cy="8" r="1.5" /><circle cx="7.5" cy="8" r="1.5" />
                      <circle cx="2.5" cy="13" r="1.5" /><circle cx="7.5" cy="13" r="1.5" />
                    </svg>
                    <span>{index + 1}</span>
                  </button>
                </td>
                {/* 항목 선택 셀 */}
                <td>
                  <SurveyDropdown
                    ariaLabel="항목"
                    placeholder="항목 선택"
                    value={row.itemKey}
                    options={itemOptionsFor(row.rowId, row.itemKey).map((i) => ({ value: String(i.itemKey), label: withUnused(i.sectionName ? `[${i.sectionName}] ${i.itemContent}` : i.itemContent, i.useYn), muted: i.useYn === "N" }))}
                    onChange={(v) => updateRow(row.rowId, { itemKey: v })}
                  />
                </td>
                {/* 분류 선택 셀 */}
                <td>
                  <SurveyDropdown
                    ariaLabel="분류"
                    placeholder="분류 선택"
                    value={row.categoryKey}
                    options={categoryOptionsFor(row.categoryKey).map((c) => ({ value: String(c.categoryKey), label: withUnused(c.categoryName, c.useYn), muted: c.useYn === "N" }))}
                    onChange={(v) => updateRow(row.rowId, { categoryKey: v })}
                  />
                </td>
                {/* 카테고리 셀: 이 분류에서 사용여부가 Y인 카테고리(설문 보기로 나가는 목록, 보기만 함) */}
                <td>
                  {!row.categoryKey && <span className="survey-manage-detail-hint">분류를 먼저 선택하세요</span>}
                  {row.categoryKey && !detailsByCategory[row.categoryKey] && <span className="survey-manage-detail-hint">카테고리를 불러오는 중입니다</span>}
                  {row.categoryKey && detailsByCategory[row.categoryKey] && usableDetails(row.categoryKey).length === 0 && (
                    <span className="survey-manage-detail-hint">사용여부가 Y인 카테고리가 없습니다</span>
                  )}
                  {row.categoryKey && detailsByCategory[row.categoryKey] && usableDetails(row.categoryKey).length > 0 && (
                    <div className="survey-manage-detail-line" title={usableDetails(row.categoryKey).map((d) => d.detailName).join(", ")}>
                      <span className="survey-manage-detail-count">{usableDetails(row.categoryKey).length}개</span>
                      <span className="survey-manage-dd-text">{usableDetails(row.categoryKey).map((d) => d.detailName).join(", ")}</span>
                    </div>
                  )}
                </td>
                {/* 행 삭제 버튼 셀 */}
                <td className="survey-manage-col-action">
                  <button type="button" className="survey-manage-btn survey-manage-btn-danger" onClick={() => setDeleteRowId(row.rowId)}>삭제</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </div>
        </>
      ) : (
        <SurveyStatsPanel accounts={accounts} yearOptions={yearOptions} initialYear={initial.year} initialQuarter={initial.quarter} />
      )}

      {/* 분류/카테고리·항목 관리 모달 */}
      <SurveyCategoryModal open={categoryModalOpen} onClose={() => closeMasterModal(() => setCategoryModalOpen(false))} onSaved={showSaved} onBusyChange={setMasterSaving} initialCategories={categories} />
      {canManageAiKey && (
        <SurveyAiKeyModal open={aiKeyModalOpen} onClose={() => setAiKeyModalOpen(false)} onSaved={showSaved} onBusyChange={setMasterSaving} />
      )}
      <SurveyItemModal open={itemModalOpen} onClose={() => closeMasterModal(() => setItemModalOpen(false))} onSaved={showSaved} onBusyChange={setMasterSaving} initialItems={items} />

      {/* 요양원·산업체·학교 일괄 저장 확인 모달 */}
      <SurveyBulkSaveModal
        open={bulkInfo !== null}
        typeName={bulkTypeName}
        accountCount={bulkInfo?.accountCount ?? 0}
        existingCount={bulkInfo?.existingCount ?? 0}
        year={year}
        quarter={quarter}
        onSaveOne={() => void doSave(false)}
        onSaveAll={() => void doSave(true)}
        onCancel={() => setBulkInfo(null)}
      />

      {/* 템플릿 행 삭제 확인 모달(삭제는 화면에서만, 저장을 눌러야 반영) */}
      <ActionConfirmModal
        open={deleteRowId !== null}
        heading="행 삭제"
        message={`${rows.findIndex((r) => r.rowId === deleteRowId) + 1}번 행을 삭제하시겠습니까?`}
        caption="저장을 눌러야 템플릿에 반영됩니다."
        confirmLabel="삭제"
        onCancel={() => setDeleteRowId(null)}
        onConfirm={() => {
          setRows((prev) => prev.filter((r) => r.rowId !== deleteRowId));
          setDeleteRowId(null);
        }}
      />

      {/* 첫 진입·템플릿 조회·저장 중 화면 잠금(로고 로딩창) */}
      <SurveySavingOverlay
        open={saving || countLoading || masterSaving || !mastersReady || !accountsReady || loading}
        text={saving || countLoading || masterSaving ? "저장 중" : "불러오는 중"}
      />

      {/* 저장 결과·오류 안내 모달 */}
      <ActionFeedbackModal
        open={feedback !== null}
        tone={feedback?.tone}
        message={feedback?.message ?? ""}
        onConfirm={() => setFeedback(null)}
      />
    </div>
  );
}

type SurveyCategoryModalProps = {
  open: boolean;
  onClose: () => void;
  // 저장 완료 안내 문구를 부모의 완료 모달로 넘기는 콜백
  onSaved: (message: string) => void;
  // 저장 중 여부를 부모의 저장 중 화면으로 넘기는 콜백
  onBusyChange: (busy: boolean) => void;
  // 설문관리 화면이 이미 받아 둔 분류 목록(처음 열 때 바로 보여 주는 용도)
  initialCategories: SurveyCategory[];
};

// 분류(왼쪽)와 선택한 분류의 카테고리(오른쪽)를 조회·추가·사용여부 변경하는 모달
function SurveyCategoryModal({ open, onClose, onSaved, onBusyChange, initialCategories }: SurveyCategoryModalProps) {
  // 분류 표 행 목록
  const [categories, setCategories] = useState<MasterRow[]>([]);
  // 선택한 분류의 카테고리 표 행 목록
  const [details, setDetails] = useState<MasterRow[]>([]);
  // 오른쪽 표에 보여줄 분류 키(저장된 분류만 선택 가능)
  const [selectedKey, setSelectedKey] = useState<number | null>(null);
  // 가장 최근에 선택한 분류 키(늦게 도착한 이전 분류 응답을 무시하기 위한 기준)
  const latestKeyRef = useRef<number | null>(null);
  // 마지막으로 서버에서 받은 분류 목록(다시 열 때 저장 안 한 행 없이 바로 보여 주는 기준)
  const savedCategoriesRef = useRef<MasterRow[]>([]);
  // 분류별로 받아 둔 카테고리 목록(서버 값만 보관, 분류를 누르면 바로 보여 준다)
  const detailsCacheRef = useRef<Record<number, MasterRow[]>>({});
  // 받아 둔 목록 없이 카테고리를 불러오는 중인지 여부
  const [detailsLoading, setDetailsLoading] = useState(false);
  // 저장·조회 중 여부
  const [busy, setBusy] = useState(false);
  // 저장 중이면 부모의 저장 중 화면을 띄운다.
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  // 모달 안 오류 안내 문구
  const [message, setMessage] = useState("");
  // ESC 닫기·포커스 이동용 모달 배경 ref
  const dialogRef = useModalEscape(open, onClose, busy);
  // 순서 손잡이로 끌고 있는 분류·카테고리 행(행 객체 자체로 기억해 순번이 바뀌어도 같은 행을 가리킨다, 끌지 않으면 null)
  // 다른 표의 행 위로 끌면 그 표 목록에 없는 행이라 옮겨지지 않는다.
  const [dragRow, setDragRow] = useState<MasterRow | null>(null);

  // 분류 목록을 서버에서 다시 불러오는 함수
  const loadCategories = async () => {
    try {
      const data = await surveyManageFetch<SurveyCategoriesResponse>("categories");
      const rows = data.categories.map((c) => ({ key: c.categoryKey, name: c.categoryName, useYn: c.useYn }));
      savedCategoriesRef.current = rows;
      setCategories(rows);
      setMessage("");
      // 아직 받아 두지 않은 분류의 카테고리를 미리 불러온다.
      data.categories
        .filter((c) => !detailsCacheRef.current[c.categoryKey])
        .forEach((c) => void loadDetails(c.categoryKey));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "분류를 불러오지 못했습니다.");
    }
  };

  // 분류 하나의 카테고리 목록을 서버에서 불러오는 함수
  const loadDetails = async (categoryKey: number) => {
    try {
      const data = await surveyManageFetch<SurveyCategoryDetailsResponse>(`categories/${categoryKey}/details`);
      const rows = data.details.map((d) => ({ key: d.categoryDetailKey, name: d.detailName, useYn: d.useYn, inputYn: d.inputYn ?? "N" }));
      detailsCacheRef.current[categoryKey] = rows;
      if (latestKeyRef.current !== categoryKey) {
        return;
      }
      setDetails(rows);
      setMessage("");
    } catch (error) {
      if (latestKeyRef.current !== categoryKey) {
        return;
      }
      setMessage(error instanceof Error ? error.message : "카테고리를 불러오지 못했습니다.");
    } finally {
      if (latestKeyRef.current === categoryKey) {
        setDetailsLoading(false);
      }
    }
  };

  // 닫힐 때 저장 안 한 행·사용여부 변경을 버리고 받아 둔 서버 목록으로 되돌리며, 열릴 때 새로 조회
  useEffect(() => {
    if (open) {
      // 아직 직접 받은 목록이 없으면 화면이 받아 둔 분류로 먼저 채운다.
      if (savedCategoriesRef.current.length === 0) {
        setCategories(initialCategories.map((c) => ({ key: c.categoryKey, name: c.categoryName, useYn: c.useYn })));
      }
      void loadCategories();
      return;
    }
    latestKeyRef.current = null;
    setCategories(savedCategoriesRef.current);
    setSelectedKey(null);
    setDetails([]);
    setDetailsLoading(false);
    setMessage("");
  }, [open]);

  // 분류를 클릭했을 때 오른쪽 카테고리 표를 해당 분류로 바꾸는 함수
  const selectCategory = (key: number | undefined) => {
    if (key === undefined) {
      return;
    }
    latestKeyRef.current = key;
    setSelectedKey(key);
    // 받아 둔 목록이 있으면 바로 보여 주고, 없을 때만 불러오는 중으로 표시
    const cached = detailsCacheRef.current[key];
    setDetails(cached ?? []);
    setDetailsLoading(!cached);
    if (!cached) {
      void loadDetails(key);
    }
  };

  // 표 한 행의 값을 바꾸는 함수
  const patchRow = (setter: typeof setCategories, index: number, patch: Partial<MasterRow>) =>
    setter((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  // 분류 표 전체를 저장 API로 보내는 함수
  const saveCategories = async () => {
    if (categories.some((row) => !row.name.trim())) {
      setMessage("분류 이름을 입력해 주세요.");
      return;
    }
    setBusy(true);
    try {
      await surveyManageFetch("categories", {
        // 보낸 행 순서가 분류 표시 순서로 저장된다
        rows: categories.map((row) => ({ categoryKey: row.key, categoryName: row.name.trim(), useYn: row.useYn })),
      });
      await loadCategories();
      onSaved("분류를 저장했습니다.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  // 선택한 분류의 카테고리 표 전체를 저장 API로 보내는 함수
  const saveDetails = async () => {
    if (selectedKey === null) {
      return;
    }
    if (details.some((row) => !row.name.trim())) {
      setMessage("카테고리 이름을 입력해 주세요.");
      return;
    }
    setBusy(true);
    try {
      await surveyManageFetch(`categories/${selectedKey}/details`, {
        rows: details.map((row) => ({ categoryDetailKey: row.key, detailName: row.name.trim(), inputYn: row.inputYn ?? "N", useYn: row.useYn })),
      });
      await loadDetails(selectedKey);
      onSaved("카테고리를 저장했습니다.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  // 마스터 표 한 개(분류 또는 카테고리)를 그리는 함수
  // 두 표 모두 순서 손잡이 열이 있고, 카테고리 표는 clickable이 false이며 직접입력 열을 함께 보여 준다
  const renderTable = (rows: MasterRow[], setter: typeof setCategories, nameLabel: string, clickable: boolean) => (
    <table className="survey-manage-table">
      <thead>
        <tr>
          <th className="survey-manage-col-order">순서</th>
          <th>{nameLabel}</th>
          {!clickable && <th className="survey-manage-col-use" title="Y면 이 보기를 고를 때 글 입력칸이 열립니다(예: 기타, 약물명)">직접입력</th>}
          <th className="survey-manage-col-use">사용여부</th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={clickable ? 3 : 4} className="survey-manage-empty">등록된 {nameLabel}(이)가 없습니다.</td></tr>}
        {rows.map((row, index) => (
          <tr
            key={row.key ?? `new-${index}`}
            className={[
              row.useYn === "N" ? "survey-manage-row-off" : "",
              clickable && row.key !== undefined && row.key === selectedKey ? "survey-manage-row-active" : "",
              clickable ? "survey-manage-row-click" : "",
              dragRow === row ? "is-dragging" : "",
            ].filter(Boolean).join(" ")}
            onClick={clickable ? () => selectCategory(row.key) : undefined}
            // 끌고 있는 행이 이 행 위로 오면 이 자리로 옮긴다
            onDragOver={(e) => {
              if (dragRow === null) return;
              e.preventDefault();
              if (dragRow !== row) setter((prev) => moveRowTo(prev, dragRow, index));
            }}
            // 놓는 순간 끌기 표시를 푼다(끌던 행이 다시 그려져 dragend가 오지 않는 경우 대비)
            onDrop={(e) => {
              e.preventDefault();
              setDragRow(null);
            }}
          >
            {/* 순서 셀: 끌어서 순서를 바꾸는 손잡이 + 순번 */}
            <td className="survey-manage-col-order">
              <OrderHandle
                index={index}
                label={nameLabel}
                onDragStart={() => setDragRow(row)}
                onDragEnd={() => setDragRow(null)}
                onMove={(to) => setter((prev) => moveRowTo(prev, row, to))}
              />
            </td>
            <td>
              {row.key === undefined ? (
                <input className="survey-manage-input" value={row.name} maxLength={50} onChange={(e) => patchRow(setter, index, { name: e.target.value })} />
              ) : (
                row.name
              )}
            </td>
            {/* 카테고리 직접입력 여부 선택 셀 */}
            {!clickable && (
              <td className="survey-manage-col-use">
                <SurveyDropdown ariaLabel="직접입력" value={row.inputYn ?? "N"} options={USE_YN_OPTIONS} onChange={(v) => patchRow(setter, index, { inputYn: v })} />
              </td>
            )}
            <td className="survey-manage-col-use">
              <div onClick={(e) => e.stopPropagation()}>
                <SurveyDropdown ariaLabel="사용여부" value={row.useYn} options={USE_YN_OPTIONS} onChange={(v) => patchRow(setter, index, { useYn: v })} />
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  if (!open || typeof document === "undefined") {
    return null;
  }

  const selectedName = categories.find((c) => c.key === selectedKey)?.name;

  return createPortal(
    // 분류/카테고리 관리 모달 배경 오버레이
    <div ref={dialogRef} tabIndex={-1} className="survey-manage-modal-backdrop" role="dialog" aria-modal="true" aria-label="분류/카테고리 관리">
      {/* 분류/카테고리 관리 모달 본문 */}
      <div className="survey-manage-modal survey-manage-modal-wide">
        {/* 모달 상단 제목 및 닫기 버튼 영역 */}
        <div className="survey-manage-modal-head">
          <h2 className="survey-manage-modal-title">분류/카테고리 관리</h2>
          <button type="button" className="survey-manage-btn" onClick={onClose}>닫기</button>
        </div>
        {message && <p className="survey-manage-modal-message">{message}</p>}
        {/* 분류(왼쪽)·카테고리(오른쪽) 두 열 영역 */}
        <div className="survey-manage-modal-columns">
          {/* 왼쪽 분류 표 영역 */}
          <section className="survey-manage-modal-pane">
            <div className="survey-manage-modal-tools">
              <strong>분류</strong>
              <span className="survey-manage-spacer" />
              <button type="button" className="survey-manage-btn" onClick={() => setCategories((prev) => [...prev, { name: "", useYn: "Y" }])}>행추가</button>
              <button type="button" className="survey-manage-btn survey-manage-btn-primary" onClick={saveCategories} disabled={busy}>저장</button>
            </div>
            <div className="survey-manage-modal-scroll">{renderTable(categories, setCategories, "분류", true)}</div>
          </section>
          {/* 오른쪽 카테고리 표 영역(저장된 분류를 클릭해야 활성) */}
          <section className="survey-manage-modal-pane">
            <div className="survey-manage-modal-tools">
              <strong>카테고리{selectedName ? ` (${selectedName})` : ""}</strong>
              <span className="survey-manage-spacer" />
              <button type="button" className="survey-manage-btn" disabled={selectedKey === null} onClick={() => setDetails((prev) => [...prev, { name: "", useYn: "Y", inputYn: "N" }])}>행추가</button>
              <button type="button" className="survey-manage-btn survey-manage-btn-primary" disabled={selectedKey === null || busy} onClick={saveDetails}>저장</button>
            </div>
            <div className="survey-manage-modal-scroll">
              {selectedKey === null ? (
                <p className="survey-manage-empty">왼쪽에서 저장된 분류를 선택해 주세요.</p>
              ) : detailsLoading ? (
                <p className="survey-manage-empty">카테고리를 불러오는 중입니다.</p>
              ) : (
                renderTable(details, setDetails, "카테고리", false)
              )}
            </div>
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
}

type SurveyItemModalProps = {
  open: boolean;
  onClose: () => void;
  // 저장 완료 안내 문구를 부모의 완료 모달로 넘기는 콜백
  onSaved: (message: string) => void;
  // 저장 중 여부를 부모의 저장 중 화면으로 넘기는 콜백
  onBusyChange: (busy: boolean) => void;
  // 설문관리 화면이 이미 받아 둔 항목 목록(처음 열 때 바로 보여 주는 용도)
  initialItems: SurveyItem[];
};

// 항목(문항) 마스터를 조회·추가·사용여부 변경하는 모달
function SurveyItemModal({ open, onClose, onSaved, onBusyChange, initialItems }: SurveyItemModalProps) {
  // 항목 표 행 목록
  const [rows, setRows] = useState<MasterRow[]>([]);
  // 마지막으로 서버에서 받은 항목 목록(다시 열 때 저장 안 한 행 없이 바로 보여 주는 기준)
  const savedRowsRef = useRef<MasterRow[]>([]);
  // 저장·조회 중 여부
  const [busy, setBusy] = useState(false);
  // 저장 중이면 부모의 저장 중 화면을 띄운다.
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  // 모달 안 오류 안내 문구
  const [message, setMessage] = useState("");
  // ESC 닫기·포커스 이동용 모달 배경 ref
  const dialogRef = useModalEscape(open, onClose, busy);

  // 항목 목록을 서버에서 다시 불러오는 함수
  const load = async () => {
    try {
      const data = await surveyManageFetch<SurveyItemsResponse>("items");
      const loaded = data.items.map(toItemRow);
      savedRowsRef.current = loaded;
      setRows(loaded);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "항목을 불러오지 못했습니다.");
    }
  };

  // 닫힐 때 저장 안 한 행을 버리고 받아 둔 서버 목록으로 되돌리며, 열릴 때 새로 조회
  useEffect(() => {
    if (!open) {
      setRows(savedRowsRef.current);
      setMessage("");
      return;
    }
    // 아직 직접 받은 목록이 없으면 화면이 받아 둔 항목으로 먼저 채운다.
    if (savedRowsRef.current.length === 0) {
      setRows(initialItems.map(toItemRow));
    }
    void load();
  }, [open]);

  // 표의 한 행 값을 바꾸는 함수
  const updateRow = (index: number, patch: Partial<MasterRow>) =>
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  // 표 아래에 빈 신규 행을 추가하는 함수
  const addRow = () => setRows((prev) => [...prev, { name: "", useYn: "Y", sectionName: "", answerType: "SINGLE", maxSelect: "" }]);

  // 순서 손잡이로 끌고 있는 항목 행(끌지 않으면 null)
  const [dragRow, setDragRow] = useState<MasterRow | null>(null);

  // 대분류 입력칸 자동완성 목록(이미 입력한 대분류 이름, 오타로 묶음이 갈라지지 않게)
  const sectionNames = [...new Set(rows.map((row) => row.sectionName?.trim() ?? "").filter(Boolean))];

  // 표 전체 행을 항목 저장 API로 보내는 함수
  const save = async () => {
    if (rows.some((row) => !row.name.trim())) {
      setMessage("항목 내용을 입력해 주세요.");
      return;
    }
    // 여러 개 선택 항목의 최대 개수는 비우거나(제한 없음) 2~상한 사이의 정수
    const invalidMax = rows.some((row) => {
      if (row.answerType !== "MULTI" || !row.maxSelect) return false;
      const max = Number(row.maxSelect);
      return !Number.isInteger(max) || max < 2 || max > MAX_SELECT_LIMIT;
    });
    if (invalidMax) {
      setMessage(`최대 개수는 2~${MAX_SELECT_LIMIT} 사이로 입력하거나 비워 두세요.`);
      return;
    }
    setBusy(true);
    try {
      await surveyManageFetch("items", {
        // 보낸 행 순서가 항목 표시 순서로 저장된다
        rows: rows.map((row) => ({
          itemKey: row.key,
          itemContent: row.name.trim(),
          sectionName: row.sectionName?.trim() || null,
          answerType: row.answerType ?? "SINGLE",
          maxSelect: row.answerType === "MULTI" && row.maxSelect ? Number(row.maxSelect) : null,
          useYn: row.useYn,
        })),
      });
      await load();
      onSaved("항목을 저장했습니다.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  if (!open || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    // 항목 관리 모달 배경 오버레이
    <div ref={dialogRef} tabIndex={-1} className="survey-manage-modal-backdrop" role="dialog" aria-modal="true" aria-label="항목 관리">
      {/* 항목 관리 모달 본문(분류/카테고리 모달과 같은 고정 크기) */}
      <div className="survey-manage-modal survey-manage-modal-wide">
        {/* 모달 상단 제목 및 닫기 버튼 영역 */}
        <div className="survey-manage-modal-head">
          <h2 className="survey-manage-modal-title">항목 관리</h2>
          <button type="button" className="survey-manage-btn" onClick={onClose}>닫기</button>
        </div>
        {/* 항목 표 상단 행추가·저장 버튼 영역 */}
        <div className="survey-manage-modal-tools">
          <strong>항목</strong>
          <span className="survey-manage-spacer" />
          <button type="button" className="survey-manage-btn" onClick={addRow}>행추가</button>
          <button type="button" className="survey-manage-btn survey-manage-btn-primary" onClick={save} disabled={busy}>저장</button>
        </div>
        {message && <p className="survey-manage-modal-message">{message}</p>}
        {/* 항목 마스터 표 영역 */}
        <div className="survey-manage-modal-scroll">
          <table className="survey-manage-table">
            <thead>
              <tr>
                <th className="survey-manage-col-order">순서</th>
                <th className="survey-manage-col-section" title="설문 화면에서 문항을 묶는 제목(위아래 문항의 대분류가 달라지는 곳에 제목이 붙음, 비우면 묶지 않음)">대분류</th>
                <th>항목</th>
                <th className="survey-manage-col-answer">응답 방식</th>
                <th className="survey-manage-col-max" title="여러 개 선택일 때 고를 수 있는 최대 개수(비우면 제한 없음)">최대 개수</th>
                <th className="survey-manage-col-use">사용여부</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={6} className="survey-manage-empty">등록된 항목이 없습니다.</td></tr>}
              {rows.map((row, index) => (
                <tr
                  key={row.key ?? `new-${index}`}
                  className={[row.useYn === "N" ? "survey-manage-row-off" : "", dragRow === row ? "is-dragging" : ""].filter(Boolean).join(" ")}
                  // 끌고 있는 항목 행이 이 행 위로 오면 이 자리로 옮긴다
                  onDragOver={(e) => {
                    if (dragRow === null) return;
                    e.preventDefault();
                    if (dragRow !== row) setRows((prev) => moveRowTo(prev, dragRow, index));
                  }}
                  // 놓는 순간 끌기 표시를 푼다(끌던 행이 다시 그려져 dragend가 오지 않는 경우 대비)
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragRow(null);
                  }}
                >
                  {/* 항목 순서 셀: 끌어서 순서를 바꾸는 손잡이 + 순번 */}
                  <td className="survey-manage-col-order">
                    <OrderHandle
                      index={index}
                      label="항목"
                      onDragStart={() => setDragRow(row)}
                      onDragEnd={() => setDragRow(null)}
                      onMove={(to) => setRows((prev) => moveRowTo(prev, row, to))}
                    />
                  </td>
                  {/* 대분류 입력 셀(이미 쓴 대분류가 자동완성으로 뜸, 등록 후에도 수정 가능) */}
                  <td className="survey-manage-col-section">
                    <SectionNameInput value={row.sectionName ?? ""} names={sectionNames} onChange={(v) => updateRow(index, { sectionName: v })} />
                  </td>
                  <td>
                    {row.key === undefined ? (
                      // 긴 질문 문구도 한눈에 보이도록 줄바꿈되는 입력칸
                      <textarea className="survey-manage-input survey-manage-textarea" rows={2} value={row.name} maxLength={300} placeholder="질문 문구를 입력하세요 (최대 300자)" onChange={(e) => updateRow(index, { name: e.target.value })} />
                    ) : (
                      row.name
                    )}
                  </td>
                  {/* 응답 방식 선택 셀(하나 선택으로 바꾸면 최대 개수는 비운다) */}
                  <td className="survey-manage-col-answer">
                    <SurveyDropdown
                      ariaLabel="응답 방식"
                      value={row.answerType ?? "SINGLE"}
                      options={ANSWER_TYPE_OPTIONS}
                      onChange={(v) => updateRow(index, v === "MULTI" ? { answerType: v } : { answerType: v, maxSelect: "" })}
                    />
                  </td>
                  {/* 복수 선택 최대 개수 셀: 여러 개 선택일 때만 입력칸, 나머지는 "-"만 표시(커서가 가지 않게) */}
                  <td className="survey-manage-col-max">
                    {row.answerType === "MULTI" ? (
                      <input
                        type="number"
                        className="survey-manage-input"
                        aria-label="최대 개수"
                        min={2}
                        max={MAX_SELECT_LIMIT}
                        placeholder="제한 없음"
                        value={row.maxSelect ?? ""}
                        onChange={(e) => updateRow(index, { maxSelect: e.target.value })}
                      />
                    ) : (
                      <span className="survey-manage-max-none">-</span>
                    )}
                  </td>
                  <td className="survey-manage-col-use">
                    <SurveyDropdown ariaLabel="사용여부" value={row.useYn} options={USE_YN_OPTIONS} onChange={(v) => updateRow(index, { useYn: v })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>,
    document.body
  );
}

type SurveyBulkSaveModalProps = {
  open: boolean;
  typeName: string;
  accountCount: number;
  existingCount: number;
  year: number;
  quarter: number;
  onSaveOne: () => void;
  onSaveAll: () => void;
  onCancel: () => void;
};

// 요양원·산업체·학교 템플릿 저장 시 같은 유형 전체에 일괄 저장할지 묻는 모달
function SurveyBulkSaveModal({
  open,
  typeName,
  accountCount,
  existingCount,
  year,
  quarter,
  onSaveOne,
  onSaveAll,
  onCancel,
}: SurveyBulkSaveModalProps) {
  // ESC로 취소·포커스 이동용 모달 배경 ref
  const dialogRef = useModalEscape(open, onCancel);

  if (!open || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    // 일괄 저장 확인 모달 배경 오버레이
    <div ref={dialogRef} tabIndex={-1} className="survey-manage-modal-backdrop" role="dialog" aria-modal="true" aria-label={`${typeName} 전체 일괄 저장`}>
      {/* 일괄 저장 확인 모달 본문 */}
      <div className="survey-manage-modal survey-manage-modal-narrow">
        <h2 className="survey-manage-modal-title">{typeName} 전체 일괄 저장</h2>
        {/* 일괄 저장 대상 건수 및 덮어쓰기 안내 */}
        <p className="survey-manage-bulk-text">
          {typeName} {accountCount}곳에 같은 템플릿을 일괄 저장하시겠습니까? 이미 {year}년 {quarter}분기 템플릿이 있는 {existingCount}곳은 덮어씁니다.
        </p>
        {/* 저장 방식 선택 버튼 영역 */}
        <div className="survey-manage-bulk-actions">
          <button type="button" className="survey-manage-btn" onClick={onSaveOne}>이 거래처만 저장</button>
          <button type="button" className="survey-manage-btn survey-manage-btn-primary" onClick={onSaveAll}>{typeName} 전체 일괄 저장</button>
          <button type="button" className="survey-manage-btn" onClick={onCancel}>취소</button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// 거래처명을 입력해 고르는 자동완성 입력칸

// ===== 설문통계 탭 =====

// 막대 목록에서 처음 보여 줄 줄 수(넘으면 더보기)
const STATS_TOP = 8;
// 숫자 척도 분포 막대의 점수별 초록 농도(낮은 점수 연함 → 높은 점수 진함)
const SCORE_SHADES = ["#e3ebd6", "#c2d4a8", "#93b273", "#5b7e44", "#27391c"];

// 보기 순서(0부터)를 5단계 농도 번호로 바꾸는 함수(보기가 4개·7개여도 처음은 가장 연하고 끝은 가장 진하게)
const shadeOf = (index: number, total: number) => SCORE_SHADES[total <= 1 ? 4 : Math.round((index * 4) / (total - 1))];

// 응답 수 순위 막대 목록: 많은 순서로 받은 줄을 그리며, 가장 많은 줄(동점 포함)만 진하게 칠한다
function SurveyStatsBars({ rows, base, unit }: { rows: { key: string; label: string; count: number }[]; base: number; unit: string }) {
  // 8줄을 넘는 목록의 펼침 여부
  const [expanded, setExpanded] = useState(false);
  const max = rows.reduce((m, r) => Math.max(m, r.count), 0);
  return (
    <>
      <ol className="survey-stats-bars">
        {rows.map((r, index) => (
          <li
            key={r.key}
            className={[
              "survey-stats-bar",
              max > 0 && r.count === max ? "is-top" : "",
              !expanded && index >= STATS_TOP ? "is-collapsed" : "",
            ].filter(Boolean).join(" ")}
          >
            <span className="survey-stats-bar-label" title={r.label}>{r.label}</span>
            {/* 막대 길이는 가장 많은 줄을 끝까지로 본 상대 길이 */}
            <span className="survey-stats-bar-track" aria-hidden="true">
              <span className="survey-stats-bar-fill" style={{ width: `${max > 0 ? (r.count / max) * 100 : 0}%` }} />
            </span>
            <span className="survey-stats-bar-value">
              <strong>{r.count}</strong>
              {unit}
              <em>{percentOf(r.count, base)}%</em>
            </span>
          </li>
        ))}
      </ol>
      {rows.length > STATS_TOP && (
        <button type="button" className="survey-stats-more" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          {expanded ? "접기" : `나머지 ${rows.length - STATS_TOP}개 보기`}
        </button>
      )}
    </>
  );
}

// 숫자 척도 문항 통계: 큰 평균 점수 + 점수별 100% 누적 막대 + 범례(보기·응답 수·비율)
function SurveyStatsScale({ q }: { q: SurveyStatsQuestion }) {
  const answered = q.options.reduce((sum, o) => sum + o.count, 0);
  const maxScore = q.options.reduce((m, o) => Math.max(m, o.score ?? 0), 0);
  return (
    <div className="survey-stats-scale">
      {/* 평균 점수 */}
      <p className="survey-stats-score">
        <strong>{q.average == null ? "-" : q.average.toFixed(1)}</strong>
        <span>/ {maxScore}점</span>
      </p>
      {/* 점수별 분포 누적 막대(응답이 있는 점수만 칸을 차지) */}
      <div
        className="survey-stats-stack"
        role="img"
        aria-label={q.options.map((o) => `${o.detailName} ${o.count}명`).join(", ")}
      >
        {q.options.map((o, i) =>
          o.count > 0 ? (
            <span key={o.categoryDetailKey} style={{ width: `${percentOf(o.count, answered)}%`, background: shadeOf(i, q.options.length) }} />
          ) : null
        )}
      </div>
      {/* 범례: 보기 수만큼 한 줄로 나눈 칸(색 + 보기 이름 / 응답 수·비율) */}
      <ul className="survey-stats-legend" style={{ gridTemplateColumns: `repeat(${q.options.length}, minmax(0, 1fr))` }}>
        {q.options.map((o, i) => (
          <li key={o.categoryDetailKey}>
            <span className="survey-stats-legend-name">
              <i style={{ background: shadeOf(i, q.options.length) }} aria-hidden="true" />
              {o.detailName}
            </span>
            <span className="survey-stats-legend-value">
              <strong>{o.count}</strong>명<em>{percentOf(o.count, answered)}%</em>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 문항 하나의 통계 카드: 제목·응답 수, 숫자 척도는 평균·분포, 그 외는 응답 수 순위, 아래에 직접 입력 글·시군구
function SurveyStatsQuestionCard({ q, no }: { q: SurveyStatsQuestion; no: string }) {
  const region = q.answerType === "REGION";
  return (
    <article className="survey-stats-card">
      <header className="survey-stats-q-head">
        <span className="survey-stats-q-no">{no}</span>
        <h4 className="survey-stats-q-title">{q.itemContent}</h4>
        <span className="survey-stats-q-meta">
          {q.answerType === "MULTI" ? "여러 개 선택 · " : ""}응답 {q.respondents}명
        </span>
      </header>
      {q.scored ? (
        <SurveyStatsScale q={q} />
      ) : (
        <SurveyStatsBars
          rows={q.options.map((o) => ({ key: String(o.categoryDetailKey), label: o.detailName, count: o.count }))}
          base={q.respondents}
          unit="명"
        />
      )}
      {/* 직접 입력 글(기타·약물명 등) 또는 지역 시·군·구, 많이 나온 순서 */}
      {q.inputs.length > 0 && (
        <div className="survey-stats-inputs">
          <span className="survey-stats-inputs-label">{region ? "시·군·구" : "직접 입력"}</span>
          <ul>
            {q.inputs.map((input) => (
              <li key={`${input.option}\n${input.text}`}>
                {region ? `${input.option} ${input.text}` : input.text}
                {input.count > 1 && <b>{input.count}</b>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

// 설문통계 탭: 거래처(전체 포함)·연도·분기를 골라 응답 요약과 문항별 통계를 보여 주는 화면
function SurveyStatsPanel({
  accounts,
  yearOptions,
  initialYear,
  initialQuarter,
}: {
  accounts: SurveyAccount[];
  yearOptions: number[];
  initialYear: number;
  initialQuarter: number;
}) {
  // 통계 대상 거래처(ALL은 체험판을 뺀 전체)와 연도·분기
  const [accountId, setAccountId] = useState("ALL");
  const [year, setYear] = useState(initialYear);
  const [quarter, setQuarter] = useState(initialQuarter);
  // 조회한 통계, 조회 중 여부, 조회 실패 문구
  const [stats, setStats] = useState<SurveyStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  // 마지막으로 보낸 조회 번호(선택을 빨리 바꿀 때 늦게 온 이전 응답 무시)
  const requestRef = useRef(0);

  // 거래처·연도·분기가 바뀔 때마다 통계를 다시 조회
  useEffect(() => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError("");
    setExportError("");
    const query = new URLSearchParams({ accountId, year: String(year), quarter: String(quarter) });
    surveyManageFetch<SurveyStatsResponse>(`stats?${query}`)
      .then((data) => {
        if (requestRef.current === requestId) setStats(data);
      })
      .catch((e) => {
        if (requestRef.current !== requestId) return;
        setStats(null);
        setError(e instanceof Error ? e.message : "통계를 불러오지 못했습니다.");
      })
      .finally(() => {
        if (requestRef.current === requestId) setLoading(false);
      });
  }, [accountId, year, quarter]);

  const accountOptions = [
    { value: "ALL", label: "전체 거래처 (체험판 제외)" },
    ...accounts.map((a) => ({ value: a.accountId, label: a.accountType === 0 ? a.accountName : `[${a.accountTypeName}] ${a.accountName}` })),
  ];
  const scopeName = accountOptions.find((o) => o.value === accountId)?.label ?? "";
  const quarterLabel = quarter === 0 ? "전체 분기" : `${quarter}분기`;
  const periodLabel = `${year}년 ${quarterLabel}`;
  const canOutput = !loading && !error && stats?.accountId === accountId && stats.year === year && stats.quarter === quarter;

  // 문항을 대분류별로 묶고 번호를 붙인다(대분류가 바뀌는 곳에서 새 묶음, 번호는 1-1 형식)
  const groups = useMemo(() => {
    const result: SurveyStatsGroup[] = [];
    let index = 0;
    (stats?.questions ?? []).forEach((q) => {
      const title = q.sectionName?.trim() || null;
      const last = result[result.length - 1];
      if (!last || last.title !== title) result.push({ title, items: [] });
      index += 1;
      const group = result[result.length - 1];
      group.items.push({ q, no: title ? `${result.filter((g) => g.title).length}-${group.items.length + 1}` : String(index) });
    });
    return result;
  }, [stats]);

  // 현재 조회 범위의 통계를 엑셀로 다운로드한다
  const handleExport = async () => {
    if (!canOutput || !stats || exporting) return;
    setExporting(true);
    setExportError("");
    try {
      const buffer = await createSurveyStatsWorkbook(stats, groups, `${periodLabel} · ${scopeName}`);
      const file = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(file);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `설문통계_${year}년_${quarterLabel.replaceAll(" ", "")}.xlsx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExportError("엑셀 파일을 만들지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setExporting(false);
    }
  };

  const platforms = stats?.platforms ?? {};
  return (
    <div className="survey-stats" aria-busy={loading}>
      {/* 통계 대상 선택 줄: 지금 보고 있는 범위(좌) + 거래처·연도·분기(우) */}
      <div className="survey-manage-toolbar">
        <h2 className="survey-stats-print-title">설문통계</h2>
        <p className="survey-stats-scope">
          {periodLabel} · <strong>{scopeName}</strong>
        </p>
        <div className="survey-manage-toolbar-right">
          <label className="survey-manage-sr-only" htmlFor="survey-stats-account">통계 거래처</label>
          <AccountAutocomplete id="survey-stats-account" options={accountOptions} value={accountId} onChange={setAccountId} />
          <SurveyDropdown
            ariaLabel="통계 연도"
            variant="pill"
            value={String(year)}
            options={yearOptions.map((y) => ({ value: String(y), label: `${y}년` }))}
            onChange={(v) => setYear(Number(v))}
          />
          <SurveyDropdown
            ariaLabel="통계 분기"
            variant="pill"
            value={String(quarter)}
            options={[
              { value: "0", label: "전체 분기" },
              ...[1, 2, 3, 4].map((q) => ({ value: String(q), label: `${q}분기` })),
            ]}
            onChange={(v) => setQuarter(Number(v))}
          />
          <button type="button" className="survey-manage-btn" onClick={() => void handleExport()} disabled={!canOutput || exporting}>
            {exporting ? "엑셀 생성 중…" : "엑셀 다운로드"}
          </button>
          <button type="button" className="survey-manage-btn" onClick={() => window.print()} disabled={!canOutput}>인쇄</button>
        </div>
      </div>
      {exportError && <p className="survey-stats-export-error" role="alert">{exportError}</p>}

      {/* 응답 요약 띠: 응답 수 / 웹 링크 / 앱 / 마지막 응답 */}
      <section className="survey-stats-summary" aria-label="응답 요약">
        <div className="survey-stats-kpi is-main">
          <span className="survey-stats-kpi-label">전체 응답</span>
          <strong className="survey-stats-kpi-value">
            {stats?.total ?? 0}
            <small>건</small>
          </strong>
        </div>
        <div className="survey-stats-kpi">
          <span className="survey-stats-kpi-label">보호자 링크(웹)</span>
          <strong className="survey-stats-kpi-value">
            {platforms.WEB ?? 0}
            <small>건</small>
          </strong>
        </div>
        <div className="survey-stats-kpi">
          <span className="survey-stats-kpi-label">앱</span>
          <strong className="survey-stats-kpi-value">
            {platforms.APP ?? 0}
            <small>건</small>
          </strong>
        </div>
        <div className="survey-stats-kpi">
          <span className="survey-stats-kpi-label">마지막 응답</span>
          <strong className="survey-stats-kpi-value is-date">{stats?.lastRegDt ?? "-"}</strong>
        </div>
      </section>

      {/* 통계 본문: 불러오는 중 / 실패 / 응답 없음 / 거래처별 응답 수 + 대분류별 문항 통계 */}
      {loading && !stats ? (
        <div className="survey-stats-empty">통계를 불러오는 중입니다</div>
      ) : error ? (
        <div className="survey-stats-empty is-error">{error}</div>
      ) : !stats || stats.total === 0 ? (
        <div className="survey-stats-empty">
          <strong>{quarter === 0 ? "이 연도에 저장된 응답이 없습니다" : "이 분기에 저장된 응답이 없습니다"}</strong>
          <span>설문관리 탭에서 링크를 복사해 보호자에게 보내면 응답이 여기에 모입니다.</span>
        </div>
      ) : (
        <div className={loading ? "survey-stats-body is-loading" : "survey-stats-body"}>
          {/* 전체 통계일 때 거래처별 응답 수 순위 */}
          {stats.accountId === "ALL" && stats.accounts.length > 0 && (
            <section className="survey-stats-section">
              <header className="survey-stats-section-head">
                <h3 className="survey-stats-section-title">거래처별 응답 수</h3>
                <span className="survey-stats-section-meta">{stats.accounts.length}곳</span>
              </header>
              <article className="survey-stats-card">
                <SurveyStatsBars
                  rows={stats.accounts.map((a) => ({ key: a.accountId, label: a.accountName, count: a.count }))}
                  base={stats.total}
                  unit="건"
                />
              </article>
            </section>
          )}
          {/* 대분류별 문항 통계 카드 */}
          {groups.map((group, gi) => (
            <section key={`${group.title ?? "기타"}-${gi}`} className="survey-stats-section">
              {group.title && (
                <header className="survey-stats-section-head">
                  <h3 className="survey-stats-section-title">{group.title}</h3>
                  <span className="survey-stats-section-meta">{group.items.length}문항</span>
                </header>
              )}
              <div className="survey-stats-grid">
                {group.items.map(({ q, no }) => (
                  <SurveyStatsQuestionCard key={q.itemKey} q={q} no={no} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

// ERP 거래처 검색과 같은 방식: 입력한 글자가 포함된 거래처만 보여 주고, Enter는 이름 일치 → 첫 번째 결과 순으로 선택
function AccountAutocomplete({
  id,
  options,
  value,
  onChange,
}: {
  id: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const listId = `${id}-list`;
  const listRef = useRef<HTMLUListElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const selectedLabel = options.find((o) => o.value === value)?.label ?? "";
  // 입력칸 글자, 목록 열림 여부, 키보드로 가리키는 결과 순번
  const [input, setInput] = useState(selectedLabel);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  // 선택 거래처가 바뀌거나 목록을 늦게 받아오면 입력칸을 거래처명으로 맞춘다.
  useEffect(() => setInput(selectedLabel), [selectedLabel]);

  // 키보드로 가리키는 결과가 목록 밖이면 보이게 스크롤
  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  // 입력칸이 선택된 거래처명 그대로면 전체, 아니면 입력값이 포함된 거래처만 보여 준다.
  const query = input.trim().toLowerCase();
  const filtered = !query || input === selectedLabel ? options : options.filter((o) => o.label.toLowerCase().includes(query));

  // 결과 하나를 선택하고 목록을 닫는다.
  const choose = (option: { value: string; label: string }) => {
    if (option.value !== value) onChange(option.value);
    setInput(option.label);
    setOpen(false);
  };

  // 선택 없이 빠져나가면 입력칸을 현재 거래처명으로 되돌린다(선택은 그대로 유지).
  const cancel = () => {
    setInput(selectedLabel);
    setOpen(false);
  };

  // 방향키로 결과 이동, Enter로 선택, ESC로 닫기
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((prev) => Math.min(Math.max(prev + step, 0), Math.max(filtered.length - 1, 0)));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const exact = filtered.find((o) => o.label.toLowerCase() === query);
      const target = exact ?? filtered[active];
      if (target) choose(target);
    } else if (e.key === "Escape") {
      cancel();
    }
  };

  return (
    <div className="survey-manage-account-select">
      <input
        ref={inputRef}
        id={id}
        className="survey-manage-account-input"
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder="거래처명을 입력"
        value={input}
        onFocus={(e) => {
          e.target.select();
          setActive(0);
          setOpen(true);
        }}
        onChange={(e) => {
          setInput(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onBlur={cancel}
        onKeyDown={handleKeyDown}
      />

      {/* 입력 글 지우기(X): 글을 비우고 목록을 열어 바로 다시 검색, 고르지 않고 나가면 기존 거래처명으로 돌아감 */}
      {input && (
        <button
          type="button"
          className="survey-manage-account-clear"
          aria-label="거래처 검색어 지우기"
          tabIndex={-1}
          // 입력칸 포커스가 먼저 빠지지 않도록 mousedown에서 처리
          onMouseDown={(e) => {
            e.preventDefault();
            setInput("");
            setActive(0);
            setOpen(true);
            inputRef.current?.focus();
          }}
        >
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      )}

      {/* 드롭다운 열기·닫기 화살표(닫힘 ▼, 열림 ▲) */}
      <button
        type="button"
        className={open ? "survey-manage-account-toggle is-open" : "survey-manage-account-toggle"}
        aria-label={open ? "거래처 목록 닫기" : "거래처 목록 열기"}
        tabIndex={-1}
        // 입력칸 포커스가 먼저 빠지지 않도록 mousedown에서 처리
        onMouseDown={(e) => {
          e.preventDefault();
          if (open) {
            inputRef.current?.blur();
          } else {
            inputRef.current?.focus();
          }
        }}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {/* 거래처 검색 결과 목록 */}
      {open && (
        <ul id={listId} ref={listRef} className="survey-manage-account-list" role="listbox">
          {filtered.length === 0 ? (
            <li className="survey-manage-account-empty">검색 결과가 없습니다.</li>
          ) : (
            filtered.map((option, index) => (
              <li
                key={option.value}
                role="option"
                aria-selected={option.value === value}
                className={[
                  "survey-manage-account-option",
                  index === active ? "is-active" : "",
                  option.value === value ? "is-selected" : "",
                ].filter(Boolean).join(" ")}
                // 입력칸 blur보다 먼저 선택되도록 mousedown에서 처리
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(option);
                }}
                onMouseEnter={() => setActive(index)}
              >
                {option.label}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

// 저장이 끝날 때까지 화면 전체를 덮어 다른 조작을 막는 가림막(ERP 로딩 화면과 같은 로고·문구 모양)
// text: 안내 문구(저장 중 / 불러오는 중)
function SurveySavingOverlay({ open, text }: { open: boolean; text: string }) {
  // 브라우저에 붙은 뒤에만 가림막을 그리기 위한 표시(서버 렌더링 결과와 어긋나지 않게)
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // 가림막이 뜨면 입력 중이던 칸의 포커스를 풀어 키보드 입력도 막는다.
  useEffect(() => {
    if (open && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, [open]);

  if (!mounted) {
    return null;
  }

  // 닫혀 있어도 숨긴 채로 붙여 두어 로고를 한 번만 받아 두고, 저장 시작 즉시 로고까지 보이게 한다.
  return createPortal(
    <div
      className={open ? "survey-manage-saving" : "survey-manage-saving is-hidden"}
      role="alertdialog"
      aria-modal="true"
      aria-live="assertive"
      aria-label={text}
      aria-hidden={!open}
    >
      {/* 저장 중 안내 카드: 튀는 로고 + 문구와 차례로 튀는 점 */}
      <div className="survey-manage-saving-card">
        <TheFullLogo className="survey-manage-saving-logo" width={200} height={63} priority />
        <p className="survey-manage-saving-text">
          {text}
          <span className="survey-manage-saving-dots" aria-hidden="true"><i /><i /><i /></span>
        </p>
      </div>
    </div>,
    document.body
  );
}

// 버튼·입력칸 위치 기준으로 화면 위에 띄울 선택 목록 위치를 계산하는 함수
// 아래에 목록이 다 들어가지 않고 위 공간이 더 넓으면 위로 열고, 목록 높이는 여는 쪽 남은 공간에 맞춰 줄인다
const panelPosition = (rect: DOMRect): React.CSSProperties => {
  const width = Math.min(Math.max(rect.width, 180), 520, window.innerWidth - 16);
  const left = Math.min(Math.max(rect.left, 8), window.innerWidth - width - 8);
  // 목록 최대 높이(CSS max-height), 목록 안쪽 여백+테두리, 버튼과의 간격+화면 끝 여백
  const PANEL_MAX = 300;
  const PANEL_CHROME = 14;
  const EDGE_GAP = 14;
  const below = window.innerHeight - rect.bottom - EDGE_GAP;
  const above = rect.top - EDGE_GAP;
  const openUp = below < PANEL_MAX + PANEL_CHROME && above > below;
  const maxHeight = Math.max(Math.min(PANEL_MAX, (openUp ? above : below) - PANEL_CHROME), 80);
  return openUp
    ? { left, width, maxHeight, bottom: window.innerHeight - rect.top + 6 }
    : { left, width, maxHeight, top: rect.bottom + 6 };
};

// 항목 관리의 대분류 입력칸: 직접 입력하거나, 이미 쓴 대분류를 설문관리 드롭다운과 같은 모양의 목록에서 고른다
function SectionNameInput({ value, names, onChange }: { value: string; names: string[]; onChange: (value: string) => void }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  // 목록 열림 여부, 키보드로 가리키는 순번(-1은 없음), 목록 위치
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<React.CSSProperties>({});
  // 입력한 글자가 들어간 대분류만 보여 준다(입력값과 똑같은 이름은 뺀다)
  const query = value.trim();
  const filtered = names.filter((name) => name !== query && name.includes(query));
  const showList = open && filtered.length > 0;

  // 입력칸 아래(공간이 모자라면 위)에 목록을 여는 함수
  const openList = () => {
    const rect = inputRef.current?.getBoundingClientRect();
    if (rect) setPos(panelPosition(rect));
    setActive(-1);
    setOpen(true);
  };

  // 목록에서 대분류를 골라 입력칸에 채우는 함수
  const choose = (name: string) => {
    onChange(name);
    setOpen(false);
  };

  // 열려 있는 동안 목록 밖 스크롤·창 크기 변경이면 닫는다(입력을 이어 가면 다시 열림)
  useEffect(() => {
    if (!open) return;
    // 입력칸 자체의 글자 스크롤(지우기·긴 글 입력)은 바깥 스크롤이 아니므로 무시한다
    const onScroll = (e: Event) => {
      if (e.target === inputRef.current) return;
      if (!panelRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  // 키보드로 가리킨 대분류가 목록 밖이면 보이게 스크롤
  useEffect(() => {
    if (active >= 0) panelRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  // 방향키로 목록 이동, Enter로 고르기, ESC로 목록만 닫기
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!showList) return openList();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((prev) => Math.min(Math.max(prev + step, 0), filtered.length - 1));
    } else if (e.key === "Enter" && showList && filtered[active]) {
      e.preventDefault();
      choose(filtered[active]);
    } else if (e.key === "Escape" && showList) {
      // 열린 목록을 닫는 ESC는 처리됨으로 표시해 모달 ESC 닫기가 함께 일어나지 않게 한다
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <>
      {/* 입력칸 + 드롭다운과 같은 화살표(화살표를 눌러도 입력칸이 눌려 목록이 열림) */}
      <div className={open ? "survey-manage-combo is-open" : "survey-manage-combo"}>
        <input
          ref={inputRef}
          className="survey-manage-input"
          type="text"
          role="combobox"
          aria-label="대분류"
          aria-expanded={showList}
          aria-autocomplete="list"
          autoComplete="off"
          maxLength={50}
          placeholder="없음"
          value={value}
          onFocus={openList}
          onChange={(e) => {
            onChange(e.target.value);
            if (!open) openList();
            setActive(-1);
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={handleKeyDown}
        />
        {/* 대분류 지우기(X): 비우면 대분류 없음, 입력칸을 그대로 두고 목록을 열어 바로 다시 고를 수 있게 한다 */}
        {value && (
          <button
            type="button"
            className="survey-manage-account-clear survey-manage-combo-clear"
            aria-label="대분류 지우기"
            tabIndex={-1}
            // 입력칸 포커스가 먼저 빠지지 않도록 mousedown에서 처리
            onMouseDown={(e) => {
              e.preventDefault();
              onChange("");
              inputRef.current?.focus();
              openList();
            }}
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
        <svg className="survey-manage-dd-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </div>
      {/* 이미 쓴 대분류 목록(설문관리 드롭다운 목록과 같은 모양, 화면 위에 띄움) */}
      {showList &&
        createPortal(
          <div ref={panelRef} className="survey-manage-dd-panel" style={pos} role="listbox" aria-label="대분류 목록">
            {filtered.map((name, index) => (
              <div
                key={name}
                data-index={index}
                role="option"
                aria-selected={index === active}
                className={index === active ? "survey-manage-dd-option is-active" : "survey-manage-dd-option"}
                // 입력칸 blur보다 먼저 고르도록 mousedown에서 처리
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(name);
                }}
                onMouseEnter={() => setActive(index)}
              >
                <span className="survey-manage-dd-option-text">{name}</span>
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}

// 설문관리 공통 드롭다운: 버튼 + 화면 위에 뜨는 선택 목록(표·모달 스크롤에 잘리지 않게 body에 띄운다)
type DropdownOption = { value: string; label: string; muted?: boolean };

function SurveyDropdown({
  ariaLabel,
  value,
  options,
  onChange,
  placeholder = "선택",
  variant = "box",
}: {
  ariaLabel: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  variant?: "box" | "pill";
}) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  // 목록 열림 여부, 키보드로 가리키는 순번, 목록 위치
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<React.CSSProperties>({});
  const selected = options.find((o) => o.value === value);
  // 가리키는 선택지가 보이도록 목록을 스크롤할지 여부
  // 목록을 열 때·키보드로 옮길 때만 true로 둔다(마우스를 올려 가리킨 것은 스크롤하지 않아 목록이 움직이지 않는다)
  const scrollToActiveRef = useRef(false);

  // 버튼 위치 기준으로 목록 위치 계산
  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) setPos(panelPosition(rect));
  }, []);

  // 목록을 여는 함수(선택된 값이 있으면 그 위치부터 가리킨다)
  const openList = () => {
    place();
    scrollToActiveRef.current = true;
    setActive(Math.max(options.findIndex((o) => o.value === value), 0));
    setOpen(true);
  };

  // 값을 고르고 목록을 닫는 함수
  const choose = (option: DropdownOption) => {
    if (option.value !== value) onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  // 열려 있는 동안 바깥 클릭·스크롤·창 크기 변경이면 닫는다(목록 안 스크롤은 제외)
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!triggerRef.current?.contains(t) && !panelRef.current?.contains(t)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (!panelRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  // 목록을 열거나 키보드로 옮겨 가리킨 선택지가 목록 밖이면 보이게 스크롤(마우스 호버로 바뀐 경우는 그대로 둔다)
  useEffect(() => {
    if (!open || !scrollToActiveRef.current) return;
    scrollToActiveRef.current = false;
    panelRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  // 방향키·Enter·Space로 열고 고르기, ESC·Tab으로 닫기
  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      const next = Math.min(Math.max(active + step, 0), options.length - 1);
      if (next !== active) {
        scrollToActiveRef.current = true;
        setActive(next);
      }
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (options[active]) choose(options[active]);
    } else if (e.key === "Escape" || e.key === "Tab") {
      // 열린 목록을 닫는 ESC는 처리됨으로 표시해 모달 ESC 닫기가 함께 일어나지 않게 한다
      if (e.key === "Escape") e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <>
      {/* 드롭다운 버튼: 선택값(없으면 안내 문구) + 화살표 */}
      <button
        ref={triggerRef}
        type="button"
        className={[
          "survey-manage-dd",
          variant === "pill" ? "is-pill" : "",
          open ? "is-open" : "",
          !selected ? "is-empty" : "",
        ].filter(Boolean).join(" ")}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={selected?.label}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={handleKeyDown}
      >
        <span className="survey-manage-dd-text">{selected ? selected.label : placeholder}</span>
        <svg className="survey-manage-dd-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {/* 선택 목록(화면 위에 띄움) */}
      {open &&
        createPortal(
          <div ref={panelRef} className="survey-manage-dd-panel" style={pos} role="listbox" aria-label={ariaLabel}>
            {options.length === 0 && <div className="survey-manage-dd-empty">선택할 항목이 없습니다</div>}
            {options.map((option, index) => (
              <div
                key={option.value}
                data-index={index}
                role="option"
                aria-selected={option.value === value}
                className={[
                  "survey-manage-dd-option",
                  index === active ? "is-active" : "",
                  option.value === value ? "is-selected" : "",
                  option.muted ? "is-muted" : "",
                ].filter(Boolean).join(" ")}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(option)}
              >
                <span className="survey-manage-dd-option-text">{option.label}</span>
                {/* 선택된 값 표시 체크 */}
                {option.value === value && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12l5 5 9-10" />
                  </svg>
                )}
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}

// AI 키 관리 모달에서 다루는 제공사 목록(화면 표시 이름)
const AI_PROVIDERS: { provider: SurveyAiProvider; label: string; placeholder: string }[] = [
  { provider: "OPENAI", label: "OpenAI", placeholder: "sk-로 시작하는 OpenAI API 키" },
  { provider: "CLAUDE", label: "Claude", placeholder: "sk-ant-로 시작하는 Claude API 키" },
];

// 제공사별로 고를 수 있는 모델(값은 API 모델 이름, 이름 옆에 특징)
const AI_MODEL_OPTIONS: Record<SurveyAiProvider, DropdownOption[]> = {
  OPENAI: [
    { value: "gpt-4o-mini", label: "gpt-4o-mini · 빠르고 저렴" },
    { value: "gpt-4.1-mini", label: "gpt-4.1-mini · 저렴, 4o-mini보다 정확" },
    { value: "gpt-5-mini", label: "gpt-5-mini · 중간 가격, 분석 품질 좋음" },
    { value: "gpt-4o", label: "gpt-4o · 비쌈" },
    { value: "gpt-4.1", label: "gpt-4.1 · 비쌈" },
    { value: "gpt-5", label: "gpt-5 · 가장 비쌈, 느림" },
  ],
  CLAUDE: [
    { value: "claude-haiku-5-5", label: "Haiku 5.5 · 빠르고 저렴" },
    { value: "claude-sonnet-5-5", label: "Sonnet 5.5 · 중간 가격, 분석 품질 좋음" },
    { value: "claude-opus-5-5", label: "Opus 5.5 · 가장 비쌈, 가장 정확" },
  ],
};

// 모델 드롭다운 목록: 맨 위 기본 모델 + 제공사 모델 + 목록에 없는 저장값
const aiModelOptions = (provider: SurveyAiProvider, defaultModel: string, current: string): DropdownOption[] => {
  const options = [{ value: "", label: `기본 모델 (${defaultModel})` }, ...AI_MODEL_OPTIONS[provider]];
  return current && !options.some((o) => o.value === current) ? [...options, { value: current, label: current }] : options;
};

// 설문 AI 분석에 쓸 OpenAI·Claude 키를 넣고, 분석에 사용할 제공사를 고르는 모달(지정된 관리자 전용)
// 저장한 키는 다시 내려오지 않고 끝 4자리만 보인다.
function SurveyAiKeyModal({
  open,
  onClose,
  onSaved,
  onBusyChange,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  // 서버에서 받은 키 목록과 기본 모델
  const [data, setData] = useState<SurveyAiKeysResponse | null>(null);
  // 제공사별 새 키 입력값과 모델 입력값(키 입력값은 저장 후 바로 비운다)
  const [keyInputs, setKeyInputs] = useState<Record<SurveyAiProvider, string>>({ OPENAI: "", CLAUDE: "" });
  const [modelInputs, setModelInputs] = useState<Record<SurveyAiProvider, string>>({ OPENAI: "", CLAUDE: "" });
  // 저장 중 여부와 모달 안 오류 문구
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  // ESC 닫기·포커스 이동용 모달 배경 ref
  const dialogRef = useModalEscape(open, onClose, busy);

  // 받은 목록을 화면 상태에 채우는 함수(모델 입력칸은 저장된 모델로)
  const apply = (next: SurveyAiKeysResponse) => {
    setData(next);
    setModelInputs({
      OPENAI: next.keys.find((k) => k.provider === "OPENAI")?.model ?? "",
      CLAUDE: next.keys.find((k) => k.provider === "CLAUDE")?.model ?? "",
    });
  };

  // 열릴 때 키 목록 조회, 닫힐 때 입력한 키를 지운다
  useEffect(() => {
    if (!open) {
      setKeyInputs({ OPENAI: "", CLAUDE: "" });
      setMessage("");
      return;
    }
    surveyManageFetch<SurveyAiKeysResponse>("ai-keys")
      .then(apply)
      .catch((error) => setMessage(error instanceof Error ? error.message : "AI 키를 불러오지 못했습니다."));
  }, [open]);

  // 제공사 키·모델을 저장하는 함수(active가 true면 이 제공사를 설문 분석에 사용)
  const save = async (provider: SurveyAiProvider, active: boolean) => {
    setBusy(true);
    setMessage("");
    try {
      const next = await surveyManageFetch<SurveyAiKeysResponse>("ai-keys", {
        provider,
        apiKey: keyInputs[provider].trim(),
        model: modelInputs[provider].trim(),
        active,
      });
      apply(next);
      setKeyInputs((prev) => ({ ...prev, [provider]: "" }));
      onSaved(active ? "설문 분석에 사용할 AI를 바꿨습니다." : "AI 키를 저장했습니다.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  if (!open || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    // AI 키 관리 모달 배경 오버레이
    <div ref={dialogRef} tabIndex={-1} className="survey-manage-modal-backdrop" role="dialog" aria-modal="true" aria-label="AI 키 관리">
      <div className="survey-manage-modal">
        {/* 모달 상단 제목 및 닫기 버튼 영역 */}
        <div className="survey-manage-modal-head">
          <h2 className="survey-manage-modal-title">AI 키 관리</h2>
          <button type="button" className="survey-manage-btn" onClick={onClose}>닫기</button>
        </div>
        <p className="survey-manage-ai-guide">설문 체험 분석에 쓸 키입니다. 저장한 키는 다시 보이지 않고 끝 4자리만 표시됩니다.</p>
        {message && <p className="survey-manage-modal-message">{message}</p>}

        {/* 제공사별 키 카드 목록 */}
        <div className="survey-manage-ai-list">
          {AI_PROVIDERS.map(({ provider, label, placeholder }) => {
            const saved = data?.keys.find((k) => k.provider === provider);
            const active = saved?.activeYn === "Y";
            return (
              <section key={provider} className={active ? "survey-manage-ai-card is-active" : "survey-manage-ai-card"}>
                {/* 카드 제목: 제공사 이름 + 사용 중 표시 */}
                <div className="survey-manage-ai-card-head">
                  <strong>{label}</strong>
                  {active && <span className="survey-manage-ai-badge">설문 분석에 사용 중</span>}
                </div>
                {/* 저장된 키 정보(끝 4자리·마지막 저장) */}
                {/* 키가 없어도 같은 두 줄 구조라 두 카드 높이가 맞는다 */}
                <dl className="survey-manage-ai-saved">
                  <dt>저장된 키</dt>
                  <dd>{saved ? `····${saved.keyLast4}` : "등록된 키가 없습니다"}</dd>
                  <dt>마지막 저장</dt>
                  <dd>{saved ? `${(saved.modDt ?? saved.regDt ?? "").slice(0, 16)} · ${saved.userId}` : "-"}</dd>
                </dl>
                {/* 새 키·모델 입력 영역 */}
                <label className="survey-manage-ai-field">
                  <span>{saved ? "새 API 키 (바꿀 때만 입력)" : "API 키"}</span>
                  <input
                    className="survey-manage-input"
                    type="password"
                    autoComplete="new-password"
                    spellCheck={false}
                    placeholder={placeholder}
                    value={keyInputs[provider]}
                    onChange={(e) => setKeyInputs((prev) => ({ ...prev, [provider]: e.target.value }))}
                  />
                </label>
                <div className="survey-manage-ai-field">
                  <span>모델</span>
                  <SurveyDropdown
                    ariaLabel={`${label} 모델`}
                    value={modelInputs[provider]}
                    options={aiModelOptions(provider, data?.defaultModels[provider] ?? "", modelInputs[provider])}
                    onChange={(v) => setModelInputs((prev) => ({ ...prev, [provider]: v }))}
                  />
                </div>
                {/* 카드 하단 버튼: 이 제공사로 분석 + 저장 */}
                <div className="survey-manage-ai-actions">
                  {saved && !active && (
                    <button type="button" className="survey-manage-btn" disabled={busy} onClick={() => save(provider, true)}>
                      이 키로 분석
                    </button>
                  )}
                  <button
                    type="button"
                    className="survey-manage-btn survey-manage-btn-primary"
                    disabled={busy || (!saved && !keyInputs[provider].trim())}
                    onClick={() => save(provider, false)}
                  >
                    저장
                  </button>
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>,
    document.body
  );
}
