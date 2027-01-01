# 식단·재고·체중 관리 웹앱 — API 목록 (1차 범위)

버전: v0.1 초안 (2026-11-03) / 근거: [`requirements-phase1.md`](requirements-phase1.md), [`erd.md`](erd.md), [`state-transitions.md`](state-transitions.md), [`screens.md`](screens.md), [`decisions.md`](decisions.md) DEC-025 / 전달 대상: Claude Code

루트 문서의 기능 요구(FR-01~09)·엔터티·상태 기계·화면을 **NestJS API 엔드포인트 단위**로 재배열했다. 경로·이름·요청 형식은 모두 **[제안]**이며 사용자 확정 사항이 아니다. 유일한 확정은 D-04의 `PUT /meal-records/{date}/{slot}` 상태 설정 방식이다. 확장 기능(OCR·사진 분석·크롤링·추천) API는 포함하지 않는다.

## 0. 공통 규칙 [제안]

- 접두사 `/api/v1`, JSON. 업무 규칙은 모두 이 API에 둔다(NFR-07). Next 서버는 화면만 담당한다.
- 인증은 카카오 OAuth 후 서버가 서명한 JWT를 HttpOnly·Secure·SameSite 쿠키로 발급한다(stateless, 서버 세션 저장소 없음, **D-07**). 모든 리소스는 토큰 사용자 범위로 강제한다(NFR-04). 요청 본문의 FK(제품·템플릿 ID)는 저장 전 소유자 검사로 거부한다.
- 날짜는 사용자 시간대(`User.timezone`, 기본 Asia/Seoul) 기준 `YYYY-MM-DD`. 시각은 ISO 8601 UTC(NFR-02).
- 슬롯 enum: `breakfast | lunch | dinner | afternoon_snack | evening_snack | extra`.
- 수량·영양은 소수 허용. `null`은 미상, `0`은 확인된 0. 서버는 반올림하지 않는다.
- 웹과 API는 같은 오리진이다. 운영은 Caddy가 `/api/*`를 NestJS로 보내고, 개발은 Next rewrite로 `/api/*`를 NestJS 포트로 보낸다. CORS·쿠키 도메인 설정 없음(**D-14**).
- 상태를 바꾸는 요청(POST/PUT/PATCH/DELETE)은 `Origin`(없으면 `Referer`)이 WEB_ORIGIN과 같아야 하며 불일치는 `403`이다(CSRF, DEC-051). D-06의 404 규칙은 리소스 접근에만 해당한다.
- 재고에 영향을 주는 쓰기 요청은 `Idempotency-Key` 헤더를 받는다. (user, key) 재전송은 저장된 응답을 그대로 돌려주고 재차감하지 않는다. 같은 키에 다른 본문이면 `422`(ERD A5).
- 식사 기록 쓰기는 정수 `version`(**D-08**)을 함께 보내고 불일치면 `409`(D-04). 응답은 새 `version`을 돌려준다.
- 오류 본문은 `{ statusCode, code, message, fields? }`(DEC-079). `code` 는 `@diet/shared` 의 `ERROR_CODES` 중 하나이고 화면 문구는 웹이 `code` 로 고른다. `message` 는 개발자용 영어로 화면에 내지 않는다. `fields` 는 검증 실패(`VALIDATION_FAILED`)에만 `[{field, rule}]`, 중첩은 `items.0.quantity`. 업무 거부는 고유 코드(예: `STOCK_UNIT_LOCKED`, `RECORD_CONFLICT`, `WEIGHT_EXISTS`), 그 밖은 상태별 기본 코드(`UNAUTHENTICATED`·`NOT_FOUND`·`CONFLICT`·`INTERNAL` 등). 헬스 체크 본문은 예외.
- 상태 코드: 미인증 `401`, 검증 실패 `422`, 버전 충돌·덮어쓰기 확인 필요 `409`. 타인 리소스와 없는 리소스는 모두 `404`(존재 여부 비노출, **D-06**). `403`은 쓰지 않는다.
- 날짜·슬롯의 계획은 저장하지 않고 `DateOverride` → `WeeklySchedule[weekday]` 순으로 계산하는 함수 하나를 둔다. 오늘 조회·소진 예측·완료 판정·알림 예약이 모두 이 함수를 쓴다(D-01).

## 1. 인증·계정 (단계 0) — FR-01, NFR-04, S-01~S-03, S-70, S-73

