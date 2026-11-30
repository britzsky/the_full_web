# 식단 선호 설문 구현 계획

> **에이전트 작업자용:** 필수 하위 스킬: superpowers:subagent-driven-development. 각 단계는 체크박스(`- [ ]`)로 추적.

**목표:**
- **1단계(이번, 로컬):** the_full_web에 두 화면을 만든다.
  - 설문조사 관리자 페이지: 분류·카테고리·항목 마스터와 템플릿 관리
  - 설문조사 체험판: 홈페이지 방문자용, 모바일 우선, 1회 한정
- **2단계(계획만):** thefull-m 앱에 배너를 달아 실제 요양원·학교·산업체 설문으로 연결한다.

**구조:**
- 화면은 the_full_web(Next.js 15 App Router), API는 the_full_web_api(Spring Boot, 8090, `/api`), 테이블은 `the_full_web` 스키마에 둔다.
- 브라우저는 Next 라우트 핸들러만 호출한다. 라우트 핸들러가 권한 확인, 체험 1회 제한, user_id 주입을 맡고 web_api로 중계한다(nginx는 8081 Next로만 보냄).
- AI 분석 결과는 web_api 메모리에 `analysisId`로 30분간 보관한다. 저장 요청은 `analysisId`만 받고, 서버가 보관한 답변과 결과를 넣는다.

**기술 스택:** Next.js 15 / React 19 / TypeScript, Spring Boot 3 + MyBatis(`map-underscore-to-camel-case=true`), MySQL

**문제점 정리:** `the_full_web/docs/guardian-survey-issues.md`

## 확정 사항 (2026-11-20)

- 템플릿은 헤더(거래처·연도·분기 1행)와 상세(1행 = 답변 보기 1개)로 나눈다. 같은 항목의 행끼리 한 문항이 된다.
- 분류·카테고리·항목 마스터는 모든 거래처가 함께 쓴다. DELETE 없이 `use_yn`만 바꾸고, 이름은 등록한 뒤 고치지 않는다.
- 개인정보는 수집하지 않는다(호실·응답자 칼럼 없음). 결과는 거래처별 익명 선호로 쓴다.
- 관리자 페이지 권한: ERP 세션 + `web_position` **S 또는 A**
- **템플릿 거래처 선택 대상:** 체험판(`account_id = 'TRIAL'`), 요양원(`account_type = 1`), 산업체(`4`), 학교(`5`)
- **일괄 저장:** 요양원·산업체·학교 거래처의 템플릿을 저장하면 모달로 묻는다. 예: "요양원 전체(N곳)에 일괄 저장하시겠습니까?" 버튼은 [이 거래처만 저장] / [요양원 전체 일괄 저장] / [취소]이다. 일괄 저장은 같은 유형의 `del_yn = 'N'` 거래처 전부에 같은 연도·분기 템플릿을 덮어쓴다. 체험판은 묻지 않고 바로 저장한다.
- **체험판:** 이번 KST 분기의 TRIAL 템플릿을 보여준다. AI 분석은 **브라우저당 1회**이고 다시 분석은 없다. 결과는 `tb_survey_result`에 `account_id = 'TRIAL'`, `user_id = 'TRIAL_WEB'`로 저장한다.

## 전역 제약

