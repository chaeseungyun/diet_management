# 식단·재고·체중 관리 웹앱 — ERD (1차 범위 + 확장 참고)

버전: v0.1 초안 (2026-11-03) / 근거 문서: [`requirements-phase1.md`](requirements-phase1.md) §3 권고 엔터티, [`extension-todo.md`](extension-todo.md) 확장 공통 요구, 원본 [`archive/diet-app-requirements-v0.1.md`](archive/diet-app-requirements-v0.1.md)

표기 규칙은 요구사항 문서와 같다. ‘확정’은 사용자와 합의한 범위, ‘제안’은 구현 기본값, ‘미정’은 구현 전에 결정할 항목이다. 이 ERD는 권고 엔터티 목록을 속성·관계 수준으로 구체화한 **제안**이며, §5의 설계 전제는 사용자 확정 사항이 아니다.

- 1차 권고 엔터티 17개를 모두 포함한다. 추가로 `MealTemplateItem`, `IdempotencyKey` 2개를 제안한다(§5 A5·A6).
- 모든 사용자 데이터 테이블은 `user_id`를 가진다. 서버는 모든 조회·수정에서 `user_id`를 세션 사용자로 강제한다(NFR-04).
- 수량·영양은 `numeric`으로 정밀도를 유지하고 화면에서만 반올림한다. 입력되지 않은 값은 `null`이며 0과 구분한다(NFR-02).
- 시각은 `timestamptz`(UTC)로 저장하고, 식사·체중·완료의 날짜는 사용자 시간대 기준 `date`로 따로 둔다(NFR-02).

## 1. 1차 ERD (단계 0~2)