| 메서드·경로 | 역할 | 비고 |
| --- | --- | --- |
| `GET /auth/kakao` | 카카오 로그인 시작. OAuth state 생성 후 리다이렉트 | 상태 전이 §7 |
| `GET /auth/kakao/callback` | 카카오에 등록하는 리다이렉트 URI. state·허용 리다이렉트 검증, `User` upsert, JWT 쿠키 발급 후 웹 `/`로 302 | 실패는 `/login?error=1`로 302(사유 비노출). 웹 처리 화면 없음(**D-14**). 개발 중 URI는 `localhost`(D-07) |
| `POST /auth/logout` | 쿠키 삭제(서버 상태 없음). 만료 전 토큰의 강제 무효화는 1차 범위 밖 | 비인증 허용, Origin 검사 적용. 로컬 임시 입력 삭제는 프런트 책임 |
| `GET /auth/demo` | **구현(2026-12-27, DEC-113)**. 체험 계정을 만들 수 있는지 `{ enabled, ttlHours }` | 비인증 허용. 화면이 '체험하기' 버튼을 그릴지 정하는 데 쓴다 |
| `POST /auth/demo` | **구현(DEC-113)**. 체험 계정을 만들고 예시 데이터를 넣은 뒤 JWT 쿠키 발급, 웹 `/` 로 303 | 비인증 허용, 폼 POST(Origin 검사 적용). 살아 있는 체험 쿠키가 있으면 새로 만들지 않고 303. 만들 수 없으면(IP 당 1시간 5개·동시 `DEMO_MAX_ACTIVE`·실패) `/login?demo=busy` 로 303. `DEMO_ENABLED` 가 꺼져 있으면 404. 쿠키 수명은 계정 만료 시각까지 |
| `GET /me` | 프로필(`nickname`·`statusMessage`·`avatarId`, DEC-104)·시간대·온보딩 완료 여부·`guestExpiresAt`(체험 계정이면 지워지는 시각, 아니면 null, DEC-113) | 체험 계정은 `@NoGuest()` 엔드포인트(친구 초대 만들기·받기, AI 동의·추정)에서 `422 DEMO_NOT_ALLOWED`, 만료 뒤에는 모든 요청이 401 |
| `PATCH /me` | 닉네임·시간대·`activeSlots`(쓰는 끼니, 1개 이상, D-18) 수정, `onboarded: true`로 첫 설정(S-03) 완료 표시 | 시간대 변경 시 pending 알림 재예약(단계 2) |
| `PUT /me/profile` | **구현(2026-11-22, DEC-104)**. 프로필 저장(multipart): `nickname`(필수, 1~30자)·`statusMessage`(한 줄 60자, 없거나 비면 지움)·`file`(사진, 선택)·`removeAvatar`(선택) → `MeDto`. 요청 하나로 통째로 바꾼다 | `file` 이 없으면 사진은 그대로, `removeAvatar=true` 면 지움. 사진은 JPEG·PNG·WebP 10 MB(초과 413), 읽을 수 없으면 `422 PHOTO_UNSUPPORTED` 이고 글자도 바뀌지 않는다. 사진 바꾸기 하루 10번 초과 `422 PHOTO_DAILY_LIMIT`, 저장 공간 가득 `422 PHOTO_STORAGE_FULL`. 사진은 만료 없이 보관 |
| `GET /profiles/{userId}` | **구현(DEC-104)**. 프로필 보기 `ProfileDto`: `userId`·`nickname`·`statusMessage`·`avatarId`·`isMe`·`isFriend` | 본인·친구·같은 친구가 있는 사람만. 끼니 공개 범위와 무관. 차단·탈퇴·남·없는 id 는 같은 404 |
| `GET /profiles/{userId}/avatar?size=thumb` | **구현(DEC-104)**. 프로필 사진(JPEG, 보기용 긴 변 800 px·썸네일 160 px 정사각) | 판정은 위와 같다. 사진 없음·파일 없음도 404. 캐시 규칙은 §8-1 과 같다(ETag 는 `avatarId` 기준) |
| `DELETE /me` | 계정 소프트 삭제(`deleted_at`) | 2단계 확인은 화면 책임. 개인 데이터 삭제 절차 문서화 필요 |
| `GET /health` | 상태 확인(비인증). DB `SELECT 1` 포함, 실패면 `503` | NFR-05 |
| `GET /docs` | Swagger UI. 운영 환경에서는 비활성 | D-05 |

## 2. 목표 (단계 1) — FR-01, S-51

| 메서드·경로 | 역할 | 비고 |
| --- | --- | --- |
| `GET /goals` | 목표 이력 목록. 현재 적용 중 표시 | |
| `POST /goals` | 새 목표 추가. `effective_from` 기본 오늘 | 이전 행은 보존(이력) |
| `GET /goals/effective?date=` | 특정 날짜에 적용되는 목표 | 그 날짜 이하 중 가장 늦은 행. 통계·오늘 화면도 같은 규칙 |

## 3. 제품·영양 (단계 1) — FR-02, D-02, D-03, S-30~S-33

| 메서드·경로 | 역할 | 비고 |
| --- | --- | --- |
| `GET /products?q=&archived=` | 목록·검색. 영양 미등록·재고 비관리(소스) 배지 | |
| `POST /products` | 제품 등록. 선택 `initialStock`이 있으면 `StockReceipt(purchase_id=null)` + `StockMovement(initial)`을 같은 트랜잭션에서 생성 | 영양 정보 없이 저장 가능 |
| `GET /products/{id}` | 상세: 현재 영양 버전, 현재 재고·소진 예정, 구매 이력, 사용 중 템플릿 | |
| `PATCH /products/{id}` | 기본 정보 수정(`unit_label`, `units_per_package`, `pack_weight_g`, `is_stock_tracked`, `default_serving_amount`, 링크 등) | 과거 스냅샷 불변. `stock_unit`은 원장 이동이 1건이라도 있으면 `422`(**D-13**) |
| `POST /products/{id}/archive` · `POST /products/{id}/unarchive` | 보관·복구 | |
| `GET /products/{id}/nutrition` | 영양 버전 목록(현재 + 이력) | |
| `POST /products/{id}/nutrition` | 새 버전 저장, 이전 버전 `superseded_at` 설정. 응답에 영양 미상 스냅샷 건수 포함 | D-03 1단계. `basisUnit`은 제품 `stock_unit`과 같거나 g(`pack_weight_g` 있는 ea 제품), 아니면 `422`(**D-11**) |
| `POST /products/{id}/nutrition/backfill` | `kcal null`인 스냅샷만 현재 버전으로 채우고 출처 ‘사후 보완’·시각 기록 | D-03 2단계. 사용자 확인 후 호출. 값이 있는 스냅샷은 변경 안 함 |

## 4. 구매·입고 (단계 1) — FR-03, S-34, S-35

| 메서드·경로 | 역할 | 비고 |
| --- | --- | --- |
| `GET /purchases?status=` | 배송 중(`ordered`)·입고 완료(`received`)·취소 목록 | 배송 중은 재고 미포함 표시 |
| `POST /purchases` | 구매 등록. `received: true`면 즉시 입고 처리 | Idempotency-Key |
| `PATCH /purchases/{id}` | `ordered` 상태에서만 수정 | |
| `POST /purchases/{id}/receive` | 받았음: 입고 수량 기본값 = 구매 수량 × `units_per_package`, 요청 `quantity`로 덮어쓰기 가능(**D-11**). `StockReceipt` + `StockMovement(receipt)` 생성 | 1 트랜잭션, Idempotency-Key |
| `POST /purchases/{id}/cancel` | `ordered`만 취소 | ERD enum `cancelled` |
| `POST /stock-receipts` | 구매 이력 없는 기존 보유분 초기 등록 | FR-03 제안. reason `initial` |