- 거래처 목록은 web_api가 `the_full.tb_account`에서 `account_type IN (1,4,5) AND del_yn = 'N'`으로 크로스 DB 조회한다(선례: `ContactInquiryMapper.xml:203`). 구분명은 1 요양원, 4 산업체, 5 학교이다.
- 등록일자는 `DATE_ADD(NOW(), INTERVAL 9 HOUR)`로 넣는다.
- 관리 화면 등록자는 Next 서버가 `getSessionUserId()`로 넣는다. 브라우저 값은 믿지 않는다.
- 결과 키는 `account_id + year + quarter + yyyyMMddHHmmssSSS`(Asia/Seoul), `VARCHAR(60)`이다. 체험판 예: `TRIAL2026420261120131502123`
- DDL은 승인을 받은 뒤 web_api `src/main/resources/schema.sql` 끝에 `CREATE TABLE IF NOT EXISTS`로 추가한다. 로컬은 기동할 때 자동으로 만들어지고, 운영은 직접 실행한다. ENGINE=InnoDB, `utf8mb4 / utf8mb4_unicode_ci`, 모든 칼럼에 COMMENT를 단다.
- MyBatis XML에서 `<`, `>`를 쓰면 CDATA로 감싼다. 주석·문구는 한글, 파일은 UTF-8로 저장한다.
- OpenAI는 web_api 기존 `openai.api.key`를 쓴다. 모델은 `openai.survey.model` 프로퍼티이고 기본값은 `gpt-4o-mini`이다.
- **체험 1회 판정(Next):** 분석에 성공하면 httpOnly 쿠키 `survey_trial_done=1`(1년)을 심고, 화면은 localStorage `survey_trial_done`도 기록한다. 둘 중 하나라도 있으면 분석을 거절(409)하고 페이지에 "이미 체험하셨습니다"를 보여준다.
- **IP 남용 상한(Next 메모리):** 분석 20회/일/IP. 휴대폰 통신사는 IP를 여러 사람이 같이 쓰므로 1회 판정에는 IP를 쓰지 않는다.
- 커밋은 사용자가 요청할 때만 한다. 빌드·배포는 명령어만 안내한다.

## 검토 포인트

1. **체험 1회 우회:** 쿠키나 localStorage가 있으면 서버와 화면 모두 막는다. 시크릿 창은 막을 수 없다(이슈 문서에 적음). → Task 5 테스트, Task 7 확인 항목
2. **분석 뒤 답변 변경이나 저장 연타:** 저장은 `analysisId`에 묶인 답변으로만 한다. 성공하면 캐시에서 지우고, 다시 저장하면 409를 돌려준다. → Task 4 테스트
3. **일괄 저장 덮어쓰기:** 모달에 "같은 연도·분기 템플릿이 이미 있는 N곳은 덮어씁니다"를 표시한다. 일괄 저장은 한 트랜잭션으로 처리하고, 중간에 실패하면 전부 롤백한다. → Task 3 테스트
4. **분류에 속하지 않는 카테고리, 미사용(N) 마스터:** 서버가 400을 돌려준다. 미사용 보기는 체험판에서 빠지고, 관리 화면에는 "(미사용)"으로 표시한다. → Task 3 테스트
5. **OpenAI 실패, 시간 초과(60초), JSON이 아닌 응답:** 502를 돌려주고 1회 쿠키는 심지 않는다. 실패는 체험 1회로 치지 않는다. → Task 4, 5 테스트

---

## 파일 구조

**the_full_web_api** (`com.thefullweb.api`)
- 수정 `src/main/resources/schema.sql`: 설문 테이블 6개
- 신규 `domain/survey/`: `SurveyCategory`, `SurveyCategoryDetail`, `SurveyItem`, `SurveyTemplateRow`, `SurveyAccount`
- 신규 `dto/survey/`: `SurveyCategorySaveRequest`, `SurveyCategoryDetailSaveRequest`, `SurveyItemSaveRequest`, `SurveyTemplateSaveRequest`, `SurveyAnalyzeRequest`, `SurveyResultSaveRequest`
- 신규 `mapper/SurveyMapper.java`, `resources/mybatis-mapper/SurveyMapper.xml`
- 신규 `service/SurveyService.java`(마스터, 템플릿, 일괄 저장, 체험판 조회, 결과 저장), `service/SurveyAiService.java`, `service/SurveyAnalysisCache.java`
- 신규 `controller/SurveyController.java`(`/survey/manage/**`), `controller/SurveyTrialController.java`(`/survey/trial/**`)
- 테스트 `src/test/java/com/thefullweb/api/service/SurveyServiceTests.java`, `SurveyAiServiceTests.java`, `SurveyAnalysisCacheTests.java`

