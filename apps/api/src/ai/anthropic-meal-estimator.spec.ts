import { Logger } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { loadEnv } from '../config/env';
import { AnthropicMealEstimator } from './anthropic-meal-estimator';
import { MEAL_ESTIMATE_SYSTEM, mealEstimateRequestText } from './meal-estimate-prompt';
import { MEAL_ESTIMATE_MAX_OUTPUT_TOKENS, type MealEstimateInput } from './meal-estimator';

const KEY = 'unit-test-key-not-real';
const env = loadEnv({
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
  KAKAO_CLIENT_ID: 'kid',
  KAKAO_REDIRECT_URI: 'http://localhost:3000/api/v1/auth/kakao/callback',
  WEB_ORIGIN: 'http://localhost:3000',
  ANTHROPIC_API_KEY: KEY,
  AI_MEAL_EFFORT: 'medium',
});

const photo = (label: string) => ({ data: Buffer.from(label), width: 1600, height: 1200 });
const message = (over: Record<string, unknown> = {}) => ({
  id: 'msg_test',
  stop_reason: 'end_turn',
  content: [
    { type: 'thinking', thinking: '' },
    {
      type: 'text',
      text: JSON.stringify({
        foodFound: true,
        items: [{ name: '김치찌개 1인분', kcal: 450, carbG: 20, proteinG: null, fatG: 28 }],
      }),
    },
  ],
  usage: {
    input_tokens: 3000,
    output_tokens: 400,
    cache_creation_input_tokens: null,
    cache_read_input_tokens: null,
  },
  ...over,
});

/** 실제 SDK 클라이언트 대신 create 만 있는 가짜를 끼운다. 네트워크를 쓰지 않는다 */
function setup(create: jest.Mock) {
  const estimator = new AnthropicMealEstimator(env);
  (estimator as unknown as { client: unknown }).client = { messages: { create } };
  return estimator;
}

const apiError = (status: number, type: string, text = 'nope') =>
  Anthropic.APIError.generate(
    status,
    { type: 'error', error: { type, message: text } },
    text,
    new Headers({ 'request-id': 'req_test' }),
  );