## 5. 재고·원장·소진 예측 (단계 2) — FR-03, FR-08, S-40~S-42

| 메서드·경로 | 역할 | 비고 |
| --- | --- | --- |
| `GET /stock` | 제품별 현재 재고(`SUM(delta)`), 배송 중 수량 별도, 소진 예정일, 수준 배지(정상/소진 임박/소진/재고 확인 필요/예측 불가), 미기록 과거 식사가 있으면 ‘추정 신뢰도 낮음’ 플래그 | 음수는 0으로 자르지 않고 그대로 노출 |
| `GET /stock/{productId}` | 상세: 날짜별 예정 소비·입고 예정 등 예측 근거 | 오늘 이미 `eaten`인 슬롯은 예정량에서 제외 |
| `GET /stock/{productId}/movements?cursor=` | 원장 목록. 사유·시각·연결 식사 | 수정·삭제 API 없음(append-only). 최근 것부터 30건, 응답 `{items, nextCursor}` |
| `POST /stock/{productId}/adjustments` | 실측 잔량 보정·폐기·다른 용도 소비. `delta` 또는 `measuredQuantity`, `note` 필수 | reason `adjust | waste | other_use`. Idempotency-Key. **2026-11-11 구현은 실측 잔량만**(DEC-078): `{measuredQuantity ≥ 0, unit?, note?}`, 사유 선택, `unit` 은 stock_unit 또는 단위 중량 있는 ea 의 g, 차이 0 이면 이동 없음. 응답 `{productId, delta, currentStock, movementId}`. 비관리 제품 422. **2026-11-12 (DEC-080)**: 폐기·다른 용도는 화면 하나로 받아 항상 `reason=waste`(`other_use` 미사용), 사유 선택, 현재 재고를 넘어도 거부하지 않음(음수 허용) |

DEC-080 계산 규칙(2026-11-12): 소진일 = 필요량을 채우지 못하는 첫 식단 끼니의 날짜, 범위 60일(넘으면 소진일 `null` + '60일 넘게 충분'). 오늘 `eaten`·`skipped` 는 예정에서 빼고 오늘 미기록은 넣는다. `activeSlots` 밖 끼니·보관 제품 제외. 신뢰도 낮음은 제품별(마지막 `adjust` 이후, 없으면 첫 이동 이후의 과거 미기록 식단 끼니). 임박 N = `stock_depletion` 설정의 `daysBefore`. 날짜 예외 저장 응답에 소진일이 바뀐 제품 목록을 싣는다(S-24, 미리보기 API 없음).

구현(2026-11-12, DEC-080): `GET /stock` → `{today, daysBefore, horizonDays, items[]}`, 항목은 `{productId, name, brand, stockUnit, unitLabel, packWeightG, currentStock, orderedQuantity, level, depletionDate, daysLeft, beyondHorizon, lowConfidence, purchaseUrl}`, `level` 은 `untracked|check_needed|depleted|unpredictable|imminent|ok`. `GET /stock/{productId}` 는 여기에 `today·daysBefore·horizonDays·archived·planned[{date, quantity}]`. 보정은 `measuredQuantity`(맞추기, 차이 0 도 delta 0 인 `adjust` 를 남김) 또는 `wasteQuantity`(> 0, `waste`) 중 정확히 하나. `GET /days/{date}` 는 오늘일 때 `depleting`(소진 임박 항목)을 싣고, `PUT /plans/overrides/{date}/{slot}`·`POST /plans/overrides/batch` 응답에 `depletionChanges[{productId, name, before, after}]` 가 붙는다(해제·식단표 변경에는 없음). `POST /plans/overrides/batch/preview` 는 만들지 않는다.

변경(2026-11-14, DEC-081): 남은 양 화면을 식품 화면에 합치면서 `GET /stock/{productId}` 의 `planned` 와 보정의 `wasteQuantity` 를 뺐다. `POST /stock/{productId}/adjustments` 는 `{ measuredQuantity(필수, ≥ 0), unit?, note? }` 만 받고 항상 `adjust` 이동을 만든다(버리거나 준 양도 남은 양을 맞춰 반영). 차이 0 인 이동은 수량 단위 잠금(`stockUnitLocked`, D-13)에 세지 않는다. `depletionChanges` 는 예측 계산이 실패하면 빈 배열이고 저장은 그대로 성공한다. `lowConfidence` 는 식단표 칸이 마지막으로 바뀐 날과 그 앞 날짜를 세지 않는다. 웹은 `GET /stock` 을 식품 목록(S-30)에, `GET /stock/{productId}`·`/movements` 를 식품 상세(S-32)에 쓴다.

## 6. 식단 템플릿 (단계 1) — FR-04, S-20, S-21

| 메서드·경로 | 역할 | 비고 |
| --- | --- | --- |
| `GET /meal-templates` | 목록. 1회 영양 합계(불완전 표시), 사용 중인 요일·슬롯 수 | |
| `POST /meal-templates` | 생성(`name`, `items[{productId, quantity, unit, sortOrder}]`) | `items` 는 1개 이상(빈 템플릿 `422`, DEC-057). 타인 제품 ID 거부. `unit`은 g/ml/ea, 단위 중량 없는 ea 제품에 g는 `422`(D-02·D-11) |
| `GET /meal-templates/{id}` | 상세 | |
| `PUT /meal-templates/{id}` | 이름·품목 전체 교체 | `items` 1개 이상. 과거 스냅샷 불변 |
| `POST /meal-templates/{id}/archive` · `.../unarchive` | 보관·복구 | |