**the_full_web** (`src/app`)
- 수정 `lib/adminAccess.ts`: `getSurveyManageAccess()`
- 신규 `survey/types.ts`, `survey/surveyStore.ts`(server-only: web_api 중계 `forwardSurveyRequest`, `getTrialSurvey`)
- 신규 `api/survey/[...path]/route.ts`: 허용 경로만 받는 단일 catch-all(권한 확인, 체험판 쿠키·IP 상한 인라인)
- 신규 `survey/manage/page.tsx`, `surveyManageClient.tsx`(마스터·일괄저장 모달과 fetch 헬퍼 포함), `page.css`. ERP 이동은 기존 `/promotion/session` 브리지에 `redirect_path=/survey/manage`
- 신규 `survey/page.tsx`, `survey/surveyTrialClient.tsx`, `survey/page.css`(체험판)
- 수정 `components/Common/headerMenuUtils.ts`, `SiteHeader.tsx`: S/A일 때 "설문관리" 메뉴

## 테이블 (Task 1)

| 테이블 | 칼럼 | 키 |
|---|---|---|
| `tb_survey_category` 분류 | `category_key INT AI`, `category_name VARCHAR(50)`, `use_yn CHAR(1) DEFAULT 'Y'`, `reg_dt DATETIME`, `user_id VARCHAR(40) NULL` | PK, UNIQUE(category_name) |
| `tb_survey_category_detail` 카테고리 | `category_detail_key INT AI`, `category_key INT`, `detail_name VARCHAR(50)`, `use_yn`, `reg_dt`, `user_id` | PK, UNIQUE(category_key, detail_name) |
| `tb_survey_item` 항목 | `item_key INT AI`, `item_content VARCHAR(300)`, `use_yn`, `reg_dt`, `user_id` | PK, UNIQUE(item_content) |
| `tb_survey_template` 템플릿 헤더 | `template_key INT AI`, `account_id VARCHAR(30)`(체험판은 'TRIAL'), `year INT`, `quarter TINYINT`, `reg_dt`, `user_id` | PK, UNIQUE(account_id, year, quarter) |
| `tb_survey_template_detail` 템플릿 상세 | `template_detail_key INT AI`, `template_key`, `item_key`, `category_key`, `category_detail_key`, `sort_no INT`, `reg_dt`, `user_id` | PK, INDEX(template_key) |
| `tb_survey_result` 결과 | `result_key VARCHAR(60)`, `template_key`, `account_id`, `year`, `quarter`, `survey_json LONGTEXT`, `ai_result_json LONGTEXT`, `reg_dt`, `user_id` | PK, INDEX(account_id, year, quarter) |

## API 계약

브라우저 → Next `/api/survey/...` → web_api `/api/survey/...`(같은 경로). JSON은 camelCase이고, 오류는 `{error: "한글 메시지"}`이다.

| 메서드 | 경로 | 요청 | 응답 |
|---|---|---|---|
| GET | `manage/accounts` | – | `{accounts:[{accountId, accountName, accountType(0=체험판,1,4,5), accountTypeName}]}`. 맨 앞은 `{TRIAL, "홈페이지 체험판", 0, "체험판"}` |
| GET / POST | `manage/categories` | POST `{userId, rows:[{categoryKey?, categoryName, useYn}]}` | `{categories:[{categoryKey, categoryName, useYn, regDt, userId}]}` |
| GET / POST | `manage/categories/{categoryKey}/details` | POST `{userId, rows:[{categoryDetailKey?, detailName, useYn}]}` | `{details:[…]}` |
| GET / POST | `manage/items` | POST `{userId, rows:[{itemKey?, itemContent, useYn}]}` | `{items:[…]}` |
| GET | `manage/templates?accountId&year&quarter` | – | `{templateKey\|null, rows:[{templateDetailKey, itemKey, itemContent, itemUseYn, categoryKey, categoryName, categoryUseYn, categoryDetailKey, detailName, detailUseYn, sortNo}]}` |
| GET | `manage/templates/bulk-count?accountType&year&quarter` | – | `{accountCount, existingCount}`(모달 문구용) |
| POST | `manage/templates` | `{userId, accountId, year, quarter, bulkAccountType?: 1\|4\|5, rows:[{itemKey, categoryKey, categoryDetailKey}]}` | `{savedCount}` |
| GET | `trial` | – | `{year, quarter, templateKey, questions:[{itemKey, itemContent, options:[{categoryKey, categoryName, categoryDetailKey, detailName}]}]}` / 404 |
| POST | `trial/analyze` | `{selections:[{itemKey, categoryDetailKey}]}` | `{analysisId, aiResult}` / 400 / 409(이미 체험, Next) / 429(Next) / 502 |
| POST | `trial/results` | `{analysisId}` | `{resultKey}` / 404(만료) / 409(이미 저장) |