```mermaid
erDiagram
    User ||--o{ GoalHistory : "목표 이력"
    User ||--o{ Product : "소유"
    User ||--o{ Purchase : "구매"
    User ||--o{ StockReceipt : "입고"
    User ||--o{ StockMovement : "재고 원장"
    User ||--o{ MealTemplate : "식단"
    User ||--o{ WeeklySchedule : "주간 계획"
    User ||--o{ DateOverride : "날짜 예외"
    User ||--o{ MealRecord : "섭취 기록"
    User ||--o{ DayCompletion : "하루 완료"
    User ||--o{ WeightRecord : "체중"
    User ||--o{ NotificationSetting : "알림 설정"
    User ||--o{ PushSubscription : "푸시 구독"
    User ||--o{ NotificationDelivery : "알림 발송"
    User ||--o{ IdempotencyKey : "멱등성 키"
    User ||--o{ AiUsage : "AI 호출 사용량 (단계 6)"

    Product ||--o{ ProductNutritionVersion : "영양 버전"
    Product ||--o{ Purchase : "구매 대상"
    Product ||--o{ StockReceipt : "입고 대상"
    Product ||--o{ StockMovement : "원장 대상"
    Product ||--o{ MealTemplateItem : "식단 구성"
    Product o|--o{ MealItemSnapshot : "참조(스냅샷)"
    Product o|--o{ NotificationDelivery : "소진 알림 대상"

    Purchase o|--o{ StockReceipt : "받았음 처리"
    StockReceipt ||--|| StockMovement : "입고 이동"

    MealTemplate ||--o{ MealTemplateItem : "품목"
    MealTemplate o|--o{ WeeklySchedule : "슬롯 배정"
    MealTemplate o|--o{ DateOverride : "예외 배정"
    MealTemplate o|--o{ MealRecord : "계획 출처"

    MealRecord ||--o{ MealItemSnapshot : "품목 스냅샷"
    MealRecord ||--o{ MealOutsideItem : "식단 외 메뉴 줄"
    MealItemSnapshot o|--o{ StockMovement : "차감·복구"

    User {
        uuid id PK
        string kakao_id UK
        string nickname
        string status_message "nullable, 한 줄 (DEC-104)"
        uuid avatar_id "nullable, 프로필 사진 파일 id (DEC-104)"
        timestamptz ai_consent_at "nullable, 식사 사진 AI 추정 동의 시각 (DEC-106)"
        timestamptz guest_expires_at "nullable, 체험 계정이 지워지는 시각. 일반 계정은 null (DEC-113)"
        string timezone "default Asia/Seoul"
        enum[] active_slots "쓰는 끼니, 기본 5개 (D-18)"
        timestamptz created_at
        timestamptz deleted_at "null=활성"
    }
    GoalHistory {
        uuid id PK
        uuid user_id FK
        date effective_from "UK(user_id, effective_from)"
        numeric target_weight_kg
        int daily_kcal
        numeric protein_g
        numeric carb_g "nullable"
        numeric fat_g "nullable"
        timestamptz created_at
    }
    Product {
        uuid id PK
        uuid user_id FK
        string name
        string brand "nullable"
        enum stock_unit "g|ml|ea, 재고 원장 단위. 이동 존재 시 변경 불가 (D-13)"
        string unit_label "ea일 때 표시 단위(팩·개·통), g/ml이면 null (D-11)"
        numeric units_per_package "포장 1개 = 재고 단위 N, 입고 = 구매 수량 x N (D-11)"
        numeric pack_weight_g "nullable, ea 1단위의 g, ea-g 변환 허용 조건"
        bool is_stock_tracked "소스=false"
        numeric default_serving_amount "nullable, 소스 기본 추정량, stock_unit 기준"
        string purchase_url "nullable"
        timestamptz created_at
        timestamptz archived_at
        timestamptz depletion_alerted_at "nullable. 소진 알림을 보낸 시각, 임박에서 벗어나면 null (DEC-084)"
    }
    ProductNutritionVersion {
        uuid id PK
        uuid product_id FK
        numeric basis_amount "기준량"
        enum basis_unit "g|ml|ea, stock_unit과 같거나 g(pack_weight_g 있는 ea 제품) (D-11)"
        numeric kcal "nullable=미상"
        numeric carb_g "nullable"
        numeric protein_g "nullable"
        numeric fat_g "nullable"
        enum source "label|manual_estimate|ai_estimate"
        timestamptz created_at
        timestamptz superseded_at "null=현재 버전"
    }
    Purchase {
        uuid id PK
        uuid user_id FK
        uuid product_id FK
        numeric quantity "구매 수량(포장 단위)"
        date purchased_on
        numeric price "nullable"
        string url "nullable"
        enum status "ordered|received|cancelled"
        timestamptz created_at
    }
    StockReceipt {
        uuid id PK
        uuid user_id FK
        uuid product_id FK
        uuid purchase_id FK "nullable=기존 보유 초기 등록"
        numeric quantity "stock_unit 기준"
        timestamptz received_at
    }
    StockMovement {
        uuid id PK
        uuid user_id FK
        uuid product_id FK
        numeric delta "signed, stock_unit 기준"
        enum reason "receipt|initial|consume|consume_reverse|adjust|waste|other_use"
        uuid receipt_id FK "nullable"
        uuid meal_item_snapshot_id FK "nullable"
        string note "보정·폐기 사유"
        timestamptz created_at
    }
    MealTemplate {
        uuid id PK
        uuid user_id FK
        string name
        timestamptz created_at
        timestamptz archived_at
    }
    MealTemplateItem {
        uuid id PK
        uuid template_id FK
        uuid product_id FK
        numeric quantity
        enum unit "g|ml|ea, D-02 규칙"
        int sort_order
    }
    WeeklySchedule {
        uuid id PK
        uuid user_id FK
        smallint weekday "ISO 1=월..7=일, UK(user_id, weekday, slot) (D-17)"
        enum slot "breakfast|lunch|dinner|afternoon_snack|evening_snack"
        enum plan_type "template|none (D-19)"
        uuid template_id FK "nullable, plan_type=template일 때"
        timestamptz updated_at
    }
    DateOverride {
        uuid id PK
        uuid user_id FK
        date on_date "UK(user_id, on_date, slot)"
        enum slot
        enum plan_type "template|none (D-19)"
        uuid template_id FK "nullable"
        uuid batch_id "nullable, 출장 일괄 변경 묶음"
        string note "nullable"
        timestamptz created_at
    }
    MealRecord {
        uuid id PK
        uuid user_id FK
        date meal_date "사용자 시간대 기준"
        enum slot "5슬롯 + extra"
        int seq "정규 슬롯 0, extra 는 1,2,… UK(user_id, meal_date, slot, seq) (DEC-055)"
        enum status "unrecorded|eaten|skipped"
        enum kind "home|outside (D-17)"
        uuid template_id FK "nullable, 계획 출처"
        bool plan_changed "계획 사전 변경 여부"
        int version "낙관적 잠금, 쓰기마다 +1 (D-08)"
        timestamptz eaten_at "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
    MealOutsideItem {
        uuid id PK
        uuid meal_record_id FK "cascade"
        string name "식단 외 식사의 메뉴 한 줄 (DEC-103)"
        numeric kcal "nullable=미상"
        numeric carb_g "nullable"
        numeric protein_g "nullable"
        numeric fat_g "nullable"
        int sort_order
        enum source "nullable. ai_estimate = AI 초안으로 채운 줄 (DEC-106)"
        bool ai_edited "AI 초안을 고쳐 저장했는가, 기본 false"
        string ai_name "nullable, AI 가 처음 준 이름 (DEC-111). null 이 아니면 원래 값이 있는 줄"
        numeric ai_kcal "nullable, AI 가 처음 준 값. ai_carb_g·ai_protein_g·ai_fat_g 도 같다"
    }
    MealItemSnapshot {
        uuid id PK
        uuid meal_record_id FK
        uuid product_id FK "nullable, 제품 삭제 후에도 보존"
        string product_name "스냅샷"
        numeric planned_quantity "nullable"
        numeric actual_quantity "nullable=미기록"
        enum unit "g|ml|ea"
        numeric basis_amount "nullable, 영양 기준량 스냅샷"
        enum basis_unit "nullable"
        numeric kcal "nullable=미상"
        numeric carb_g "nullable"
        numeric protein_g "nullable"
        numeric fat_g "nullable"
        enum nutrition_source "nullable"
        bool deducts_stock "외부식사에 추가한 집 제품=true"
        bool stock_check_needed "변환 불가·원장 음수 표시"
    }
    DayCompletion {
        uuid id PK
        uuid user_id FK
        date on_date "UK(user_id, on_date)"
        timestamptz completed_at
        bool nutrition_complete "기록 완료와 영양 완전 구분"
    }
    WeightRecord {
        uuid id PK
        uuid user_id FK
        date on_date "UK(user_id, on_date)"
        numeric weight_kg
        timestamptz measured_at
    }
    NotificationSetting {
        uuid id PK
        uuid user_id FK
        enum kind "5슬롯 + unrecorded_remind + stock_depletion + day_complete + social, UK(user_id, kind) (DEC-074·084·096)"
        bool enabled "default false"
        int notify_minute "nullable, 슬롯 알림 시각 0~1439(사용자 시간대)"
        int remind_after_minutes "unrecorded_remind 행, default 60"
        int remind_max_count "unrecorded_remind 행, 0~3, default 1"
        int days_before "stock_depletion 행, default 3"
    }
    PushSubscription {
        uuid id PK
        uuid user_id FK
        string endpoint UK
        string p256dh
        string auth
        string user_agent "nullable"
        timestamptz created_at
        timestamptz last_success_at "nullable"
        timestamptz revoked_at "nullable, 404·410 응답 또는 해제"
    }
    NotificationDelivery {
        uuid id PK
        uuid user_id FK
        enum type "meal_check|unrecorded_remind|stock_depletion|day_complete|friend_reaction|friend_comment|comment_like|friend_accepted (outside_pre 는 D-19 로 폐기, 친구 소식은 DEC-096)"
        date target_date "UK(user_id, type, target_date, target_key, seq) (DEC-074)"
        string target_key "끼니 이름 또는 제품 ID, 유니크 전용"
        int seq "0=첫 알림, 1~3=재알림 회차"
        enum slot "nullable"
        uuid product_id FK "nullable"
        timestamptz scheduled_at
        timestamptz sent_at "nullable"
        enum status "pending(선점·발송 중)|sent|failed|skipped(만료)"
        int attempts "발송 시도 횟수(첫 시도 포함), 최대 3"
        timestamptz last_attempt_at "재시도 임대 50초 (DEC-075)"
        json payload "푸시 본문. 재시도는 이것을 그대로 보낸다"
        string failure_reason "nullable"
    }
    AiUsage {
        uuid id PK
        uuid user_id FK
        enum feature "meal_estimate"
        string model
        enum status "reserved|succeeded|failed"
        numeric reserved_usd "호출 전에 잡은 상한 비용"
        numeric cost_usd "nullable, 정산된 실제 비용"
        int input_tokens "nullable"
        int output_tokens "nullable"
        int latency_ms "nullable"
        string error_code "nullable, 실패 사유"
        int photo_count "요청의 사진 장수 (DEC-111)"
        bool has_hint "설명이 있었는가"
        bool is_retry "다시 추정이었는가"
        timestamptz created_at
    }
    IdempotencyKey {
        uuid id PK
        uuid user_id FK
        string key "UK(user_id, key)"
        string request_hash
        jsonb response "nullable"
        timestamptz created_at
        timestamptz expires_at
    }
```