## 7. 주간 반복·날짜 예외 (단계 1) — FR-04, D-01, S-22~S-24

| 메서드·경로 | 역할 | 비고 |
| --- | --- | --- |
| `GET /plans/weekly` | 요일 7 × 슬롯 5 격자 | |
| `PUT /plans/weekly/{weekday}/{slot}` | 셀 단위 설정(`planType`, `templateId`) | `template`이면 `templateId` 필수 |
| `PUT /plans/weekly` | 격자 전체 교체(요일 복사용) | §12 미정 |
| `GET /plans/overrides?from=&to=` | 기간 내 예외 목록 | |
| `PUT /plans/overrides/{date}/{slot}` | 단일 예외 설정 | |
| `DELETE /plans/overrides/{date}/{slot}` | 예외 해제 → 반복 계획 복귀 | |
| `POST /plans/overrides/batch` | 기간·슬롯 일괄 변경(출장). `batch_id` 반환 | 유지할 슬롯은 제외 가능 |
| `DELETE /plans/overrides/batch/{batchId}` | 묶음 단위 해제 | |
| `POST /plans/overrides/batch/preview` | 적용 전 예정 소비 감소분·소진일 변화 계산(저장 없음) | S-24. 소진 예측 함수 재사용. **단계 2**(D-15 예측과 함께) |
| `GET /plans/resolved?from=&to=` | 날짜·슬롯별 적용 계획(예외 우선) | D-01 계산 함수를 그대로 노출 |

계획 변경은 기존 `MealRecord`를 수정하지 않는다(FR-04). 예외 등록·해제 시 소진 예측은 조회 시 재계산되고, 해당 슬롯의 pending 알림은 유형 변경·취소된다.

## 8. 날짜 요약·식사 기록·하루 완료 (기록 단계 1, 완료 단계 2) — FR-05, FR-06, D-01, D-04, S-10~S-14

| 메서드·경로 | 역할 | 비고 |
| --- | --- | --- |
| `GET /days?from=&to=` | 캘린더·통계용 날짜별 요약: 완료 여부, 예외 유무, 식단 외 식사 기록 유무(`hasOutside`, D-19), 미기록 수. 활성 슬롯 = 쓰는 끼니 중 계획 있는 슬롯 + 기록된 자유 끼니(D-18) | S-23 |
| `GET /days/{date}` | 오늘 홈 한 번에: 쓰는 끼니(+기록이 있는 숨긴 끼니, D-18) + 기록 상태, 영양 합계(기록/계획 포함 예상/해당 날짜 목표), 영양 누락 수, 추가 간식, 다음 식사, 체중, 완료 상태, 소진 임박 제품 | S-10. §12 미정(묶음 여부) |
| `GET /meal-records/{date}/{slot}` | 슬롯 상세. 레코드가 없으면 계산된 계획을 `status=unrecorded`, `version=null`로 반환 | 미래 레코드를 만들지 않음(D-01) |
| `PUT /meal-records/{date}/{slot}` | **상태 설정** `{status, kind(home|outside), items[{productId, quantity, unit}], outsideItems[{name, kcal?, carbG?, proteinG?, fatG?, source?, aiEdited?, aiOriginal?{name, kcal, carbG, proteinG, fatG}}], version}`. `kind=outside` 의 `eaten` 은 `outsideItems` 1~20줄(이름 필수, 없으면 `422 OUTSIDE_MENU_REQUIRED`, DEC-103). 서버가 이전 스냅샷과의 차이로 `consume_reverse(+)` 후 `consume(-)` 생성. 완료된 날이면 `DayCompletion` 해제. 해당 슬롯 pending 알림 `skipped`. 응답에 새 `version`과 `stock_check_needed` 항목 포함 | **확정(D-04, DEC-025)**. 1 트랜잭션, Idempotency-Key, 버전 불일치 `409`. 재고 부족이어도 저장을 막지 않음. `kind=home` 의 `eaten` 은 `items` 1개 이상(빈 식사는 `422`, 안 먹음으로 기록), 조회는 `skipped` 에도 계획 품목을 '예정' 으로 포함(DEC-057) |
| `POST /meal-records/{date}/extra` | 추가 간식 생성 | 같은 날 다건, `id`로 식별(**D-10**) |
| `PUT /meal-records/{date}/extra/{id}` · `DELETE .../extra/{id}` | 추가 간식 수정·삭제. 삭제 시 차감 전량 복구 | |
| `GET /days/{date}/completion` | 완료 가능 여부(`canComplete`·`blocker`: future / before_signup / unrecorded), 보이는 끼니 처리 현황(`slots[].counted`), 막는 미기록 식단 끼니 `unrecorded[]`, 막지 않는 미기록 자유 끼니 `unrecordedFree[]`, `nutritionComplete`·`missing` 예측, 현재 완료 | **구현(2026-11-08, DEC-065)**. `GET /days/{date}` 의 `completionCheck` 와 같은 계산. 미기록 자유 끼니는 막지 않음(D-18) |
| `PUT /days/{date}/completion` | 하루 완료 `{skipUnrecordedFree?}`. 식단 끼니 미기록·미래·가입 전 날짜는 `422`. `skipUnrecordedFree=true` 면 미기록 자유 끼니를 같은 트랜잭션에서 `skipped` 로 저장(S-14 '아니오', D-19). `nutritionComplete` = 기록된 합계에 미상 없음. 이미 완료된 날은 `nutritionComplete` 만 재계산(멱등, `completedAt` 유지) | **구현**. 목표 달성과 무관(D-20) |
| `DELETE /days/{date}/completion` | 완료 해제. 없는 날도 `204` | **구현** |