- `aiResult` 형식: `{"summary": "", "preferences": [{"category": "", "preferred": [""], "reason": ""}], "recommendedMenus": [{"menu": "", "reason": ""}], "avoid": [""], "notes": ""}`
- `survey_json` 형식(서버가 만듦): `{"accountId", "year", "quarter", "templateKey", "answers": [{"itemKey", "itemContent", "options": [{"categoryKey", "categoryName", "categoryDetailKey", "detailName"}], "selected": {…같은 모양}}]}`

---

### Task 1: DDL 추가 (승인 후)

- [ ] **1단계:** 승인받은 SQL을 web_api `schema.sql` 끝에 추가한다. 블록 위에 역할, 논리 삭제 규칙, 운영 수동 실행 안내를 주석으로 단다.
- [ ] **2단계:** 로컬 web_api를 기동한 뒤 `SHOW TABLES LIKE 'tb_survey%';`에서 6개가 보이면 된다.

### Task 2: web_api 마스터 3종 API와 거래처 목록

**파일:** domain 4개(`SurveyAccount` 포함), 마스터 DTO 3개, `SurveyMapper.java/.xml`, `SurveyService.java`, `SurveyController.java`, `SurveyServiceTests.java`

**인터페이스:**
- 만들어 두는 것: `SurveyService.listAccounts()`, `listCategories() / saveCategories(List<SurveyCategory>, String userId)`, `listCategoryDetails(int) / saveCategoryDetails(int, List<SurveyCategoryDetail>, String)`, `listItems() / saveItems(List<SurveyItem>, String)`. 입력이 잘못되면 `IllegalArgumentException(한글)`을 던지고 컨트롤러가 400으로 바꾼다.

- [ ] **1단계: 실패하는 테스트 작성** (Mockito로 `SurveyMapper` 목 처리)
  - `saveCategories_신규는insert_기존은useYn만update`: 키가 없는 행은 `insertCategory`, 키가 5인 `{"바뀐이름", "N"}` 행은 `updateCategoryUseYn(5, "N", userId)`만 호출한다. "바뀐이름"은 어느 매퍼에도 넘어가지 않는다.
  - `saveCategories_빈이름이면_예외`, `saveCategories_useYn이_YN아니면_예외`, `saveItems_300자초과면_예외`
  - `saveCategories_중복이름이면_한글메시지예외`: `DuplicateKeyException` → 메시지에 "이미 등록된"이 들어간다.
  - `listAccounts_맨앞에_체험판`: 매퍼 결과 앞에 `TRIAL` 항목이 붙는다.
- [ ] **2단계:** `./gradlew test --tests SurveyServiceTests`로 FAIL을 확인한다.
- [ ] **3단계: 구현.** 저장은 `@Transactional`로 묶고 이름은 trim한다. 컨트롤러는 `PromotionController` 방식(`ResponseEntity<Map>`, 한글 주석)을 따른다.
- [ ] **4단계:** 테스트 PASS를 확인한다.

### Task 3: web_api 템플릿 조회·저장·일괄 저장

