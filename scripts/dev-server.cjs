#!/usr/bin/env node
// 로컬 개발 서버 실행 스크립트
// certs/에 mkcert 인증서가 있으면 HTTPS, 없으면 HTTP로 띄운다.
// (the_full이 PC별 .env.development.local의 HTTPS 설정 유무로 나뉘는 것과 같은 방식, 인증서는 git 제외)
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const projectRoot = process.cwd();
const surveyMode = process.argv.includes("--survey");
const keyPath = path.join("certs", "localhost-key.pem");
const certPath = path.join("certs", "localhost-cert.pem");
const hasCert = !surveyMode && fs.existsSync(path.join(projectRoot, keyPath)) && fs.existsSync(path.join(projectRoot, certPath));

// 앱 설문용 HTTP 서버는 별도 포트와 빌드 폴더를 사용한다.
const nextArgs = ["dev", "-H", "0.0.0.0", "-p", surveyMode ? "48181" : "8181"];
if (hasCert) {
  nextArgs.push("--experimental-https", "--experimental-https-key", keyPath, "--experimental-https-cert", certPath);
}

console.log(surveyMode ? "[dev:survey] 앱 설문용 HTTP 서버를 실행합니다." :
  hasCert ? "[dev] certs/ 인증서 확인 → HTTPS로 실행합니다." : "[dev] certs/ 인증서 없음 → HTTP로 실행합니다.");

const nextBin = require.resolve("next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, ...nextArgs], {
  stdio: "inherit",
  // 파일 변경은 Windows 알림으로 감지한다(1초마다 직접 확인하는 polling은 CPU를 계속 써서 끔)
  env: surveyMode ? {
    ...process.env,
    SURVEY_DEV_DIST_DIR: ".next-survey-dev",
    WEB_API_BASE_URL: process.env.WEB_API_BASE_URL || "http://127.0.0.1:48190/api",
  } : process.env,
});

child.on("exit", (code) => process.exit(code ?? 0));
