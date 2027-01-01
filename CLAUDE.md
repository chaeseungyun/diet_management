# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 현재 상태

단계 1 코드가 있고(2026-11-06; 단계 0 은 2026-11-05) 단계 2 진행 중(2026-11-08: 하루 완료 DEC-065, 통계 DEC-068, PWA-1 DEC-073, 알림 DEC-074~077; 2026-11-12~14: 소진 예측 DEC-080, 남은 양은 식품 화면에 합침 DEC-081, 소진 알림·하루 완료 알림 DEC-084), 단계 3 착수(2026-11-15: 식사 사진 API·웹 화면 DEC-086, 매일 정리 작업 DEC-087; 아이폰 실기기 확인은 배포 뒤), 단계 4 착수(2026-11-16: 끼니 공유-1a API·웹 화면 DEC-090·091; 2026-11-17: 공유-2a 반응·댓글·좋아요 API·웹 화면 DEC-092·093; 공유-2b 친구 소식 알림 DEC-096; 차단 DEC-097; 친구 코드·QR 은 만들지 않고 친구 캘린더는 보류 DEC-095, 공유-3 보류 DEC-098; 2026-11-19: 몸무게 친구 공개 DEC-101; 2026-11-22: 식단 외 식사 메뉴 여러 줄 DEC-103, 프로필 사진·상태 메시지 DEC-104; 단계 6 착수(2026-12-21: 식사 사진 AI 추정 6a API·평가 스크립트 DEC-105~109, 계획 `docs/meal-photo-ai-plan.md`; 2026-12-22: 6b 웹 화면 DEC-110, 운영 지표용 수집 DEC-111, 화면 문구 DEC-112; 2027-01-01: 사진 없이 메뉴 이름만으로도 추정 — 버튼 하나, 사진 → 메뉴 → 버튼 DEC-114, 끼니 화면의 설명 문장 줄이기·버튼 이름 'AI로 영양 추정' DEC-115, 버튼 옆 새 기능 알림 말풍선(사흘만) DEC-116; 다음은 계량 표본 평가·운영 키·실기기 확인), 단계 5 LLM 영양성분표 읽기 DEC-099 는 보류; 2026-12-27: 체험 계정 체험-1 — 로그인 없이 써 보는 일회용 계정 DEC-113, 2026-12-29 운영에서 켬·확인 `docs/ops.md` §10-5, 켜고 끄는 법은 §4-4). pnpm 모노레포: `apps/web`(Next.js 16, Tailwind v4 + 디자인 토큰), `apps/api`(NestJS 11 **CommonJS**, Prisma 6, PostgreSQL 18), `packages/shared`(상수·순수 함수, CJS 빌드). 운영 문서는 `docs/ops.md`. `kkinilog.com` 에 자동 배포 중(DEC-062). 백업·복원 시험 완료(2026-11-15, DEC-085, `docs/ops.md` §13). 외부 저장소 보관은 아직 없다.

명령(저장소 루트에서):