## 2. 확장 단계 참고 ERD (단계 3 이후, 1차 구현 제외)

> 단계 6(식사 사진 AI 추정, DEC-107·109)은 아래의 `AnalysisJob` 없이 요청 안에서 처리하고, 사용량은 §1 의 `AiUsage`(`ai_usages`, 달러 단위·예약 → 정산)로 구현했다. 아래 그림의 `AnalysisJob`·`AIUsage` 는 작업 큐를 도입할 때의 참고로만 남긴다.

1차 설계가 확장을 막지 않도록만 표시한다. 1차에서는 `ProductNutritionVersion.source`의 `ai_estimate` 값과 아래 테이블이 붙을 자리(`User`, `Product`)만 확보한다.

```mermaid
erDiagram
    User ||--o{ AnalysisJob : "AI 작업"
    AnalysisJob ||--o{ AIUsage : "호출 비용"
    Product ||--o{ ProductSourceSnapshot : "크롤링 출처"

    AnalysisJob {
        uuid id PK
        uuid user_id FK
        enum kind "nutrition_ocr|meal_photo|recommend"
        enum status "pending|running|succeeded|failed|cancelled"
        string lease_owner "nullable, 워커 선점"
        timestamptz lease_until "nullable, 임대 만료"
        int attempt "재시도 횟수"
        jsonb result_draft "nullable, 사용자 확인 전 초안"
        timestamptz created_at
        timestamptz finished_at "nullable"
    }
    AIUsage {
        uuid id PK
        uuid job_id FK
        string provider
        string model
        int input_tokens
        int output_tokens
        numeric cost_krw
        timestamptz created_at
    }
    ProductSourceSnapshot {
        uuid id PK
        uuid product_id FK
        string source_url
        timestamptz fetched_at
        numeric price "nullable"
        numeric shipping_fee "nullable=불명"
        bool sold_out "nullable"
        jsonb raw "신뢰하지 않는 데이터"
    }
```