`PUT /meal-records` 처리 순서(ERD §4-1·4-2): `IdempotencyKey` 삽입 → `version` 비교 → `MealRecord` 상태·종류 갱신 → 기존 `MealItemSnapshot`의 `deducts_stock` 항목마다 `consume_reverse(+)` → 새 스냅샷 생성(현재 `ProductNutritionVersion` 복사) → `deducts_stock` 항목마다 `consume(-)` → `DayCompletion` 해제 → 알림 `skipped` → 응답 저장. 외부 식사 항목은 이동 0, `is_stock_tracked=false` 제품은 차감 제외.

### 8-1. 식사 사진 (단계 3, EXT-02a) — DEC-069·DEC-086·DEC-087

| 엔드포인트 | 설명 | 비고 |
| --- | --- | --- |
| `POST /meal-photos` | multipart `file`(JPEG·PNG·WebP, 10 MB 이하), 선택 `mealRecordId`. 없으면 **임시 사진**(기록 저장의 `photoIds` 로 붙임), 있으면 그 기록(본인·먹었음)에 바로 붙임 | **구현(2026-11-15)**. 리사이즈본·썸네일만 저장, EXIF 없음. 형식 `422 PHOTO_UNSUPPORTED`, 크기 `413`, 하루 10장(지운 것까지 센 올리기 30번, DEC-089) `422 PHOTO_DAILY_LIMIT`, 기록당 5장 `422 PHOTO_RECORD_LIMIT`, 먹지 않은 기록 `422 PHOTO_RECORD_NOT_EATEN`, 타인 기록 `404`. 기록의 `version`·완료는 그대로 |
| `GET /meal-photos/{id}` | 사진 파일(JPEG). `?size=thumb` 는 320 px | **구현**. 타인·삭제·보관 기간 지남은 `404`. 서명 URL 없음 |
| `DELETE /meal-photos/{id}` | 사진 삭제 | **구현**. 기록의 `version`·완료는 그대로 |

기록 쪽: `PUT /meal-records/...`·`POST .../extra` 본문에 `photoIds[]`(붙이기만, status=eaten 에서만), 응답 `MealRecordDto.photos[]`(`id, width, height, createdAt, expiresAt, expired`). 기록이 '먹었음'이 아니게 되거나 추가 간식을 지우면 사진도 지운다. 정리 작업(만료·임시 사진)은 다음 작업.

정리(DEC-087, 매일 04:00): 임시 사진은 24시간 뒤 삭제, 보관 일수(7~30일)를 다시 계산해 만료된 사진의 파일을 지우고 `expired=true` 자리만 남긴다. 저장 공간이 차면(보관량 20 GB 이상 또는 디스크 80 % 초과) `POST /meal-photos` 는 `422 PHOTO_STORAGE_FULL`. 기록 저장은 사진 없이 그대로 된다.

### 8-2. 끼니 공유 (단계 4, 공유-1a) — DEC-066·DEC-090, [`sharing-plan.md`](sharing-plan.md)

**구현(2026-11-16)**. 남의 데이터를 읽는 유일한 경로다. 볼 수 없는 모든 경우(친구 아님·비공개·친구별 끄기·탈퇴·없는 사용자)는 같은 404.

| 메서드·경로 | 역할 | 비고 |
| --- | --- | --- |
| `GET /me/sharing` · `PUT /me/sharing` `{visibility?, shareWeight?}` | 내 끼니 공개 범위 `private`(기본)·`friends`, 몸무게 공개 `shareWeight`(기본 false, DEC-101) | `private` 로 바꾸면 모든 친구에게 즉시 404. 둘 중 하나는 필수, 보내지 않은 쪽은 그대로(둘 다 없으면 422) |
| `POST /friend-invites` | 초대 링크 만들기 → `{id, code, url, expiresAt}` | 1회용·7일. 쓸 수 있는 링크 5개까지 `422 FRIEND_INVITE_LIMIT` |
| `GET /friend-invites` | 아직 쓸 수 있는 내 링크 | |
| `GET /friend-invites/{code}` | 미리보기 `{nickname}` | **로그인 불필요**. 만료·소진·철회·초대자 탈퇴는 404 |
| `POST /friend-invites/{code}/accept` | 수락 → 즉시 친구, `FriendDto` | 내 링크 `422 FRIEND_INVITE_OWN`, 이미 친구 `422 FRIEND_ALREADY`, 친구 50명 `422 FRIEND_LIMIT`, 쓸 수 없는 링크 404. 공개 범위는 바꾸지 않는다 |
| `DELETE /friend-invites/{id}` | 철회 | 남의 링크 404 |
| `GET /friends` | 친구 목록 `FriendDto[]`: `userId`·`nickname`·`statusMessage`·`avatarId`(DEC-104)·`since`·`shareToFriend`(내 스위치)·`shared`(내가 볼 수 있는가)·`today`(친구 시간대 오늘의 `date`·`activeSlots`·`recordedSlots`·`completed`, 볼 수 없으면 null) | 탈퇴한 친구는 빠진다 |
| `PATCH /friends/{userId}` `{shareToFriend?, shareWeightToFriend?}` | 이 친구에게만 내 끼니 끄기·켜기, 내 몸무게 켜기·끄기(기본 꺼짐, DEC-101) | 친구가 아니면 404. 둘 다 없으면 422. 끼니를 끄면 몸무게 스위치도 꺼진다 |
| `DELETE /friends/{userId}` | 친구 끊기(양쪽 즉시) | |
| `POST /friends/{userId}/block` | 차단(204): 친구가 끊기고 어느 쪽의 초대 링크도 404, 서로의 반응·댓글 숨김·알림 막기 | 지금 친구만. 그 밖(상대가 나를 차단함 포함)은 404, 이미 내가 차단했으면 204. DEC-097 |
| `DELETE /friends/{userId}/block` | 차단 해제(204, 관계 행 삭제 — 친구로 돌아가지 않음) | 내가 차단한 사람만, 그 밖은 404 |
| `GET /friends/blocked` | 내가 차단한 사람 `[{userId, nickname}]`(닉네임 순, 탈퇴 대기 포함) | 나를 차단한 사람은 없다 |
| `GET /friends/{userId}/days/{date}` | 친구의 하루 `SharedDayDto`: `owner`, `date`·`today`·`firstDate`, `slots[]`·`extras[]`(`recordId`·`slot`·`status`·`kind`·`outsideMenus[]`(이름만, DEC-103)·`items[{name, quantity, unit, displayUnit}]`·`photos[{id, width, height, expired}]`), `nutrition`(기록된 합계), `completed`, `weight`(`{weightKg, recent[{date, weightKg}]}` 또는 null) | 미래·가입 전 404. 미기록 자유 끼니는 빠지고(D-18) 미기록 식단 끼니는 상태만. 계획·식단 이름·목표·재고는 없다. `weight` 는 친구가 몸무게 공개와 나에 대한 친구별 스위치를 둘 다 켰을 때만 값이고 아니면 null, `recent` 는 그날까지 7일(가입일에서 자름, 기록 없는 날 null), 목표 체중은 없다(DEC-101) |
| `GET /friends/{userId}/meal-photos/{photoId}?size=thumb` | 친구의 식사 사진(JPEG) | 기록에 붙은 사진만. 캐시 규칙은 §8-1 과 같다 |