- 준비: `pnpm install && pnpm --filter @diet/shared build && pnpm --filter @diet/api prisma:generate`. 환경 변수는 `apps/api/.env.example`, `apps/web/.env.example`를 복사.
- 로컬 DB: `pnpm db:dev`(embedded-postgres, 127.0.0.1:54320, Docker 불필요). 마이그레이션은 `pnpm db:dev` 와 API `dev`(`predev`)가 시작할 때 자동 적용한다(수동: `pnpm --filter @diet/api prisma:deploy`).
- 실행: `pnpm --filter @diet/api dev`(:4000, Swagger `/api/v1/docs`), `pnpm --filter @diet/web dev`(:3000, `/api/*`를 :4000으로 rewrite). 브라우저는 항상 :3000. 로컬 로그인은 `DEV_LOGIN_ENABLED=true` 일 때 로그인 화면의 '개발용 계정' 버튼(`GET /api/v1/auth/dev?as=<name>`, DEC-067). production 에서 이 변수가 있으면 부팅 거부. 체험 계정은 `DEMO_ENABLED=true` 일 때 로그인 화면의 '로그인 없이 체험하기'·`/demo`(`POST /api/v1/auth/demo`, DEC-113, 운영에서도 켤 수 있다).
- 검사: `pnpm typecheck`, `pnpm test`(API e2e는 DB를 자동으로 띄움). 단일 테스트: `pnpm --filter @diet/api exec jest --selectProjects unit -t "<이름>"`, e2e만: `pnpm --filter @diet/api test:e2e`.
- 빌드: `pnpm build`. API 타입 재생성: `pnpm --filter @diet/api openapi:export && pnpm --filter @diet/web api-types`(`openapi.json`·`api-types.d.ts` 둘 다 커밋, CI가 검사).
- 린트: 미도입(ESLint 는 단계 2 착수 시 검토). Prettier는 `pnpm format:check`.
- 단계 1 구조: API 모듈 `goals`·`products`(영양·backfill 포함)·`purchases`(stock-receipts 포함)·`templates`·`plans`·`meals`(days·meal-records·extra·days/{date}/completion)·`weights`·`stats`(summary·daily, 단계 2)·`stock`(남은 양 현황·상세·원장·맞추기, 예측은 조회마다 계산, 화면은 식품 목록·상세가 씀, DEC-078·080·081)·`notifications`(설정·구독·매분 판정 스케줄러·web-push 발송: 끼니·재알림·하루 완료·소진, DEC-074·075·084)·`maintenance`(매일 04:00 정리: 멱등 키·발송 기록·소진 알림 초기화·사진)·`photos`(단계 3 식사 사진: `sharp` 로 리사이즈본·썸네일만 `PHOTOS_DIR` 에 저장, 먼저 올리고 기록 저장의 `photoIds` 로 붙임, DEC-086; 보관 일수 계산은 `domain/photo-retention`, 정리는 `PhotosService.cleanup`, DEC-087)·`sharing`(단계 4 끼니 공유: 초대 링크·공개 범위·친구의 하루. **남의 데이터를 읽는 코드는 `SharingAccessService.resolveViewable` 이 돌려준 owner 로만 읽고**, 응답은 `SharedDayDto` 화이트리스트로만 만든다, DEC-090; 반응·댓글·좋아요는 `social.*` 이고 `resolveRecord` 가 돌려준 기록에만 읽고 쓴다, DEC-092; 친구 소식 알림은 `social-notify.service` 가 요청 뒤 `NotificationScheduler.sendNow` 로 바로 보낸다, DEC-096; 차단 관계인 사람의 반응·댓글은 `blockedWith` 로 숨기고 알림도 막는다, DEC-097; 몸무게는 `resolveViewableWithScope` 가 `weight=true` 를 돌려줄 때만 `SharedDayDto.weight` 에 그날 값과 7일 추이를 싣고 목표 체중은 싣지 않는다, DEC-101)·`profile`(프로필 사진·상태 메시지: `PUT /me/profile` 요청 하나로 닉네임·상태 메시지·사진 저장, 남의 프로필·사진은 `SharingAccessService.resolveProfileViewable`(본인·친구·같은 친구가 있는 사람) 이 돌려준 사용자로만 읽는다. 파일은 `photos/avatars.service` 가 `PHOTOS_DIR/<userId>/avatar/` 에 만료 없이 두며 `meal_photos`·사진 예산과 섞지 않는다, DEC-104). ·`ai`(단계 6 식사 사진 AI 추정: `GET /ai/status`·`PUT /ai/consent`·`POST /ai/meal-estimate`. 공급자는 `MEAL_ESTIMATOR` 토큰 뒤의 `MealEstimator`(실제는 `anthropic-meal-estimator`, **e2e·단위 테스트는 가짜를 쓰고 실제 호출을 하지 않는다**), 지시문은 `meal-estimate-prompt`. 호출 전 `AiUsageService.reserve` 로 상한 비용을 `ai_usages` 에 예약하고(하루 상한·월 예산, advisory lock) 끝나면 `settle` 로 정산하며 모델 호출 중에는 트랜잭션을 잡지 않는다. 추정 결과는 저장하지 않고(사용자가 저장한 줄에 한해 AI 가 처음 준 값만 `meal_outside_items.ai_*` 에 남고 `ai_edited` 는 서버가 그 값과 견주어 정한다, 요청의 모양은 `ai_usages.photo_count`·`has_hint`·`is_retry`, 조회는 `docs/ops.md` §7-1, DEC-111) 사진은 `PhotosService.readForAi`(본인 것만, 아니면 404)로만 읽는다. 비용·결과 정리는 `domain/ai-cost`·`domain/meal-estimate`, 실제 호출이 드는 확인은 `pnpm --filter @diet/api ai:smoke`·`eval:meal`(크레딧을 쓴다), DEC-109).·`demo`(체험 계정, DEC-113: `POST /auth/demo` 가 `guestExpiresAt` 이 있는 진짜 `User` 를 만들고 `DemoSeedService` 가 **기존 서비스를 거쳐** 예시 데이터를 넣은 뒤 시각 컬럼만 과거로 옮긴다. 무엇을 넣을지는 순수 함수 `domain/demo-seed` 의 `buildDemoPlan`. 체험 계정에 막을 엔드포인트는 `@NoGuest()`(`auth/auth.guard`, `422 DEMO_NOT_ALLOWED` — 지금은 친구 초대 만들기·받기와 AI 동의·추정), 만료된 체험 계정은 401 이고 알림 대상에서도 빠진다(`notification-scheduler` 의 `reachable`). 매일 정리가 `GuestPurgeService.purge` 로 만료 계정의 행·사진 폴더를 지운다 — **사용자 소유 테이블을 새로 만들면 이 삭제 목록에도 더한다**(e2e 가 남은 행을 검사한다). 예시 데이터는 체험 계정에만 넣는다). e2e 파일은 한 DB 를 공유하므로 jest `maxWorkers: 1`. 순수 계산은 `src/domain/`(units·nutrition·plan·dates·stats·forecast·ai-cost·meal-estimate·demo-seed), 공통은 `src/common/`(idempotency·validators·nutrition.dto). 웹은 `src/app/(app)/`(로그인 영역), `src/components/{day,friends,products,plans,settings,stats,stock,pwa,ui,shell}`(식사 사진 UI 는 `day/meal-photos.tsx` 하나, AI 추정 버튼·안내 문구는 `day/meal-estimate.tsx` 하나이고(버튼 이름은 `ESTIMATE_LABEL`, 화면 문구는 습니다체 DEC-112; 사진과 이름만 적어 둔 메뉴 줄을 있는 대로 함께 보내며 메뉴 줄 아래에 둔다 DEC-114; 끼니 화면에는 평소 설명 문장을 두지 않는다 — 눌리지 않는 이유·저장할 수 없는 이유만, 지워지는 것은 확인 상자에서 말한다 DEC-115; 예외는 AI 버튼 옆의 닫을 수 있는 새 기능 알림 말풍선 하나이고 `NAMES_PROMO_UNTIL`(2027-01-04) 뒤에는 보이지 않으며 본 표시는 기기의 `localStorage` 에만 둔다 DEC-116) 메뉴 줄의 AI 출처(`source`·`aiEdited`)는 `day/outside-items-input.tsx` 의 줄 초안이 들고 다닌다(DEC-110), 파일 올리기는 `lib/client.ts` 의 `upload`, 프로필 사진 동그라미는 `ui/avatar.tsx` 하나, 프로필 보기 시트는 `friends/profile-sheet.tsx`, 편집은 `settings/profile-edit.tsx`, 체험 계정의 시작 버튼·띠·둘러보기 안내는 `components/demo/`, 진입 화면은 `app/demo`). PWA 는 `app/manifest.ts`·`public/sw.js`(푸시 전용, fetch 캐시 없음)·`public/icons/`(`pnpm --filter @diet/web icons` 로 생성). 웹 푸시 구독은 `src/lib/push.ts`(앱 열 때 재등록 `PushSync`, 로그아웃은 서버만 해제, DEC-076). DB 제약은 Prisma 로 표현 가능한 것만(DEC-055).