## 3. 엔터티 설명

| 엔터티 | 역할 | 핵심 제약·비고 | 관련 요구 |
| --- | --- | --- | --- |
| User | 카카오 로그인 계정 | `kakao_id` 유니크. `timezone`으로 날짜 경계 결정. `active_slots`는 오늘 화면·격자에 보이는 끼니(D-18, 기록이 있으면 숨긴 끼니도 보임). 삭제는 `deleted_at` 소프트 삭제 후 개인 데이터 삭제 절차 적용 | FR-01, NFR-02, NFR-04 |
| GoalHistory | 목표 체중·칼로리·탄단지 이력 | `effective_from`부터 적용. 특정 날짜의 목표는 그 날짜 이하 중 가장 늦은 행. 탄수화물·지방은 선택 | FR-01 |
| Product | 사용자별 제품 마스터 | `stock_unit`이 재고 원장 단위이며 이동이 있으면 변경 불가(D-13). `unit_label`은 ea 제품의 표시 단위명, `units_per_package`는 포장 1개당 재고 단위 수로 입고 환산에 쓴다(D-11). `pack_weight_g`가 있을 때만 ea↔g 변환 허용. `is_stock_tracked=false`면 소스처럼 재고 차감 제외 | FR-02, FR-03, D-11, D-13 |
| ProductNutritionVersion | 영양 정보 버전 | 제품당 `superseded_at IS NULL`인 행 최대 1개(부분 유니크 인덱스). 없으면 ‘영양 정보 미등록’. 기준량과 섭취량을 분리. `basis_unit`은 제품 `stock_unit`과 같거나 g(ea 제품은 `pack_weight_g` 필요), 아니면 저장 거부(D-11) | FR-02, D-11 |
| Purchase | 구매·주문 건 | 가격·링크 선택. `received`가 되기 전에는 ‘배송 중’이며 가용 재고에 포함하지 않음 | FR-03, FR-08 |
| StockReceipt | 실제 입고(받았음) | `purchase_id` null이면 기존 보유 초기 등록. 생성 시 `StockMovement(receipt)` 1건을 같은 트랜잭션에서 생성 | FR-03 |
| StockMovement | 재고 이동 원장(append-only) | 현재 재고 = `SUM(delta)`. 수정·삭제 없이 역이동으로 복구. 음수 합계 허용 후 `stock_check_needed`로 노출 | FR-03, NFR-02 |
| MealTemplate | 고정 식단 묶음 | 슬롯과 무관한 재사용 단위. 변경은 과거 `MealItemSnapshot`에 영향 없음 | FR-04 |
| MealTemplateItem | 식단 구성 품목·수량 | 템플릿당 제품·수량 목록. 단위는 제품의 `stock_unit` 또는 g(`pack_weight_g` 있는 ea 제품만, D-02) | FR-04, D-02 |
| WeeklySchedule | 요일×슬롯 반복 계획 | (user, weekday, slot) 유니크. `plan_type`이 `template`이면 `template_id` 필수 | FR-04 |
| DateOverride | 특정 날짜 예외 | (user, on_date, slot) 유니크. 반복 계획보다 우선. 출장 일괄 변경은 `batch_id`로 묶어 한 번에 해제 가능 | FR-04 |
| MealRecord | 날짜×슬롯 실제 섭취 기록 | 정규 5슬롯은 (user, meal_date, slot) 유니크, `extra`는 다건 허용(D-10). `version`은 정수 낙관적 잠금(D-08). 외부 식사 영양은 null=미상. `plan_changed`로 실천율 분모 제외 판단 | FR-05, FR-06 |
| MealItemSnapshot | 섭취 품목 스냅샷 | 당시 제품명·수량·영양을 복사 보존. `planned_quantity`와 `actual_quantity` 분리. `deducts_stock`가 true인 항목만 원장 차감 | FR-05, NFR-02 |
| MealPhoto | 식사 사진(단계 3, EXT-02a) | `user_id`, `meal_record_id`(null = 기록 저장 전 임시 사진, 기록 삭제 시 SET NULL), `path`·`thumb_path`(`PHOTOS_DIR` 기준), `bytes`, `width`·`height`, `expires_at`, `deleted_at`(사용자 삭제 → 파일·행 제거), `purged_at`(만료로 파일만 제거, 행은 자리 표시). 파일은 백업 밖 | DEC-069, DEC-086 |
| FriendLink | 친구 관계(단계 4, 공유-1a) | 두 사용자 쌍에 1행: `user_low_id` < `user_high_id` 유니크. `status`(pending·accepted·blocked — accepted 와 차단의 blocked 만 쓴다, DEC-097), `requested_by`, `blocked_by`(차단한 쪽, 해제는 행 삭제), 방향별 친구별 끄기 `low_shares_to_high`·`high_shares_to_low`, 방향별 몸무게 보이기 `low_shares_weight_to_high`·`high_shares_weight_to_low`(기본 false, DEC-101). 끊기는 행 삭제. 사용자 삭제 시 CASCADE | DEC-066, DEC-090, DEC-101 |
| FriendInvite | 초대 링크(단계 4, 공유-1a) | `user_id`, `code`(유니크, 120비트 랜덤), `expires_at`(7일), `max_uses`(1)·`used_count`, `revoked_at`. `users.share_visibility`(private·friends, 기본 private)·`users.share_weight`(몸무게 전체 스위치, 기본 false, DEC-101)와 함께 쓴다 | DEC-066, DEC-090, DEC-101 |
| MealReaction | 끼니 반응(단계 4, 공유-2a) | `meal_record_id`·`user_id`(반응한 친구) 유니크, `emoji`(허용 7개). 기록·사용자 삭제 시 cascade, 기록이 미기록으로 돌아가면 삭제 | DEC-092·102 |
| MealComment | 끼니 댓글(공유-2a) | `meal_record_id`, `user_id`(친구 또는 소유자), `body`(1~500자). 평면, 지우면 행 삭제. 기록당 100개 | DEC-092 |
| CommentLike | 댓글 좋아요(공유-2a) | PK (`comment_id`, `user_id`). 댓글 삭제 시 cascade | DEC-092 |
| DayCompletion | 하루 완료 표시 | (user, on_date) 유니크. `nutrition_complete`는 완료 시점 계산값이며 통계 조회 시 재검증 | FR-06 |
| WeightRecord | 날짜별 대표 체중 | (user, on_date) 유니크, 덮어쓰기 확인. 미측정일은 행 없음(0 아님) | FR-07 |
| NotificationSetting | 알림 종류별 설정 | (user, kind) 유니크. 슬롯 5종 + 미기록 재알림 + 소진 알림(DEC-074) + 하루 완료(DEC-084) + 친구 소식(DEC-096). 행이 없을 때 끼니·재알림은 off, 하루 완료·소진·친구 소식은 on | FR-08, FR-09 |
| PushSubscription | Web Push 구독 | `endpoint` 유니크. 실패 누적·권한 철회 시 `revoked_at` | FR-09, NFR-05 |
| NotificationDelivery | 알림 발송 이력·중복 방지 | 발송 시점에 판정해 보낼 때만 생성(DEC-074). (user, type, target_date, target_key, seq) 유니크 선점으로 재시도·재시작·동시 틱 중복 차단. 예약 시각 15분 초과는 `skipped(expired)` | FR-08, FR-09, NFR-05, D-12 |
| IdempotencyKey | 쓰기 요청 멱등성 | (user, key) 유니크. 같은 키 재전송은 저장된 응답 반환. 만료 후 정리 | NFR-02 |
| MealOutsideItem | 식단 외 식사의 메뉴 줄(DEC-103) | 이름 + 영양(nullable=미상), 수량 없음, 재고 무관. 기록을 다시 쓰면 줄을 모두 바꾼다. `ai_name`·`ai_kcal`·`ai_carb_g`·`ai_protein_g`·`ai_fat_g` 는 AI 가 처음 준 이름과 값이며(DEC-111, 화면이 저장 때 함께 보낸다) 있으면 `ai_edited` 는 서버가 그 값과 견주어 정한다. `source`(nullable, `ai_estimate`)·`ai_edited` 는 화면이 알려 준 출처를 적어 둘 뿐 합계·통계와 무관하고 친구 응답에 싣지 않는다(DEC-106·109) | D-19, DEC-103 |
| AiUsage | AI 호출 사용량(단계 6, DEC-108·109) | 호출 전 `reserved`(상한 비용) → 끝나면 `succeeded`/`failed` 와 실제 비용. 이번 달(Asia/Seoul) 합계 = 정산된 `cost_usd` + 진행 중인 `reserved_usd` 가 서버 예산을 넘으면 새 호출 거부. 하루 횟수는 진행 중이거나 비용이 든 행만 센다. 1시간 넘은 `reserved` 는 정리 작업이 닫고, 400일 뒤 삭제. 추정 결과·사진·설명은 저장하지 않는다 | EXT-02b |