describe('AnthropicMealEstimator (DEC-108)', () => {
  let logged: string[];

  beforeEach(() => {
    logged = [];
    for (const level of ['log', 'warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
        logged.push(String(args[0]));
      });
    }
  });

  afterEach(() => jest.restoreAllMocks());

  it('builds the request: photos first with labels, then the note, effort and a JSON schema', async () => {
    const create = jest.fn().mockResolvedValue(message());
    const input: MealEstimateInput = {
      photos: [photo('one'), photo('two')],
      hint: '밥은 반만 먹었어요',
    };
    const result = await setup(create).estimate(input);

    expect(result).toEqual({
      kind: 'ok',
      estimate: {
        foodFound: true,
        items: [{ name: '김치찌개 1인분', kcal: 450, carbG: 20, proteinG: null, fatG: 28 }],
      },
      usage: { inputTokens: 3000, outputTokens: 400 },
    });

    expect(create).toHaveBeenCalledTimes(1);
    const body = create.mock.calls[0]![0];
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.max_tokens).toBe(MEAL_ESTIMATE_MAX_OUTPUT_TOKENS);
    expect(body.system).toBe(MEAL_ESTIMATE_SYSTEM);
    expect(body.output_config.effort).toBe('medium');
    expect(body.output_config.format.type).toBe('json_schema');
    expect(body.output_config.format.schema.required).toEqual(['foodFound', 'items']);
    // 이 모델이 거부하는 값은 보내지 않는다
    for (const key of ['thinking', 'temperature', 'top_p', 'top_k', 'tool_choice', 'tools']) {
      expect(body).not.toHaveProperty(key);
    }
    expect(body.messages).toHaveLength(1);
    const content = body.messages[0].content;
    expect(content.map((b: { type: string }) => b.type)).toEqual([
      'text',
      'image',
      'text',
      'image',
      'text',
    ]);
    expect(content[0].text).toBe('사진 1:');
    expect(content[2].text).toBe('사진 2:');
    expect(content[1].source).toEqual({
      type: 'base64',
      media_type: 'image/jpeg',
      data: Buffer.from('one').toString('base64'),
    });
    expect(content[4].text).toBe(mealEstimateRequestText(input));
    expect(content[4].text).toContain('밥은 반만 먹었어요');
  });

  it('writes the note and the previous lines into the request text', () => {
    expect(mealEstimateRequestText({ photos: [], hint: '  김치찌개  ' })).toBe(
      '사진은 없습니다.\n\n<사용자_설명>\n김치찌개\n</사용자_설명>\n\n이 식사의 메뉴 줄을 추정해 주세요.',
    );
    const retry = mealEstimateRequestText({
      photos: [photo('one')],
      previousItems: [{ name: '밥', kcal: 300, carbG: null, proteinG: null, fatG: null }],
    });
    expect(retry).not.toContain('사진은 없습니다');
    expect(retry).toContain('<이전_추정>\n[{"name":"밥","kcal":300,');
    expect(mealEstimateRequestText({ photos: [photo('one')] })).toBe(
      '이 식사의 메뉴 줄을 추정해 주세요.',
    );
  });

  it('lists the menu names the user wrote, before the note (DEC-114)', () => {
    expect(mealEstimateRequestText({ photos: [], menuNames: ['김치찌개', '공깃밥 반 공기'] })).toBe(
      '사진은 없습니다.\n\n<적어_둔_메뉴>\n- 김치찌개\n- 공깃밥 반 공기\n</적어_둔_메뉴>\n\n이 식사의 메뉴 줄을 추정해 주세요.',
    );
    const both = mealEstimateRequestText({
      photos: [photo('one')],
      menuNames: ['돈까스 정식'],
      hint: '둘이 나눠 먹었어요',
    });
    expect(both).not.toContain('사진은 없습니다');
    expect(both.indexOf('<적어_둔_메뉴>')).toBeLessThan(both.indexOf('<사용자_설명>'));
    expect(mealEstimateRequestText({ photos: [photo('one')], menuNames: [] })).toBe(
      '이 식사의 메뉴 줄을 추정해 주세요.',
    );
  });

  it('counts cache tokens as input when the provider reports them', async () => {
    const create = jest.fn().mockResolvedValue(
      message({
        usage: {
          input_tokens: 100,
          output_tokens: 50,
          cache_creation_input_tokens: 20,
          cache_read_input_tokens: 3,
        },
      }),
    );
    const result = await setup(create).estimate({ photos: [], hint: '밥' });
    expect(result.usage).toEqual({ inputTokens: 123, outputTokens: 50 });
  });

  it('checks the stop reason before reading the content', async () => {
    for (const reason of ['refusal', 'max_tokens'] as const) {
      const create = jest.fn().mockResolvedValue(message({ stop_reason: reason }));
      const result = await setup(create).estimate({ photos: [], hint: '밥' });
      expect(result).toEqual({
        kind: 'failed',
        reason,
        detail: reason,
        usage: { inputTokens: 3000, outputTokens: 400 },
        maybeBilled: true,
      });
    }
  });

  it('reports output that does not match the schema, keeping the usage', async () => {
    const bad = [
      [{ type: 'text', text: 'not json' }],
      [{ type: 'text', text: JSON.stringify({ foodFound: true }) }],
      [{ type: 'text', text: JSON.stringify({ foodFound: 'yes', items: [] }) }],
      [
        {
          type: 'text',
          text: JSON.stringify({ foodFound: true, items: [{ name: '밥', kcal: '300' }] }),
        },
      ],
      [],
    ];
    for (const content of bad) {
      const create = jest.fn().mockResolvedValue(message({ content }));
      const result = await setup(create).estimate({ photos: [], hint: '밥' });
      expect(result).toMatchObject({
        kind: 'failed',
        reason: 'invalid_output',
        usage: { inputTokens: 3000, outputTokens: 400 },
      });
    }
  });

  it('classifies provider errors and whether they may have been billed', async () => {
    const cases: [unknown, string, boolean][] = [
      [apiError(401, 'authentication_error'), 'auth', false],
      [apiError(403, 'permission_error'), 'auth', false],
      [apiError(402, 'billing_error'), 'billing', false],
      [apiError(400, 'invalid_request_error', 'Your credit balance is too low'), 'billing', false],
      [apiError(400, 'invalid_request_error', 'bad image'), 'bad_request', false],
      [apiError(413, 'request_too_large'), 'bad_request', false],
      [apiError(429, 'rate_limit_error'), 'rate_limit', false],
      [apiError(500, 'api_error'), 'upstream', false],
      [apiError(529, 'overloaded_error'), 'upstream', false],
      // 응답을 받지 못한 실패는 모델이 돌았을 수 있다
      [new Anthropic.APIConnectionTimeoutError(), 'timeout', true],
      [new Anthropic.APIConnectionError({ message: 'socket hang up' }), 'network', true],
      [new Error('something else'), 'network', true],
    ];
    for (const [error, reason, maybeBilled] of cases) {
      const create = jest.fn().mockRejectedValue(error);
      const result = await setup(create).estimate({ photos: [], hint: '밥' });
      expect(result).toMatchObject({ kind: 'failed', reason, usage: null, maybeBilled });
    }
  });

  it('never logs the key, the note or the provider message', async () => {
    const secretNote = '비밀스러운 설명';
    const runs = [
      jest
        .fn()
        .mockRejectedValue(apiError(401, 'authentication_error', `invalid x-api-key ${KEY}`)),
      jest.fn().mockResolvedValue(message({ stop_reason: 'refusal' })),
      jest.fn().mockResolvedValue(message({ content: [{ type: 'text', text: secretNote }] })),
    ];
    for (const create of runs) await setup(create).estimate({ photos: [], hint: secretNote });
    expect(logged).toHaveLength(3);
    const text = logged.join('\n');
    expect(text).toContain('reason=auth status=401');
    expect(text).toContain('request=req_test');
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(secretNote);
    expect(text).not.toContain('x-api-key');
  });

  it('refuses to build a client without a key', async () => {
    const off = new AnthropicMealEstimator({ ...env, ANTHROPIC_API_KEY: '', aiEnabled: false });
    await expect(off.estimate({ photos: [], hint: '밥' })).rejects.toThrow(/ANTHROPIC_API_KEY/);
  });
});