코드 규칙:

- `apps/api`는 CommonJS + Jest다. ESM 전용 패키지(NestJS 12, jose, cookie v2, web-push 4, @nestjs/schedule 12 등)를 넣지 않는다(DEC-047·049·072). 런타임 의존성을 늘리기 전에 node 내장으로 되는지 본다.
- 예약 작업은 `@nestjs/schedule`(6.x)의 `@Cron`. 놓친 실행을 다음 실행이 메우게("지금 기준 지난 것 전부"), 두 번 돌아도 같은 결과가 되게(DB 유니크 선점), 매일 작업은 `timeZone: 'Asia/Seoul'` 을 명시한다(서버 시계는 UTC, DEC-074).
- 스키마 변경: `apps/api/prisma/schema.prisma` 수정 → 로컬 DB 띄운 뒤 `pnpm --filter @diet/api prisma:migrate --name <이름>` → 생성 SQL 검토(NULLS NOT DISTINCT 같은 수동 SQL은 파일에 직접) → 커밋. 테이블은 snake_case 복수형, 모델·필드는 camelCase(DEC-052).
- 새 리소스는 `findFirst({ where: { id, userId } })` 결과가 없으면 404 다(`ProductsService.loadOwned` 패턴). 본문의 FK(제품·템플릿 ID)도 소유 검사로 404. 재고에 영향을 주는 쓰기는 `IdempotencyService.run` 안에서 하고, 식사 기록 쓰기는 version 조건부 갱신으로 행을 잠근 뒤 원장을 만든다(DEC-055). `OriginGuard`(CSRF)·`AuthGuard`가 전역이며 공개 엔드포인트만 `@Public()`.
- 오류는 `{ statusCode, code, message, fields? }`(DEC-079). 사용자에게 의미 있는 거부는 `unprocessable('CODE', 'english message')`·`conflict(...)`(`src/common/errors.ts`)로 던지고, 새 코드는 `@diet/shared` `ERROR_CODES` 와 웹 `src/lib/error-messages.ts`(습니다체, DEC-112) 에 함께 더한다. 웹은 서버 `message` 를 화면에 내지 않는다.
- 환경 변수는 `src/config/env.ts`의 zod 스키마에 추가하고 `.env.example`과 `deploy/docker-compose.yml`을 함께 갱신한다. 비밀 값은 로그·응답에 싣지 않는다.
- 웹에서 API 호출은 `src/lib/api.ts`(서버)·같은 오리진 `fetch('/api/v1/…')`(클라이언트)만. 업무 규칙을 Next 쪽에 두지 않는다.