**파일:** 수정 매퍼·서비스·`SurveyController`·테스트. 신규 `SurveyTemplateRow`, `SurveyTemplateSaveRequest`

**인터페이스:**
- 만들어 두는 것: `getTemplate(String accountId, int year, int quarter)`, `countBulkTargets(int accountType, int year, int quarter) -> Map{accountCount, existingCount}`, `saveTemplate(SurveyTemplateSaveRequest, String userId) -> int savedCount`, `static int quarterOf(LocalDate)`, `static List<Map<String,Object>> toQuestions(List<SurveyTemplateRow>)`(Task 4에서 씀)

- [ ] **1단계: 실패하는 테스트 작성**
  - `saveTemplate_카테고리가_분류소속아니면_예외`: `countDetailInCategory`가 0이면 예외가 나고 저장 매퍼는 호출되지 않는다.
  - `saveTemplate_단건은_헤더upsert후_상세교체`: `upsertTemplate`, `selectTemplateKey`, `deleteTemplateDetails`, `insertTemplateDetail` ×행수(sortNo 1부터) 순서로 호출되고 반환값은 1이다.
  - `saveTemplate_일괄은_유형의_거래처마다_저장`: `bulkAccountType = 1`이고 매퍼 `selectAccountIdsByType(1)`이 3곳을 돌려주면 `upsertTemplate`이 3번 호출되고 반환값은 3이다.
  - `saveTemplate_일괄유형이_1_4_5밖이면_예외`, `saveTemplate_체험판에_일괄지정하면_예외`
  - `saveTemplate_빈값행이나_분기범위밖이면_예외`
  - `quarterOf`: 1/1 → 1, 3/31 → 1, 4/1 → 2, 12/31 → 4
  - `toQuestions_미사용보기제외_빈문항숨김_sortNo순`
- [ ] **2단계:** FAIL을 확인한다.
- [ ] **3단계: 구현.** 헤더는 `INSERT … ON DUPLICATE KEY UPDATE user_id`로 넣는다. 상세는 물리 삭제 후 다시 넣는다(결과에는 보기까지 JSON으로 남음). 일괄 저장은 같은 `@Transactional` 안에서 거래처마다 단건 저장 로직을 반복한다.
- [ ] **4단계:** 테스트 PASS를 확인한다.

### Task 4: web_api 체험판 API (조회·AI 분석·저장)

**파일:** 신규 `SurveyAiService`, `SurveyAnalysisCache`, `SurveyTrialController`, `SurveyAnalyzeRequest`, `SurveyResultSaveRequest`, 테스트 2개. 수정 `SurveyService`

**인터페이스:**
- 쓰는 것: `quarterOf`, `toQuestions`, 템플릿 행 조회 매퍼
- 만들어 두는 것:
  - `SurveyService.getTrialSurvey(LocalDate today)`: TRIAL 템플릿이 없으면 `NoSuchElementException`
  - `SurveyService.analyzeTrial(SurveyAnalyzeRequest, LocalDate today) -> Map{analysisId, aiResult}`
  - `SurveyService.saveTrialResult(String analysisId, ZonedDateTime now) -> String resultKey`
  - `static String SurveyService.buildResultKey(String accountId, int year, int quarter, ZonedDateTime now)`
  - `SurveyAiService.analyze(List<Map<String,Object>> answers) -> String`, `static String buildUserPrompt(List<Map<String,Object>> answers)`, `static String parseAndValidate(String content)`. 실패하면 `SurveyAiException`
  - `SurveyAnalysisCache(Clock)`: `put(Entry) -> String id`, `get(id) -> Optional<Entry>`, `markSaved(id)`, `isSaved(id)`. `Entry`는 `record(int templateKey, String accountId, int year, int quarter, List<Map<String,Object>> answers, String aiResult)`

