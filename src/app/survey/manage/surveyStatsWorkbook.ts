import type { DataBarRuleType, Row } from "exceljs";
import type { SurveyStatsQuestion, SurveyStatsResponse } from "../types";

export type SurveyStatsGroup = { title: string | null; items: { q: SurveyStatsQuestion; no: string }[] };

// 화면과 엑셀에서 같은 기준으로 응답 비율을 표시한다
export const percentOf = (count: number, base: number) => (base > 0 ? Math.round((count / base) * 1000) / 10 : 0);

const GREEN = "FF27391C";
const LIGHT_GREEN = "FFEEF3E6";
const WHITE = "FFFFFFFF";

// 조회한 요약·거래처별 응답 수·대분류별 문항을 화면 순서대로 엑셀에 담는다
export async function createSurveyStatsWorkbook(stats: SurveyStatsResponse, groups: SurveyStatsGroup[], scope: string) {
  const { Workbook } = await import("exceljs");
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("설문통계", {
    views: [{ state: "normal", showGridLines: false }],
    pageSetup: { paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  sheet.columns = [{ width: 57 }, { width: 19 }, { width: 15 }, { width: 22 }];

  const styleHeader = (row: Row, dark = false) => {
    row.height = 24;
    for (let i = 1; i <= 4; i++) {
      const cell = row.getCell(i);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: dark ? GREEN : LIGHT_GREEN } };
      cell.font = { bold: true, color: { argb: dark ? WHITE : GREEN } };
      cell.alignment = { vertical: "middle", wrapText: true };
    }
  };

  const addBand = (title: string, dark = false, height = 24) => {
    const row = sheet.addRow([title]);
    sheet.mergeCells(row.number, 1, row.number, 4);
    styleHeader(row, dark);
    row.height = height;
  };

  const addCount = (label: string, count: number, base: number, unit: string, score?: number) => {
    const row = sheet.addRow([label, count, percentOf(count, base) / 100, score]);
    row.getCell(1).alignment = { vertical: "middle", wrapText: true };
    row.getCell(2).numFmt = `#,##0"${unit}"`;
    row.getCell(3).numFmt = "0.0%";
  };

  // 응답 수 열에 화면의 순위 막대처럼 가장 큰 값 기준으로 분포를 표시한다
  const addCountBars = (start: number, rows: { count: number }[]) => {
    if (!rows.some((row) => row.count > 0)) return;
    const rule: DataBarRuleType & { color: { argb: string } } = {
      type: "dataBar",
      priority: 1,
      cfvo: [{ type: "num", value: 0 }, { type: "max" }],
      color: { argb: "FFB9CDA1" },
    };
    sheet.addConditionalFormatting({ ref: `B${start}:B${start + rows.length - 1}`, rules: [rule] });
  };

  addBand("설문통계", true);
  addBand(scope);
  styleHeader(sheet.addRow(["전체 응답", "보호자 링크(웹)", "앱", "마지막 응답"]));
  const summary = sheet.addRow([stats.total, stats.platforms.WEB ?? 0, stats.platforms.APP ?? 0, stats.lastRegDt ?? "-"]);
  for (let i = 1; i <= 3; i++) summary.getCell(i).numFmt = '#,##0"건"';

  if (stats.total === 0) addBand("선택한 기간에 저장된 응답이 없습니다.");

  if (stats.accounts.length > 0) {
    sheet.addRow([]);
    addBand(`거래처별 응답 수 · ${stats.accounts.length}곳`, true);
    const header = sheet.addRow(["거래처", "응답 수", "비율"]);
    styleHeader(header);
    stats.accounts.forEach((account) => addCount(account.accountName, account.count, stats.total, "건"));
    addCountBars(header.number + 1, stats.accounts);
  }

  for (const group of groups) {
    if (group.title) {
      sheet.addRow([]);
      addBand(`${group.title} · ${group.items.length}문항`, true);
    }
    for (const { q, no } of group.items) {
      sheet.addRow([]);
      const meta = q.answerType === "MULTI" ? "여러 개 선택 · " : "";
      const title = `${no}. ${q.itemContent} · ${meta}응답 ${q.respondents}명`;
      addBand(title, false, Math.max(24, Math.ceil(title.length / 45) * 16));
      if (q.scored) {
        const maxScore = q.options.reduce((max, option) => Math.max(max, option.score ?? 0), 0);
        const average = sheet.addRow(["평균 점수", q.average ?? "-", undefined, `최고 ${maxScore}점`]);
        average.getCell(2).numFmt = "0.0";
      }
      const base = q.scored ? q.options.reduce((sum, option) => sum + option.count, 0) : q.respondents;
      const header = sheet.addRow(["보기", "응답 수", "비율", q.scored ? "점수" : undefined]);
      styleHeader(header);
      q.options.forEach((option) => addCount(option.detailName, option.count, base, "명", option.score));
      addCountBars(header.number + 1, q.options);

      if (q.inputs.length > 0) {
        const region = q.answerType === "REGION";
        styleHeader(sheet.addRow([region ? "시·군·구" : "직접 입력", "응답 수", undefined, region ? undefined : "보기"]));
        for (const input of q.inputs) {
          const row = sheet.addRow([region ? `${input.option} ${input.text}` : input.text, input.count, undefined, region ? undefined : input.option]);
          row.getCell(1).alignment = { vertical: "middle", wrapText: true };
          row.getCell(2).numFmt = '#,##0"명"';
        }
      }
    }
  }
  return workbook.xlsx.writeBuffer();
}