### 8-3. 끼니 반응·댓글 (단계 4, 공유-2a) — DEC-092

`userId` 는 기록의 소유자, `recordId` 는 `SharedMealDto.recordId`(내 기록은 `MealRecordDto.id`). 볼 수 없는 기록·미기록·남의 기록은 모두 404.

| 메서드·경로 | 설명 | 비고 |
| --- | --- | --- |
| `GET /days/{date}/social` | 내 하루의 기록별 `RecordSocialDto[]`: `recordId`·`reactions[{emoji,count}]`·`myReaction`(늘 null)·`commentCount` | 미기록 끼니는 없다 |
| `PUT /friends/{userId}/meal-records/{recordId}/reaction` `{emoji}` | 반응(한 사람 1개, 다시 보내면 교체) → `RecordSocialDto` | 친구만. 내 기록은 404. 허용 외 이모지 422 |
| `DELETE /friends/{userId}/meal-records/{recordId}/reaction` | 내 반응 지우기 → `RecordSocialDto` | 없어도 200 |
| `GET /friends/{userId}/meal-records/{recordId}/comments` | 댓글 `CommentDto[]`(오래된 순): `id`·`userId`·`nickname`·`avatarId`(DEC-104)·`body`·`createdAt`·`likeCount`·`likedByMe`·`mine`·`canDelete` | 소유자 본인도 자기 `userId` 로 부른다. 기록당 100개까지라 전부 준다 |
| `POST /friends/{userId}/meal-records/{recordId}/comments` `{body}` | 댓글 쓰기(앞뒤 공백 뗀 1~500자) → 갱신된 `CommentDto[]` | 100개째 뒤는 `422 COMMENT_LIMIT` |
| `DELETE /friends/{userId}/meal-records/{recordId}/comments/{commentId}` | 댓글 삭제(행 삭제) | 쓴 사람 또는 기록 소유자. 그 밖에는 404 |
| `PUT /comments/{commentId}/like` · `DELETE …/like` | 댓글 좋아요·취소 → `{likeCount, likedByMe}` | 댓글이 달린 기록을 볼 수 있어야 한다. 다시 보내도 1개 |

친구의 하루(`SharedMealDto`)에는 `social`(`RecordSocialDto`, 미기록 끼니는 null)이 실린다. `SharedDayDto.owner` 는 `userId`·`nickname`·`avatarId`(DEC-104)다.

친구 코드 요청(`/friends/requests`)·`friend-code` 는 만들지 않는다(DEC-092). 차단 관계인 두 사람은 서로의 댓글·반응을 보지 못하고(같은 친구의 끼니에서도, 목록과 수 모두), 끼니 주인과 차단 관계인 사람의 댓글·반응은 그 끼니에서 모두에게 숨는다. 숨은 댓글의 좋아요는 404 다(DEC-097).

반응·댓글·댓글 좋아요·친구 수락은 쓰기가 끝난 뒤 친구 소식 알림을 보낸다(§11, DEC-096). 응답은 발송을 기다리지 않는다.

### 8-4. 식사 사진 AI 추정 (단계 6a) — DEC-105~109, [`meal-photo-ai-plan.md`](meal-photo-ai-plan.md)

| 엔드포인트 | 설명 | 비고 |
| --- | --- | --- |
| `GET /ai/status` | `{ mealEstimate, consented, consentedAt, dailyLimit, remainingToday }` | **구현(2026-12-21)**. 서버에 키가 없으면 `mealEstimate=false`·`remainingToday=0`(버튼을 보이지 않는다) |
| `PUT /ai/consent` | `{ agreed }` 동의·철회. 응답은 `GET /ai/status` 와 같다 | **구현**. 처음 동의한 시각을 유지. 철회해도 저장한 기록은 그대로 |
| `POST /ai/meal-estimate` | `{ photoIds[0..5], menuNames?[≤20], hint?(≤200자), previousItems?[≤20] }` → `200 { items[{name, kcal, carbG, proteinG, fatG}], remainingToday }`. 사진이 없으면 `menuNames`·`hint`·`previousItems` 중 하나 필수(DEC-114) | **구현**. **저장하지 않는다**(초안, 사용자가 기록을 저장해야 기록이 된다). `503 AI_UNAVAILABLE`, `422 AI_CONSENT_REQUIRED`·`AI_DAILY_LIMIT`·`AI_BUDGET_EXCEEDED`·`MEAL_PHOTO_UNREADABLE`, `502 AI_UPSTREAM`. 남의·지운·만료된 사진은 `404`(D-06). 멱등 키 없음 |