- [ ] **1단계: 실패하는 테스트 작성**
  - `analyzeTrial_템플릿에없는보기면_예외`, `analyzeTrial_문항마다_정확히1개아니면_예외`
  - `analyzeTrial_답변문구는_DB기준`: AI에 넘긴 `itemContent`와 `detailName`이 매퍼 값과 같다.
  - `saveTrialResult_캐시없으면_NoSuchElement`
  - `saveTrialResult_두번째는_IllegalState`: 첫 저장은 `insertResult`(`user_id = 'TRIAL_WEB'`)를 호출하고, 두 번째는 `IllegalStateException("이미 저장된 설문입니다")`을 던진다.
  - `buildResultKey`: `("TRIAL", 2026, 4, 2026-11-20T13:15:02.123+09:00[Asia/Seoul])` → `"TRIAL2026420261120131502123"`
  - `SurveyAiServiceTests`: 프롬프트에 문항과 선택값이 들어간다. `parseAndValidate`는 JSON이 아니거나 `summary` / `recommendedMenus`가 없으면 예외를 던진다.
  - `SurveyAnalysisCacheTests`: 30분이 지나면 `get`이 빈 값을 돌려준다(`Clock` 주입).
- [ ] **2단계:** FAIL을 확인한다.
- [ ] **3단계: 구현**
  - 캐시는 `ConcurrentHashMap`이고 `put`할 때 만료 항목을 지운다. `// ponytail: 단일 인스턴스 메모리 보관, web_api를 여러 대로 늘리면 DB로 이전` 주석을 단다.
  - OpenAI: `RestClient`로 `https://api.openai.com/v1/chat/completions`, `response_format: json_object`, `temperature: 0.3`, 연결 10초, 읽기 60초
  - 시스템 프롬프트(한글): "급식 영양사 보조로서 설문 1건으로 선호 식단을 정리한다. 아래 JSON 형식으로만 답한다. 설문에 없는 내용은 추측하지 말고 notes에 '추가 확인 필요'로 적는다. 의학적 판단은 하지 않는다."
  - 예외 변환: `NoSuchElementException` → 404, `IllegalArgumentException` → 400, `IllegalStateException` → 409, `SurveyAiException` / `RestClientException` → 502
- [ ] **4단계:** 테스트 PASS를 확인한다. 실제 OpenAI 호출은 사용자에게 물어본 뒤 로컬에서 1번만 한다.

### Task 5: Next 중계 계층

**파일:** 수정 `lib/adminAccess.ts`, `headerMenuUtils.ts`, `SiteHeader.tsx`. 신규 `survey/types.ts`, `survey/surveyStore.ts`, `api/survey/[...path]/route.ts`

**인터페이스:**
- 만들어 두는 것:
  - `getSurveyManageAccess(): Promise<boolean>`
  - `[...path]/route.ts` 안의 `checkRateLimit(key, limit, windowMs): boolean`(인라인)
  - `surveyStore.ts`: `forwardSurveyRequest(path, {method, query?, body?}): {status, data}`(실패는 상태코드와 `{error}` 그대로, 연결 실패는 502), `getTrialSurvey()`
  - `appendSurveyManageMenu(items, canManage)`
  - 상수 `SURVEY_TRIAL_COOKIE = "survey_trial_done"`(types.ts)

- [ ] **1단계:** `[...path]/route.ts` 안에 상한 함수를 작성한다(고정 창 `Map`, `// ponytail:` 주석에 재시작 초기화와 단일 서버 한계를 적음). `surveyStore.ts`는 `promotionStore.ts`의 `getApiBaseUrl()`과 fetch 방식을 따르고 `cache: "no-store"`를 쓴다.
- [ ] **2단계:** 관리 라우트를 작성한다. 권한이 없으면 403 `{error:"설문관리 권한이 없습니다."}`이고, `userId`는 세션 값으로 넣는다. Next 15에서는 동적 경로 `params`가 Promise이므로 `await`한다.
- [ ] **3단계:** 체험판 라우트를 작성한다.
  - `analyze`: 쿠키 `survey_trial_done`이 있으면 409 `{error:"이미 체험하셨습니다."}`를 돌려준다. IP 상한(20/일)을 넘으면 429이다. web_api가 성공했을 때만 응답에 httpOnly 쿠키(1년, `sameSite: lax`, 운영 https면 `secure`)를 심는다.
  - `results`: 쿠키 검사 없이 `analysisId`만 중계한다(분석한 사람이 저장하므로).