## 문서 지도와 우선순위

설계 문서는 모두 `docs/` 아래에 있다. 문서 간 상대 링크는 `docs/` 기준이며, 아래 본문에서 파일명만 적은 것은 `docs/` 안의 파일을 가리킨다.

| 문서 | 역할 |
| --- | --- |
| `docs/requirements-phase1.md` | 1차 범위(단계 0~2)의 NFR/FR, 인수 시나리오, **§6 설계 결정(D-01~D-15, 사용자 확정)**, §7 검토 메모(미정) |
| `docs/erd.md` | 엔터티 속성·관계, 핵심 흐름→테이블 매핑(§4), 설계 전제(§5, 제안) |
| `docs/state-transitions.md` | 개체별 상태 기계, 미정 전이 목록(§10), ERD enum 대응표(§12) |
| `docs/screens.md` | 화면 ID(S-xx)·경로·데이터·단계별 묶음(§8), 화면별 상태 표시 규칙(§7), 미정(§9) |
| `docs/api.md` | API 엔드포인트 목록(§1~§11, 모두 제안), 공통 규칙(§0), 미정(§12), 단계별 묶음(§13). 확정은 D-04의 `PUT /meal-records/{date}/{slot}`, 404(D-06), JWT 쿠키(D-07), 정수 `version`(D-08), `extra` 경로(D-10) |
| `docs/design-tokens.md` | 컬러 토큰(`docs/design/globals.css`, Claude Design 생성)의 shadcn/ui(Tailwind v4) 적용 방법, 도메인 상태↔토큰 매핑, 컴포넌트 variant 확장, 대비 검토. 값은 CSS 파일이 기준 |
| `docs/extension-todo.md` | 단계 3 이후(순서 DEC-071: 사진 업로드·보관 → 끼니 공유 → OCR → 사진 AI 분석 → 크롤링·LLM 추천. DEC-105: 단계 5 보류, 단계 6 식사 사진 AI 추정이 다음 작업이며 방향은 EXT-02b·DEC-106)와 식사 사진 보관 정책(DEC-069: 리사이즈본만 7~30일, 20 GB 예산으로 기간 자동 산정). **1차 구현 중에는 만들지 않는다** |
| `docs/food-db-plan.md` | 공공데이터 음식 DB 계획(제안, DEC-058). 전역 읽기 전용 테이블 + 사용자 선택 복사. 단계 2 뒤 배치 권고 |
| `docs/sharing-plan.md` | 끼니 공유(친구) 기능 계획(방향 확정, DEC-066). 초대 링크·친구 코드, 기본 비공개 + 친구별 끄기, 읽기 전용 `SharedDayDto`(끼니·품목·메뉴명·영양 합계·완료·사진, 체중·재고 없음), 접근 판정 함수 하나(404), 반응·댓글·좋아요. 배치: 단계 2 → 식사 사진 업로드 → 공유. S-80~S-86 |
| `docs/llm-label-plan.md` | 단계 5 LLM 영양성분표 읽기 계획(방향 확정 DEC-099, 세부 제안, **보류 DEC-105** — 비용·한도·제공자 부분은 단계 6 의 AI 공통 기반 출발점): S-33 사진으로 영양 폼 채우기, 기준량 해석 규칙, `gpt-6-luna` 후보·평가, `ai_usages` 예산 예약·하루 상한, 5a API·5b 웹 |
| `docs/meal-photo-ai-plan.md` | 단계 6 식사 사진 AI 추정 계획(방향·착수 전 결정 확정 DEC-105~108, 6a API·컬럼은 구현 DEC-109, 6b 화면은 구현 DEC-110, 평가 기준·effort 는 제안): S-12·S-13 사진으로 메뉴 줄 초안 채우기, 한 번 동의, 재시도 힌트, Claude Opus 5.5(`@anthropic-ai/sdk`)·Max 플랜 크레딧, `ai_usages` 예산 예약(월 $30·하루 20회), 6a API·평가 / 6b 웹 |
| `docs/decisions.md` | 결정 기록(DEC-###). 결정의 맥락·버린 대안·근거·재검토 조건. 상태 확정/제안/미정/대체됨. 열린 결정은 §F, 구현 단계 결정은 §H |
| `docs/ops.md` | 운영 문서: 로컬 실행, 검증 명령, 배포 절차, 백업·복원, 계정 삭제, 로그·장애 대응, 비용 |
| `docs/archive/diet-app-requirements-v0.1.md` | 분리 전 원본. 참고용, 수정하지 않는다 |

규칙:

- 문서의 **확정 / 제안 / 미정** 표기를 구분한다. 제안·미정을 사용자 확정 사항으로 기록하거나 구현 전제로 굳히지 않는다. 기술 선택·수치 목표(p95, LCP, 예산 배분)는 제안이다.
- FR 본문과 §6 설계 결정이 충돌하면 §6이 우선한다.
- 미정 항목은 `requirements-phase1.md` §7, `erd.md` §5 하단, `state-transitions.md` §10, `screens.md` §9, `api.md` §12에 모여 있다. 새 미정 사항은 해당 목록에 추가하고, 결정되면 §6 형식(D-xx)으로 올린다.
- 결정 기록은 `decisions.md`에 남긴다. 구현 중 내린 결정(라이브러리 선택, 스키마 변경, 설계 변경)은 나중에 몰아 쓰지 말고 커밋·PR 링크와 함께 바로 `DEC-###` 항목으로 추가한다. 번호는 재사용하지 않고, 뒤집힌 결정은 지우지 않고 `대체됨`으로 바꾼다. `decisions.md`와 요구사항 문서가 충돌하면 요구사항 문서가 우선하고 `decisions.md`를 고친다.
- 문서 간 링크(마크다운 상대 경로)와 ID(FR-xx, NFR-xx, D-xx, S-xx, EXT-xx, A1~A8)를 유지한다. 문서는 한국어로 쓴다.
- 이 저장소는 구매·주문·결제를 지시하지 않는다. 유료 인프라·도메인은 실제 결제액 검토가 가능한 상태만 만든다.

## 여러 문서에 걸친 핵심 설계 불변식

코드를 쓸 때 반드시 지켜야 하는 것들. 출처를 괄호로 표시했다.

- **계획은 저장하지 않고 계산한다 (D-01).** 날짜·슬롯의 계획 = `DateOverride`가 있으면 그것, 없으면 `WeeklySchedule[weekday]`. `MealRecord`는 사용자가 체크·수정할 때만 생성하며 미래 레코드를 미리 만들지 않는다. 소진 예측(FR-08)·알림(FR-09)·통계(FR-06)·‘미기록’ 판정이 모두 같은 계산 함수를 쓴다.
- **식사 상태 변경과 재고 변경은 한 트랜잭션 (NFR-02, erd §4-1).** API는 델타가 아니라 상태 설정: `PUT /meal-records/{date}/{slot}` + `{status, items[], version}`. 서버가 이전 스냅샷과의 차이로 `StockMovement`를 만든다. `version`(정수 컬럼, 쓰기마다 +1, D-08) 불일치는 409. `IdempotencyKey`(user, key) 재전송은 저장된 응답을 돌려주고 재차감하지 않는다.
- **재고 원장은 append-only (erd §3).** 현재 재고 = `SUM(StockMovement.delta)`. 수정·취소는 `consume_reverse(+)`로 전량 복구 후 `consume(-)` 재차감. 음수 합계를 허용하고 0으로 자르지 않는다. 배송 중(`Purchase.status=ordered`)은 재고에 합산하지 않는다.
- **식사 상태는 3개뿐이고 3×3 전이 전부 허용 (D-04).** unrecorded / eaten / skipped. ‘취소’ = unrecorded로 설정. ‘다르게 먹음’은 상태가 아니라 수정 동작. 완료된 날(`DayCompletion`)에서 수정·취소가 일어나면 완료를 해제한다.
- **과거 스냅샷은 불변 (NFR-02).** `MealItemSnapshot`에 당시 제품명·수량·영양을 복사한다. 제품·템플릿 변경은 과거 합계를 바꾸지 않는다. 유일한 예외는 D-03: 영양 **미상(null)** 스냅샷만 사용자 확인 후 채우고 출처 ‘사후 보완’을 남긴다.
- **재고 단위와 환산 (D-02, D-11, D-13).** 제품마다 `stock_unit`(g/ml/ea), ea 제품은 표시용 `unit_label`(팩·개·통), 포장 1개당 재고 단위 수 `units_per_package`(입고 = 구매 수량 × N), 선택적 `pack_weight_g`(ea 1단위의 g). ea↔g 변환은 `pack_weight_g`가 있을 때만. 영양 기준 단위는 제품 `stock_unit`과 같거나 g뿐이고 `serving`은 없다. 원장 이동이 있는 제품의 `stock_unit` 변경은 422로 거부한다. 수량·영양 컬럼은 `numeric`(소수 허용), 반올림은 화면에서만. 영양 기준량과 실제 섭취량을 분리한다(“가루 45g ≠ 단백질 45g”).
- **null은 미상, 0은 확인된 0.** 외부 식사 영양 미입력은 null. ‘안 먹음’은 섭취 0, ‘미기록’은 미상. 주간·월간 평균은 완료 + 영양 완전인 날만 포함하고 유효일 0일이면 ‘데이터 없음’. 메뉴명으로 영양을 자동 계산하는 척 하지 않는다(사용자가 요청하지 않은 값을 만들어 넣지 않는다는 뜻). 단계 6 의 AI 추정은 사용자가 요청하고 저장으로 확인한 초안만 기록이 되며, 그 값은 통계에 그대로 포함하고 화면에 매번 '추정' 표시를 하지 않는다(처음 쓸 때 한 번 안내·동의). 모델이 추정하지 못한 칸은 null 로 둔다(DEC-106).
- **사용자 격리 (NFR-04).** 모든 사용자 데이터 테이블에 `user_id`. 모든 조회·수정은 토큰 사용자로 강제하고, 타인 소유 FK(예: `template_id`)는 저장 전 소유자 검사로 거부한다. 타인 리소스 ID 요청은 존재 여부와 무관하게 **404**이며 403은 쓰지 않는다 (D-06).
- **인증은 stateless JWT (D-07).** 서버가 서명한 JWT를 HttpOnly·Secure·SameSite 쿠키에 담는다. DB 세션 테이블·Redis 등 서버 세션 저장소를 만들지 않는다. 로그아웃 = 쿠키 삭제. 카카오 콜백은 API(`/api/v1/auth/kakao/callback`)가 받아 쿠키 발급 후 웹 `/`로 302 하며 웹 처리 화면은 없다 (D-14). 웹·API는 같은 오리진이고 `/api/*`만 NestJS로 보낸다(운영 Caddy, 개발 Next rewrite). 개발 중 카카오 리다이렉트는 `localhost`.
- **알림은 발송 시점에 판정하고 유니크로 중복을 막는다 (D-12 보완, DEC-074·075).** 예약 행을 미리 만들지 않는다. 매분 스케줄러가 시각·계획(D-01)·쓰는 끼니·미기록 여부를 계산해 보낼 때만 `NotificationDelivery` 행을 유니크 (user, type, target_date, `target_key`, `seq`) insert 로 선점한다(`target_key` 는 끼니·제품을 담는 NOT NULL 문자열이라 `NULLS NOT DISTINCT`·원시 SQL 이 필요 없다). 취소로 미기록이 되면 다음 판정에서 다시 대상이 될 뿐 행을 되돌리지 않는다. 같은 알림은 한 번, `sent` 는 재발송하지 않는다(전달은 최소 한 번, 같은 tag 로 덮어씀).
- **시각은 `timestamptz`(UTC), 식사·체중·완료 날짜는 사용자 시간대 기준 `date`로 별도 저장.** 기본 시간대 Asia/Seoul.
- **업무 로직은 NestJS API에만 둔다 (NFR-07).** Next 서버에 재고·식단 규칙을 중복하지 않는다.
- **소스(sauce)는 `Product.is_stock_tracked=false`** 플래그로 재고 차감 제외 (D-09). 선택적 `default_serving_amount`로 계산한 영양의 출처는 `manual_estimate`.
- **'계획 없음'(`none`)은 자유 끼니 (D-18).** 화면 문구는 '자유 끼니'. 미기록 자유 끼니만 완료·통계·예상에서 제외하고, 먹었음·안 먹음으로 기록하면 포함한다. `User.activeSlots`에 없는 끼니는 오늘 화면·격자에서 숨기되 기록이 있는 날에는 보인다. 날짜 예외는 캘린더와 S-11(식단 끼니의 미래 날짜만) 양쪽에서 만든다.
- **계획 유형은 `template|none` 둘뿐 (D-19).** '외부 식사 예정'은 없다. 외부 식사는 기록 종류 `MealRecord.kind=outside`로만 존재하며 화면 문구는 '식단 외 식사'(`home`은 '내 식품'). 하루 완료 = 쓰는 끼니 중 식단 끼니에 미기록 없음이고 목표 달성과 분리한다(D-20). 화면 어휘: 템플릿 → 식단, 주간 반복 계획 → 식단표(DEC-060).
- **식단 외 식사의 메뉴는 여러 줄 (D-19 보완, DEC-103).** `meal_outside_items`(이름 + 영양 nullable, 수량 없음, 재고 무관). 쓰기는 `outsideItems[]` 로 통째로 바꾼다. 내 식품(스냅샷)과 섞지 않으며 친구에게는 이름만 나간다(`outsideMenus`).
- **추가 간식은 `slot=extra`, `id`로 식별 (D-10).** 정규 5슬롯만 (user, date, slot) 유니크. `extra`는 완료 판정의 활성 슬롯에서 제외하고 영양 합계에는 포함한다.

## 구현 순서

단계 0(로그인·배포·사용자 격리) → 1(제품·식단·기록·체중 + 구매·입고·섭취 차감·복구 원장 API, D-15) → 2(순서는 D-20 + DEC-073: 하루 완료 → 통계 → PWA-1 → 알림 → 재고 화면·예측·보정 → PWA 마무리) → 3 EXT-02a 식사 사진 업로드·보관(AI 없음, 리사이즈본 7~30일 보관·20 GB 예산, DEC-069) → 4 끼니 공유 공유-1·2·차단(`docs/sharing-plan.md`, DEC-066, 공유-3 보류 DEC-098) → 5 영양성분표 읽기(OCR 대신 LLM, DEC-099, **보류 DEC-105**) → 6 EXT-02b 식사 사진 AI 추정(**진행 중**: 6a API 구현 DEC-109, 6b 웹 화면 구현 DEC-110, 다음은 평가·운영 키. 5 보다 먼저 한다 DEC-105, 방향 DEC-106, 착수 전 결정 DEC-107, 모델·한도 DEC-108, 계획 `docs/meal-photo-ai-plan.md`, AI 공통 기반을 여기서 만들었다) → 7 크롤링·추천(DEC-071). 화면 묶음은 `screens.md` §8, 완료 조건은 `requirements-phase1.md` §4. 정합성·격리·스냅샷·백업 복구를 UI 장식보다 먼저 검증한다. D-03 보완 흐름은 2단계로 확정됐다(D-16). '계획 없음' 슬롯은 자유 끼니로 확정됐다(D-18: 미기록만 집계 제외, 쓰는 끼니는 `User.activeSlots`). 음수 재고는 '재고 확인 필요' 배지만 두고 예측·소진 알림에서 제외한다(D-21). 소진 알림과 식사 알림은 한 체계다(D-22). 단계 2 착수 전 질문은 모두 닫혔다. 핵심 테스트 대상: 사용자 격리, 단위 변환, 재고 트랜잭션·중복 요청·복구, 날짜 예외, 과거 기록 보존, 미기록 통계 제외.

## 저장소 관례

- 커밋 메시지는 한국어, 접두사는 `docs:` / `chore:` 등 Conventional Commits 형식.
- `.gitattributes`로 모든 텍스트 파일을 LF로 고정한다(`.bat`/`.cmd`/`.ps1`만 CRLF).
- 샘플 제품 데이터를 실제 사용자 데이터로 등록하지 않는다. 개인 식단을 기본값으로 하드코딩하지 않는다. (체험 계정의 예시 데이터는 `guestExpiresAt` 이 있는 계정에만 넣는 일반 이름의 식품이며 이 규칙의 예외가 아니다, DEC-113.)