- 값이 null 인 칸은 모델이 추정하지 못한 것이다(미상). 서버는 채우지 않는다.
- `menuNames` 는 사용자가 메뉴 줄에 이름만 적어 둔 메뉴다(DEC-114). 사진과 함께, 또는 사진 없이 이 이름만으로 추정한다. 저장하지 않고 `ai_usages` 에도 남기지 않는다.
- `previousItems` 는 '다시 추정' 때 지금 폼의 줄이다. 모델이 `hint` 에 맞춰 전체 줄을 다시 만든다.
- 초안을 저장할 때 웹은 `outsideItems[]` 의 줄에 `source: 'ai_estimate'` 를, 사용자가 고친 줄에는 `aiEdited: true` 를 싣는다(§8). 서버는 적어 둘 뿐이고 합계·통계·완료 판정은 출처와 무관하다. 소유자 응답 `outsideItems[].source`·`aiEdited` 로 돌려주며 친구 응답에는 없다.
- AI 가 처음 준 이름과 값은 `aiOriginal` 로 함께 싣는다(DEC-111). 서버는 `source` 가 있는 줄에서만 저장하고(`ai_name`·`ai_kcal`…), 이 값이 오면 `aiEdited` 를 화면 값 대신 "지금 줄이 원래 값과 다른가"로 정한다(고쳤다가 되돌린 줄은 false). 소유자 응답 `outsideItems[].aiOriginal`(없으면 null)로 돌려주고, 웹은 다시 저장할 때 그대로 돌려보낸다. 친구 응답에는 없다.
- `POST /ai/meal-estimate` 는 요청의 모양(사진 장수·설명 유무·다시 추정 여부)을 `ai_usages` 에 남긴다(DEC-111). 설명 글·사진·결과는 남기지 않는다.
- 한도: 사용자당 하루 20회(사용자 시간대, 비용이 든 호출만 센다), 서버 전체 월 $30(Asia/Seoul 달, 예약 포함). 값은 환경 변수(`ops.md` §2).

## 9. 체중 (단계 1) — FR-07, S-50

| 메서드·경로 | 역할 | 비고 |
| --- | --- | --- |
| `GET /weights?from=&to=` | 목록 + 요약(최근 7일 실측 평균·측정 횟수, 목표까지 차이, 주·월 변화) | 미측정일은 행 없음. 0으로 채우지 않음 |
| `PUT /weights/{date}` | 입력·수정. 같은 날 기록이 있으면 `overwrite: true` 없이는 `409` | 덮어쓰기 확인 |
| `DELETE /weights/{date}` | 삭제 → 미측정 | |

## 10. 통계 (단계 2) — FR-06, FR-07, S-60

| 메서드·경로 | 역할 | 비고 |
| --- | --- | --- |
| `GET /stats/summary?from=&to=` | 기록 완료율(`completedDays/trackedDays`), 오늘 기준 연속 기록 `currentStreak`(오늘 미완료면 어제부터), 지표별 영양 평균 `averages.{kcal,carbG,proteinG,fatG}`(`average`·`validDays`·`unknownDays`, 제외 이유 = `notCompletedDays` 미완료 + `unknownDays` 영양 미상), 목표 달성일 `goal`(완료 + kcal 완전 + 목표 있던 날 중 kcal ≤ 그 날 목표, D-20), 체중 `weight`(기간 첫·끝 측정, 2회 미만이면 변화 null), 계획 실천율 `adherence`(정확 일치, 자유 끼니로 바꾼 날짜 예외는 분모 제외) | **구현(2026-11-08, DEC-068)**. 유효일 0이면 `null`('데이터 없음'). 미래·가입 전 날짜 제외. 최대 366일, 조회 시 계산 |
| `GET /stats/daily?from=&to=` | 일별 `tracked`·`completed`, 먹었음 기록의 확인된 값 합계(kcal·탄·단·지)와 지표별 `complete`, 당시 목표 `goalKcal`, `weightKg`. 영양 불완전 날 목록은 `completed && !complete.kcal` | **구현**. 불완전 날의 값은 ‘기록된 합계’. 최대 366일 |

## 11. 알림·푸시 (단계 2) — FR-08, FR-09, NFR-05, S-71

| 메서드·경로 | 역할 | 비고 |
| --- | --- | --- |
| `GET /notification-settings` | 슬롯 5종 + 미기록 재알림 + 하루 완료 + 소진 알림 + 친구 소식(`social`) 설정(9종). 행이 없으면 기본값: 끼니·재알림 off, **하루 완료·소진·친구 소식 on**(소진 시각 540 = 09:00, 3일 전). `available` 필드 없음 | DEC-074, DEC-084, DEC-096 |
| `PUT /notification-settings/{kind}` | 종류별 on/off·시각(`notifyMinute`)·재알림 횟수(0~3)·간격·소진 N일 | 발송 시점 판정이라 재예약 없음(DEC-074) |
| `POST /notification-settings/enable-meals` | '알림 켜기' 직후. 켜진 끼니 알림이 없으면 쓰는 끼니를 모두 켬(저장된 시각, 없으면 제안 시각). `{ applied, enabledKinds, settings }` | **구현(DEC-077)**. 하나라도 켜져 있으면 변경 없음, 재알림·소진은 건드리지 않음 |
| `GET /push/public-key` | VAPID 공개키 | |
| `POST /push/subscriptions` | 구독 등록. `endpoint` 유니크, 재등록은 upsert | |
| `POST /push/subscriptions/unsubscribe` | `{endpoint}` 로 구독 해제(`revoked_at`). 로그아웃 시 호출 | 브라우저는 구독 ID 를 모르므로 endpoint 로(DEC-074) |
| `POST /push/test` | `{endpoint}` 이 기기에만 테스트 발송, `{ ok, status, reason }` 반환. 발송 기록에 남기지 않음 | **구현(DEC-075)**. 키 없음 503, 내 활성 구독 아님 404, 410 이면 구독 해제 |
| `GET /notifications?from=&to=` | 발송 이력·상태 조회(기본 최근 7일, 최대 31일, 최신순 200건) | **구현(DEC-075)**. S-71 ‘최근 알림’ |

