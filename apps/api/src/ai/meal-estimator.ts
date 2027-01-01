import type { AiTokenUsage } from '../domain/ai-cost';
import type { EstimatedItem, RawMealEstimate } from '../domain/meal-estimate';

/** 모델 응답 한 번의 출력 토큰 상한(생각 과정 포함). 예약 비용의 출력 쪽이 이 값으로 정해진다 (DEC-108) */
export const MEAL_ESTIMATE_MAX_OUTPUT_TOKENS = 8000;

export interface MealEstimatePhoto {
  /** 보관본 JPEG (긴 변 1600 px 이하, DEC-069) */
  data: Buffer;
  width: number;
  height: number;
}

export interface MealEstimateInput {
  photos: MealEstimatePhoto[];
  /** 사용자가 메뉴 줄에 이름만 적어 둔 메뉴. 사진이 없으면 이것만으로 추정한다 (DEC-114) */
  menuNames?: string[];
  /** 사용자가 덧붙인 정보("밥은 반만 먹었어요") */
  hint?: string;
  /** 다시 추정할 때 지금 폼에 있는 줄 */
  previousItems?: EstimatedItem[];
}

/**
 * 실패 사유. 사용자에게는 모두 같은 오류(AI_UPSTREAM)로 나가고 로그·사용량 기록에서만 구분한다.
 * auth = 키가 거부됨(만료·폐기), billing = 크레딧 소진, refusal = 모델이 거절, invalid_output = 형식이 틀림.
 */
export type MealEstimateFailure =
  | 'timeout'
  | 'auth'
  | 'billing'
  | 'rate_limit'
  | 'bad_request'
  | 'network'
  | 'upstream'
  | 'refusal'
  | 'max_tokens'
  | 'invalid_output';

export type MealEstimateResult =
  | { kind: 'ok'; estimate: RawMealEstimate; usage: AiTokenUsage }
  | {
      kind: 'failed';
      reason: MealEstimateFailure;
      /** 로그용 한 줄. 사용자 입력·응답 내용·키를 담지 않는다 */
      detail: string;
      /** 공급자가 본문을 준 실패(refusal 등)에만 있다. 있으면 그만큼 비용이 든 것이다 */
      usage: AiTokenUsage | null;
      /**
       * usage 가 없을 때: 과금됐을 수 있는가. 응답을 받지 못한 실패(시간 초과·연결 끊김)는 true,
       * 공급자가 오류 응답을 준 실패(401·429·5xx)는 과금되지 않으므로 false.
       */
      maybeBilled: boolean;
    };

/**
 * 사진·힌트로 메뉴 줄을 추정하는 공급자 (DEC-108: 교체 가능).
 * 예외를 던지지 않고 결과로 분류해 돌려준다. 호출한 쪽은 한 번의 예약에 한 번만 부른다(재시도 없음).
 */
export interface MealEstimator {
  /** 이 추정기가 쓰는 모델 이름. 비용 계산과 사용량 기록에 쓴다 */
  readonly model: string;
  estimate(input: MealEstimateInput): Promise<MealEstimateResult>;
}

export const MEAL_ESTIMATOR = Symbol('MEAL_ESTIMATOR');