## 4. 핵심 흐름과 테이블 매핑

1. **먹었음 체크** (시나리오 3·4): 한 트랜잭션에서 `IdempotencyKey` 삽입 → `MealRecord.status=eaten` → `MealItemSnapshot` 생성(현재 `ProductNutritionVersion` 복사) → `deducts_stock` 항목마다 `StockMovement(consume, delta=-actual)`. 키 충돌 시 저장된 응답을 반환하고 재차감하지 않는다. 동시 수정은 정수 `MealRecord.version` 비교(낙관적 잠금, D-08)로 거부하고 응답에 새 `version`을 돌려준다.
2. **수량 수정·취소** (FR-03, 시나리오 3): 기존 스냅샷의 차감분을 `consume_reverse(+)`로 복구한 뒤 새 수량을 `consume(-)`로 기록한다. 취소는 복구만 수행하고 `status`를 `unrecorded`로 되돌린다. 원장은 지우지 않는다.
2-1. **입고** (FR-03): `POST /purchases/{id}/receive`는 입고 수량 기본값을 구매 수량 × `units_per_package`로 계산하고 요청의 `quantity`로 덮어쓸 수 있다(D-11). `StockReceipt`와 `StockMovement(receipt)`를 같은 트랜잭션에서 만든다.
3. **외부 식사 = 식단 외 식사** (FR-05, D-19): `MealRecord.kind=outside`. 배달·외식·본가 집밥처럼 집 제품을 쓰지 않은 식사이며 계획 유형이 아니라 기록 종류다. 메뉴명·영양 추정값은 선택. 집 제품을 추가했을 때만 `MealItemSnapshot(deducts_stock=true)`로 차감한다.
4. **날짜 예외와 계획 조회** (FR-04): 어느 날짜·슬롯의 계획 = `DateOverride`가 있으면 그것, 없으면 `WeeklySchedule[weekday]`. 계획 변경은 기존 `MealRecord`를 수정하지 않는다.
5. **소진 예측** (FR-08, 시나리오 5): 저장하지 않고 계산한다. 현재 재고 = `SUM(StockMovement.delta)`(배송 중 `Purchase` 제외). 오늘부터 순차로 각 날짜·슬롯의 계획(4번 규칙) 품목 수량을 차감하되, 오늘 이미 `eaten`인 슬롯은 건너뛴다. 음수가 되는 첫 날짜가 소진 예정일. 계획 소비량이 0이면 ‘예정 소비 없음’.
6. **하루 완료·통계** (FR-06): 활성 슬롯 = 당일 계획이 `none`이 아닌 5슬롯. 모두 `eaten|skipped`이면 완료 가능. `nutrition_complete` = 먹은 모든 스냅샷·외부 식사의 kcal이 null이 아님. 주간·월간 평균은 `DayCompletion`이 있고 해당 지표가 완전한 날만 포함한다.
7. **알림** (FR-09, NFR-05, DEC-074): 1분마다 스케줄러가 `NotificationSetting`·당일 계획(D-01)·쓰는 끼니·`MealRecord` 상태로 지금 보낼 알림을 계산하고, 보낼 때만 `NotificationDelivery`를 유니크 선점(insert)한 뒤 `PushSubscription`으로 발송한다. 기록·식단 쓰기 경로는 알림 행을 건드리지 않는다. 먹었음·안 먹음이면 판정에서 빠지고, 취소로 미기록이 되면 다음 판정에서 다시 대상이 된다. `sent` 행은 재발송하지 않는다.
8. **사용자 격리** (시나리오 7): 모든 조회는 `WHERE user_id = :session_user`. 타인 ID의 FK 참조(예: 다른 사용자의 `template_id`)는 저장 전 소유자 일치 검사로 거부한다.