### HTTP가 아닌 내부 작업(스케줄러)

- **발송 시점 판정(DEC-074)**: 1분마다 켜진 설정을 훑어 "사용자 시간대의 오늘 그 시각이 지났고 15분 안인가 · 계획(D-01 함수)이 식단 끼니인가 · 쓰는 끼니인가 · 미기록인가" 를 계산한다. 보낼 때만 `NotificationDelivery` 를 유니크 (user, type, target_date, target_key, seq) 로 선점(insert)하고 발송한다. 충돌하면 이미 처리된 것이므로 건너뛴다.
- `PushSubscription` 전부에 발송. 한 기기라도 성공하면 `sent`. 404·410 → 구독 `revoked_at`. 429·5xx → 유예 안에서 최대 3회 재시도(`attempts`).
- 유형 ③ 재알림: ① 발송 뒤 `remindAfterMinutes`(기본 60) 간격으로 `seq` 1~`remindMaxCount`(0~3, 기본 1), 여전히 미기록일 때만.
- 유형 ④ 소진: 설정·유형 자리만 두고 판정은 재고 화면·소진 예측 단계에서 추가.
- 예약 시각 15분 초과(재시작 등)는 보내지 않고, 선점했던 `pending` 만 `skipped`(`expired`)로 바꾼다(DEC-075).
- **구현(2026-11-09, DEC-075)**: `@nestjs/schedule` `@Cron(매분)` → `NotificationScheduler.tick` = 만료 → 재시도(임대 50초, 최대 3회, 저장된 `payload`) → 판정(`src/domain/notifications.ts`)·선점·발송. `web-push` `TTL=900`·`urgency=high`. 전달은 최소 한 번(같은 `tag` 로 폰에서 덮어씀).
- **친구 소식(DEC-096)**: 매분 판정이 아니라 반응·댓글·좋아요·친구 수락 요청이 쓰기를 끝낸 뒤 `NotificationScheduler.sendNow` 로 바로 선점·발송한다. 유형 `friend_reaction|friend_comment|comment_like|friend_accepted`, `target_key` 는 `기록id:보낸사람id`·`댓글id`·`댓글id:보낸사람id`·`보낸사람id`. 일시 실패는 위 재시도가 이어받는다.
- 매일 04:00 Asia/Seoul 정리 작업: 만료된 `IdempotencyKey`, 90일 지난 발송 기록 삭제, 식사 사진 정리(§8-1, DEC-087)(`src/maintenance/`).

## 12. 미정·결정 필요

문서에 답이 없어 구현 전에 정해야 할 항목. 괄호는 Claude Code 권고이며 사용자 미확정이다. 결정되면 `decisions.md`에 DEC-### 항목으로 올린다.

1. ~~**타인 리소스 응답 코드**~~ → **404로 확정(D-06, 2026-11-05)**. G-03 문구를 ‘찾을 수 없음’으로 맞춤.
2. ~~**`version` 형식**~~ → **정수 `version` 컬럼으로 확정(D-08, 2026-11-05)**. ERD 수정 완료.
3. ~~**오늘 홈 조회**~~ → **`GET /days/{date}` 하나로 묶음(단계 1 구현, 2026-11-06)**. 단계 2 의 소진 임박·완료 상태도 같은 응답에 붙인다.
4. ~~**주간 계획 저장 단위**~~ → **셀 단위 + 격자 전체 교체 둘 다(단계 1 구현, 요일 복사는 전체 교체 사용)**.
5. ~~**추가 간식 식별**~~ → **§8 형태(`id` 경로)로 확정(D-10, 2026-11-05)**.
6. ~~**낙관적 잠금 범위**~~ → **1차는 식사 기록만(D-08, 2026-11-05)**.
7. ~~**D-03 보완 흐름**~~ → **2단계(응답 `unknownSnapshotCount` + `backfill`)로 확정(D-16, DEC-054, 2026-11-06)**. §3 표 그대로 구현됨.
8. ~~**OpenAPI 문서**~~ → **NestJS Swagger로 생성하고 프런트 타입을 그 산출물에서 생성(D-05, 2026-11-05)**.
9. `POST /push/test`, `GET /notifications` 포함 여부 (screens §9-5와 연동).
10. 끼니 공유(친구) API `/friends`·`/friend-invites`·`/me/sharing`·댓글·좋아요는 [`sharing-plan.md`](sharing-plan.md) §6 (방향 확정, DEC-066). 타인 데이터 읽기는 접근 판정 함수 하나를 거치고 실패는 404(D-06) 로 §0 규칙을 유지한다. 예외: 차단당한 쪽의 친구 요청은 차단 사실을 숨기기 위해 정상 요청과 같은 202 를 돌려준다.

## 13. 단계별 묶음

| 단계 | 엔드포인트 그룹 | 완료 조건(요구사항 §4 대응) |
| --- | --- | --- |
| 0 | §1 인증·계정, `/health` | HTTPS·카카오·사용자 격리(시나리오 7) |
| 1 | §2 목표, §3 제품·영양, §4 구매·입고, §6 템플릿, §7 주간·예외, §8 식사 기록(완료 제외), §9 체중 | 제품 B 등록·수동 영양·반복 식단·예외·실제 기록·일일 합계·체중, 입고·차감·복구 원장(시나리오 1·2·3·4·5, D-15) |
| 2 | §5 재고·예측, §8 하루 완료, §10 통계, §11 알림·푸시, 내부 스케줄러 | 재고 조회·예측·보정, 하루 완료 통계, 대시보드, 알림(시나리오 6·8) |
