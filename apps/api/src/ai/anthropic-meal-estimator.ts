import { Inject, Injectable, Logger } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { ENV, type Env } from '../config/env';
import type { AiTokenUsage } from '../domain/ai-cost';
import { MEAL_ESTIMATE_SYSTEM, mealEstimateRequestText, photoLabel } from './meal-estimate-prompt';
import {
  MEAL_ESTIMATE_MAX_OUTPUT_TOKENS,
  type MealEstimateFailure,
  type MealEstimateInput,
  type MealEstimateResult,
  type MealEstimator,
} from './meal-estimator';

/**
 * 모델이 채우는 형식. 구조화 출력(output_config.format)으로 강제하므로 응답은 이 모양의 JSON 이다.
 * 값의 범위는 스키마로 걸 수 없어 `domain/meal-estimate` 가 정리한다.
 */
const nutrient = (label: string) =>
  z.number().nullable().describe(`${label}. 짐작할 근거가 전혀 없을 때만 null`);
const MealEstimateOutput = z.object({
  foodFound: z.boolean().describe('사진이나 설명에서 먹은 음식·음료를 알아볼 수 있으면 true'),
  items: z.array(
    z.object({
      name: z.string().describe('메뉴 이름과 가정한 양. 예: "김치찌개 1인분"'),
      kcal: nutrient('먹은 양 전체의 열량(kcal)'),
      carbG: nutrient('먹은 양 전체의 탄수화물(g)'),
      proteinG: nutrient('먹은 양 전체의 단백질(g)'),
      fatG: nutrient('먹은 양 전체의 지방(g)'),
    }),
  ),
});

/**
 * Anthropic Messages API 로 추정한다 (DEC-108).
 * 재시도를 끄고(예약 한 번 = 호출 한 번) 제한 시간 안에 끝나지 않으면 실패로 돌려준다.
 * 사진·설명·응답 내용과 키는 로그에 남기지 않는다. 실패는 사유·HTTP 상태·요청 ID 만 남긴다.
 */
@Injectable()
export class AnthropicMealEstimator implements MealEstimator {
  private readonly log = new Logger(AnthropicMealEstimator.name);
  private client: Anthropic | null = null;
  readonly model: string;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.model = env.AI_MEAL_MODEL;
  }

  async estimate(input: MealEstimateInput): Promise<MealEstimateResult> {
    const format = zodOutputFormat(MealEstimateOutput);
    const content: Anthropic.ContentBlockParam[] = [];
    // 사진을 글보다 앞에 둔다. 여러 장이면 번호를 붙인다
    input.photos.forEach((photo, i) => {
      content.push({ type: 'text', text: photoLabel(i) });
      content.push({
        type: 'image',
        source: { type: 'base64', media_type: 'image/jpeg', data: photo.data.toString('base64') },
      });
    });
    content.push({ type: 'text', text: mealEstimateRequestText(input) });

    // 키가 없으면 여기서 던진다(설정 오류이지 공급자 실패가 아니다). 서비스가 먼저 aiEnabled 를 본다
    const client = this.getClient();
    let message: Anthropic.Message;
    try {
      message = await client.messages.create({
        model: this.model,
        max_tokens: MEAL_ESTIMATE_MAX_OUTPUT_TOKENS,
        system: MEAL_ESTIMATE_SYSTEM,
        messages: [{ role: 'user', content }],
        // 생각은 모델이 알아서 한다(끌 수 없다). 깊이는 effort 로만 조절한다
        output_config: {
          effort: this.env.AI_MEAL_EFFORT,
          format: { type: format.type, schema: format.schema },
        },
      });
    } catch (e) {
      return this.failure(e);
    }

    const usage: AiTokenUsage = {
      // 캐시를 쓰지 않지만 값이 오면 입력으로 센다(실제보다 적게 세지 않는다)
      inputTokens:
        message.usage.input_tokens +
        (message.usage.cache_creation_input_tokens ?? 0) +
        (message.usage.cache_read_input_tokens ?? 0),
      outputTokens: message.usage.output_tokens,
    };
    // 내용을 읽기 전에 멈춘 이유부터 본다: 거절·잘림이면 본문이 형식을 지키지 않을 수 있다
    if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
      this.log.warn(`meal estimate stopped reason=${message.stop_reason} id=${message.id}`);
      return {
        kind: 'failed',
        reason: message.stop_reason,
        detail: message.stop_reason,
        usage,
        maybeBilled: true,
      };
    }
    const text = message.content.find((b) => b.type === 'text')?.text;
    let json: unknown;
    try {
      json = JSON.parse(text ?? '');
    } catch {
      json = undefined;
    }
    const parsed = MealEstimateOutput.safeParse(json);
    if (!parsed.success) {
      this.log.warn(`meal estimate invalid output stop=${message.stop_reason} id=${message.id}`);
      return {
        kind: 'failed',
        reason: 'invalid_output',
        detail: 'schema mismatch',
        usage,
        maybeBilled: true,
      };
    }
    return { kind: 'ok', estimate: parsed.data, usage };
  }

  private getClient(): Anthropic {
    if (!this.client) {
      if (!this.env.aiEnabled) throw new Error('ANTHROPIC_API_KEY is not set');
      this.client = new Anthropic({
        apiKey: this.env.ANTHROPIC_API_KEY,
        timeout: this.env.AI_TIMEOUT_MS,
        maxRetries: 0,
      });
    }
    return this.client;
  }

  /** 공급자 오류를 사유로 분류한다. HTTP 오류 응답을 받은 호출은 과금되지 않는다 */
  private failure(e: unknown): MealEstimateResult {
    let reason: MealEstimateFailure = 'network';
    let detail = 'unknown';
    // 응답을 받지 못했으면 모델이 돌았는지 알 수 없다
    let maybeBilled = true;
    if (e instanceof Anthropic.APIConnectionTimeoutError) {
      reason = 'timeout';
      detail = `timeout ${this.env.AI_TIMEOUT_MS}ms`;
    } else if (e instanceof Anthropic.APIConnectionError) {
      reason = 'network';
      detail = 'connection error';
    } else if (e instanceof Anthropic.APIError && typeof e.status === 'number') {
      const type = e.type ?? 'unknown';
      detail = `status=${e.status} type=${type} code=${e.errorCode ?? '-'} request=${e.requestID ?? '-'}`;
      maybeBilled = false;
      reason = 'upstream';
      if (e.status === 401 || e.status === 403) reason = 'auth';
      else if (e.status === 402 || type === 'billing_error') reason = 'billing';
      else if (e.status === 429) reason = 'rate_limit';
      // 크레딧이 떨어지면 400 으로 온다. 문구는 바뀔 수 있어 분류에만 쓰고, 틀려도 bad_request 로 남는다
      else if (e.status === 400 && /credit/i.test(`${e.errorCode ?? ''} ${e.apiMessage ?? ''}`)) {
        reason = 'billing';
      } else if (e.status === 400 || e.status === 413 || e.status === 422) reason = 'bad_request';
    } else if (e instanceof Error) {
      detail = e.name;
    }
    // 키 만료·크레딧 소진은 사용자 탓이 아니라 운영자가 고쳐야 하는 일이라 error 로 남긴다
    if (reason === 'auth' || reason === 'billing' || reason === 'bad_request') {
      this.log.error(`meal estimate failed reason=${reason} ${detail}`);
    } else {
      this.log.warn(`meal estimate failed reason=${reason} ${detail}`);
    }
    return { kind: 'failed', reason, detail, usage: null, maybeBilled };
  }
}