## 5. 설계 전제 [제안 — 확정된 항목은 표시]

요구사항 문서 §7 검토 메모의 미정 항목 중 ERD에 영향을 주는 것은 아래 가정으로 처리했다. 결정이 바뀌면 해당 컬럼을 수정한다. **확정**으로 표시한 행은 2026-11-05 사용자 확정(요구사항 §6 D-xx)이다.

| # | 출처 | 가정 | 영향 컬럼 |
| --- | --- | --- | --- |
| A1 | 요구사항 D-02 | **확정(D-02·D-11)** 재고 원장은 제품별 기준 단위 하나(g/ml/ea)로 기록하고 소수 수량을 허용한다. ea↔g 변환은 `pack_weight_g`가 있을 때만. 변환 불가 시 재고를 차감하지 않고 확인 필요로 표시 | `Product.stock_unit`, `Product.pack_weight_g`, `MealItemSnapshot.stock_check_needed` |
| A2 | 요구사항 §7-1 | **확정(D-09)** 소스는 별도 유형이 아니라 플래그. 기본 추정 섭취량의 영양 출처는 `manual_estimate` | `Product.is_stock_tracked`, `Product.default_serving_amount` |
| A3 | 요구사항 §7-2 → D-18 확정 | ‘계획 없음’(자유 끼니) 슬롯은 미기록이면 활성 슬롯에 포함하지 않고, 먹었음·안 먹음이면 포함한다 | `DayCompletion` 판정 로직 |
| A4 | 요구사항 §7-4 → **확정 D-22** | 소진 알림과 식사 알림은 같은 발송·중복 방지 체계를 쓴다 | `NotificationDelivery.type`, `NotificationSetting.kind` |
| A5 | NFR-02 | 멱등성 키를 별도 테이블로 둔다(권고 목록 외 추가) | `IdempotencyKey` |
| A6 | FR-04 | 식단 품목 테이블을 추가하고, 템플릿은 슬롯과 분리한다(권고 목록 외 추가) | `MealTemplateItem` |
| A7 | FR-06 | **확정(D-10)** 추가 간식은 `slot=extra`로 같은 날 여러 건 허용, `id`로 식별 | `MealRecord.slot` |
| A8 | NFR-04 | **확정(D-07)** 세션 저장소 없음. stateless JWT를 HttpOnly 쿠키에 담으므로 세션 테이블·Redis를 두지 않는다 | — |