- [ ] **4단계:** 헤더 메뉴를 추가한다(ERP 이동은 기존 `/promotion/session` 브리지에 `redirect_path=/survey/manage`)(`SiteHeader.tsx:95` 문의관리 판별과 같은 방식으로 S/A 판별).
- [ ] **5단계:** `npx tsc --noEmit`이 오류 없이 끝나는지 확인한다. curl로 `GET /api/survey/manage/items`가 쿠키 없이 403인지 보고, `-b "survey_trial_done=1"`로 analyze를 부르면 409인지 확인한다.

### Task 6: 관리자 페이지 `/survey/manage`

**파일:** 신규 `survey/manage/page.tsx`, `surveyManageClient.tsx`(모달 3개 포함), `page.css`

화면 규칙:
- `page.tsx`는 서버 컴포넌트이고, 권한이 없으면 `notFound()`이다(`contact/manage/page.tsx`와 같음).
- **헤더 한 줄:** 왼쪽에 [분류/카테고리 관리], [항목 관리], 오른쪽에 거래처 검색 셀렉트(`CommonSearchSelect`, "[요양원] 거래처명" 형식, 맨 앞은 체험판), 연도(올해 ±1), 분기, [행추가], [저장]을 둔다. 셋 중 하나가 바뀌면 다시 조회한다. 템플릿이 없으면 "등록된 템플릿이 없습니다. 행을 추가해 새로 만드세요"를 보여준다.
- **템플릿 표:** 항목, 분류, 카테고리 셀렉트와 [삭제]를 둔다. 옵션은 `useYn = 'Y'`인 것만이고, 분류를 바꾸면 카테고리를 비운다. 저장된 행이 미사용 마스터를 쓰면 "(미사용)"을 붙인다.
- **저장:** 체험판이면 바로 저장한다. 요양원·산업체·학교면 `getBulkCount`를 부른 뒤 `SurveyBulkSaveModal`을 띄운다.
  - 제목: "{구분명} 전체 일괄 저장"
  - 본문: "{구분명} {accountCount}곳에 같은 템플릿을 일괄 저장하시겠습니까? 이미 {year}년 {quarter}분기 템플릿이 있는 {existingCount}곳은 덮어씁니다."
  - 버튼: [이 거래처만 저장] / [{구분명} 전체 일괄 저장] / [취소]
  - 결과 알림: "{savedCount}곳에 저장되었습니다"(`ActionFeedbackModal`)
- **분류/카테고리 모달:** 왼쪽 분류, 오른쪽에 클릭한 분류의 카테고리. 양쪽 모두 [행추가], [저장]이 있다. 이름은 새 행만 입력할 수 있고, 맨 오른쪽은 사용여부 Y/N, N 행은 회색이다. 저장하지 않은 분류에서는 오른쪽 행추가를 막는다.
- **항목 모달:** 같은 규칙의 표 하나. 모달을 닫으면 마스터 목록을 다시 불러온다.
- JSX 영역마다 한글 명사형 주석을 단다.

- [ ] **1단계:** 모달 3개를 작성한다.
- [ ] **2단계:** `page.tsx`와 `surveyManageClient.tsx`를 작성한다.
- [ ] **3단계:** `npx tsc --noEmit`과 `npm run lint`가 통과하는지 확인한다.
- [ ] **4단계: 브라우저 확인** (로컬 쿠키 `erp_user_id`, `login_session_id`, `login_web_position=S`)
  - 마스터 추가 → 저장된 이름이 글자로 표시된다. N으로 바꾸면 회색이 되고 셀렉트에서 빠진다.
  - 체험판 템플릿 저장 → 모달 없이 저장된다.
  - 요양원 거래처 저장 → 모달 → 일괄 저장 → 다른 요양원을 골라도 같은 템플릿이 보인다.
  - `login_web_position=I`이면 404가 나온다.