### 구현 반영 (2026-11-06, DEC-055)

- 부분 유니크·`NULLS NOT DISTINCT` 는 쓰지 않는다(CI 의 `migrate diff` 검사 유지). 현재 영양 버전 1건은 서비스가 보장하고, `MealRecord` 는 `seq` 컬럼으로 정규 슬롯 유니크와 extra 다건을 함께 만든다. `NotificationDelivery` 유니크(D-12)는 단계 2 에서 센티널 값 방식으로 재검토.
- `StockMovement.meal_record_id` 를 추가해 스냅샷 교체 후에도 식사와의 연결을 남긴다. `MealItemSnapshot.backfilled_at`·`nutrition_source=backfill` 로 사후 보완을 표시한다(D-03).
- 자식 테이블(`ProductNutritionVersion`·`MealTemplateItem`·`MealItemSnapshot`)은 `user_id` 없이 부모 조인으로 격리한다(§7-7).

### 남은 미정 (ERD로 결정하지 않음)

- ~~하루 완료 후 과거 기록 수정 시 유지/해제~~ → D-04로 확정(해제). `nutrition_complete`는 조회 시 재계산(제안).
- ~~요구사항 §7-3: 원장 합계가 음수인 제품의 소진 예측 표시~~ → D-21 확정(`stock_check_needed`, 예정일 null, 소진 알림 없음). 구조 변화 없음.
- 계획 실천율의 수량 허용 오차(1차 제안: 정확 일치). `planned_quantity`와 `actual_quantity`를 모두 보존하므로 이후 변경 가능하다.