### Task 7: 체험판 `/survey` (모바일 우선)

**파일:** 신규 `survey/page.tsx`, `surveyTrialClient.tsx`, `page.css`

화면 규칙:
- 서버 컴포넌트에서 `getTrialSurvey`를 부르고 쿠키 `survey_trial_done`을 읽는다. 쿠키가 있으면 "이미 체험하셨습니다. 실제 설문은 더채움 앱에서 진행됩니다" 화면을 보여준다. 템플릿이 없으면 "현재 준비 중인 체험판입니다"를 보여준다.
- 상단에 "식단 선호 설문 체험판"과 짧은 안내를 둔다. 문항마다 큰 터치 영역의 라디오 보기를 둔다. 375px 기준 한 열 레이아웃이다.
- **`phase`:** `input`(결과보기, 모든 문항에 답하면 활성) → `loading`("AI가 결과를 분석하고 있습니다…") → `result`(요약, 선호, 추천 메뉴, 피할 음식, 참고사항 + [결과저장]. **다시 분석은 없음**) → `done`("제출되었습니다. 감사합니다")
- 처음 들어올 때 localStorage `survey_trial_done`이 있으면 바로 "이미 체험" 화면으로 바꾼다. 분석에 성공하면 localStorage에 기록한다.
- `result` 단계에서는 답변을 바꿀 수 없다(라디오 비활성). 분석이 1회뿐이기 때문이다.
- 결과 아래에 "AI가 만든 참고 결과입니다" 문구를 고정으로 둔다.
- 저장 중에는 버튼을 막는다. 오류는 서버 `error` 메시지로 알림을 띄운다. 502면 `input`으로 돌아간다(1회로 치지 않음). 저장 404(만료)면 "결과 보관 시간이 지났습니다"를 보여준다.

- [ ] **1단계:** `page.tsx`와 `surveyTrialClient.tsx`를 작성한다.
- [ ] **2단계:** `npx tsc --noEmit`과 `npm run lint`가 통과하는지 확인한다.
- [ ] **3단계: 브라우저 확인** (375px)
  - 결과보기 → 로딩 → 결과 표시 → 결과저장 → 완료가 되고 DB에 TRIAL 결과가 1건 들어간다.
  - 새로고침하면 "이미 체험" 화면이 나온다. 쿠키를 지워도 localStorage 때문에 막힌다. 둘 다 지우면 다시 된다.
  - OpenAI 키를 틀리게 넣고 결과보기 → 알림이 뜨고 `input`으로 돌아간다. 다시 시도할 수 있다.

---

## 2단계 개요 (thefull-m 배너, 이번에는 구현하지 않음)

- thefull-m 홈에 "식단 선호 설문" 배너를 달고, 누르면 해당 거래처의 이번 분기 설문으로 이동한다.
- 정해야 할 것:
  - 앱 로그인 사용자의 거래처를 어떻게 알아낼지(앱 세션의 account_id)
  - 설문을 앱 화면으로 만들지, the_full_web 페이지를 WebView로 열지
  - 1인 1회 판정 기준(앱 사용자 ID)
- 1단계의 마스터·템플릿·결과 테이블과 AI 분석 로직은 그대로 쓴다. 거래처 결과는 `account_id`가 실제 거래처 ID로 들어간다.
- ERP 네비바의 "설문관리" 진입 버튼도 이때 같이 넣는다. 1단계 로컬 시험은 쿠키를 직접 넣는다.

## 일부러 뺀 것

- 홈페이지에서 체험판으로 가는 배너·메뉴: 위치를 정하면 추가한다(지금은 `/survey` 주소로 접근).
- 이전 분기 템플릿 복사, 결과 목록·통계 화면, 복수 선택 문항
