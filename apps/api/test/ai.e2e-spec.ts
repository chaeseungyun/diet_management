/**
 * 식사 사진 AI 추정 (단계 6, DEC-105~109).
 * 실제 AI 는 부르지 않는다(가짜 추정기). 본다: 기능 끔, 동의, 사용자 격리(404), 결과 정리(null 유지),
 * 저장하지 않음, 사용량 예약·정산, 하루 상한, 월 예산, 동시 요청, 정리 작업, 메뉴 줄 출처, 친구 응답.
 */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import request from 'supertest';
import sharp from 'sharp';
import { OUTSIDE_NUTRITION_MAX, todayIn } from '@diet/shared';
import { mealEstimateTexts } from '../src/ai/meal-estimate-prompt';
import {
  MEAL_ESTIMATE_MAX_OUTPUT_TOKENS,
  type MealEstimateInput,
  type MealEstimateResult,
  type MealEstimator,
} from '../src/ai/meal-estimator';
import { budgetMonthStart, costUsd, upperBoundUsd } from '../src/domain/ai-cost';
import type { RawMealEstimate } from '../src/domain/meal-estimate';
import { MaintenanceService } from '../src/maintenance/maintenance.service';
import { PhotosService } from '../src/photos/photos.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { api, createApp, login, testEnv } from './helpers';

const TODAY = todayIn('Asia/Seoul');
const MODEL = 'claude-opus-5-5';
const USAGE = { inputTokens: 3000, outputTokens: 500 };
/** 가짜 키. 가짜 추정기로 바꾸므로 어디에도 보내지 않는다 */
const AI_ENV = { ANTHROPIC_API_KEY: 'e2e-not-a-real-key' };

const ok = (items: RawMealEstimate['items']): MealEstimateResult => ({
  kind: 'ok',
  estimate: { foodFound: true, items },
  usage: USAGE,
});
const STEW = { name: '김치찌개 1인분', kcal: 450, carbG: 20, proteinG: 25, fatG: 28 };

/** 다음 응답을 정해 둘 수 있는 가짜 추정기. 받은 입력을 기록한다 */
class FakeEstimator implements MealEstimator {
  readonly model = MODEL;
  calls: MealEstimateInput[] = [];
  next: MealEstimateResult | (() => Promise<MealEstimateResult>) = ok([STEW]);

  async estimate(input: MealEstimateInput): Promise<MealEstimateResult> {
    this.calls.push(input);
    return typeof this.next === 'function' ? this.next() : this.next;
  }

  reset(): void {
    this.calls = [];
    this.next = ok([STEW]);
  }
}

describe('phase 6: meal photo AI estimate', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let server: Parameters<typeof request>[0];
  let cookieA: string;
  let cookieB: string;
  let a: ReturnType<typeof api>;
  let b: ReturnType<typeof api>;
  let aId: string;
  let bId: string;
  let jpeg: Buffer;
  const fake = new FakeEstimator();

  const upload = async (who: ReturnType<typeof api>, file: Buffer = jpeg): Promise<string> =>
    (await who.post('/meal-photos').attach('file', file, 'meal.jpg').expect(201)).body.id;
  const estimate = (who: ReturnType<typeof api>, body: Record<string, unknown>) =>
    who.post('/ai/meal-estimate').send(body);
  const consent = (who: ReturnType<typeof api>, agreed = true) =>
    who.put('/ai/consent').send({ agreed }).expect(200);
  const usages = () => prisma.aiUsage.findMany({ orderBy: { createdAt: 'asc' } });
  /** 다른 설정(한도·예산·키 없음)의 앱을 잠깐 띄운다. DB 와 세션 쿠키는 같다 */
  const withApp = async (
    env: NodeJS.ProcessEnv,
    run: (x: { a: ReturnType<typeof api>; b: ReturnType<typeof api> }) => Promise<void>,
  ) => {
    const other = await createApp({ env, mealEstimator: fake });
    try {
      const s = other.app.getHttpServer();
      await run({ a: api(s, cookieA), b: api(s, cookieB) });
    } finally {
      await other.app.close();
    }
  };

  beforeAll(async () => {
    rmSync(testEnv.photosDir, { recursive: true, force: true });
    ({ app, prisma } = await createApp({ env: AI_ENV, mealEstimator: fake }));
    server = app.getHttpServer();
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE users, idempotency_keys RESTART IDENTITY CASCADE',
    );
    cookieA = await login(server, 'ai-a', 'A');
    cookieB = await login(server, 'ai-b', 'B');
    a = api(server, cookieA);
    b = api(server, cookieB);
    aId = (await a.get('/me').expect(200)).body.id;
    bId = (await b.get('/me').expect(200)).body.id;
    jpeg = await sharp({
      create: { width: 2000, height: 1500, channels: 3, background: '#cc8844' },
    })
      .jpeg()
      .toBuffer();
  });

  afterAll(async () => {
    await app.close();
    rmSync(testEnv.photosDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    jest.spyOn(app.get(PhotosService), 'diskUsedRatio').mockResolvedValue(0.5);
    fake.reset();
    await prisma.user.updateMany({ data: { aiConsentAt: new Date('2026-12-01T00:00:00Z') } });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    app.get(PhotosService).resetUploadCounts();
    await prisma.aiUsage.deleteMany({});
    await prisma.friendLink.deleteMany({});
    await prisma.friendInvite.deleteMany({});
    await prisma.mealPhoto.deleteMany({});
    await prisma.mealRecord.deleteMany({});
    rmSync(testEnv.photosDir, { recursive: true, force: true });
  });

  describe('availability and consent', () => {
    it('is off without an API key: status says so and the endpoint answers 503', async () => {
      await withApp({}, async ({ a }) => {
        const status = await a.get('/ai/status').expect(200);
        expect(status.body).toMatchObject({ mealEstimate: false, remainingToday: 0 });
        const res = await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(503);
        expect(res.body.code).toBe('AI_UNAVAILABLE');
      });
      expect(fake.calls).toHaveLength(0);
      expect(await usages()).toHaveLength(0);
    });

    it('requires a login', async () => {
      await request(server).get('/api/v1/ai/status').expect(401);
    });

    it('needs consent first, keeps the first consent time, and can be withdrawn', async () => {
      await prisma.user.updateMany({ data: { aiConsentAt: null } });
      const before = await a.get('/ai/status').expect(200);
      expect(before.body).toEqual({
        mealEstimate: true,
        consented: false,
        consentedAt: null,
        dailyLimit: 20,
        remainingToday: 20,
      });
      const refused = await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(422);
      expect(refused.body.code).toBe('AI_CONSENT_REQUIRED');
      expect(fake.calls).toHaveLength(0);
      expect(await usages()).toHaveLength(0);

      const agreed = await consent(a);
      expect(agreed.body.consented).toBe(true);
      const at = agreed.body.consentedAt;
      expect(typeof at).toBe('string');
      // 다시 동의해도 처음 시각 그대로
      expect((await consent(a)).body.consentedAt).toBe(at);
      // 다른 사용자의 동의는 따로다
      expect((await b.get('/ai/status').expect(200)).body.consented).toBe(false);
      await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(200);

      const withdrawn = await consent(a, false);
      expect(withdrawn.body).toMatchObject({ consented: false, consentedAt: null });
      await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(422);
      await a.put('/ai/consent').send({}).expect(422);
      await a.put('/ai/consent').send({ agreed: 'yes' }).expect(422);
    });
  });

  describe('estimate', () => {
    it('sends my photos in order with the hint and returns a cleaned draft', async () => {
      const wide = await upload(a);
      const tall = await upload(
        a,
        await sharp({ create: { width: 600, height: 1200, channels: 3, background: '#fff' } })
          .jpeg()
          .toBuffer(),
      );
      fake.next = ok([
        STEW,
        // 모르는 값은 null 그대로, 범위를 벗어난 값은 null 로
        {
          name: ' 공깃밥\n1공기 ',
          kcal: 300,
          carbG: null,
          proteinG: -3,
          fatG: OUTSIDE_NUTRITION_MAX + 1,
        },
        { name: '   ', kcal: 10, carbG: 1, proteinG: 1, fatG: 1 },
      ]);
      const res = await estimate(a, {
        photoIds: [tall, wide],
        hint: '  밥은 반만 먹었어요 ',
      }).expect(200);
      expect(res.body).toEqual({
        items: [STEW, { name: '공깃밥 1공기', kcal: 300, carbG: null, proteinG: null, fatG: null }],
        remainingToday: 19,
      });

      expect(fake.calls).toHaveLength(1);
      const input = fake.calls[0]!;
      expect(input.hint).toBe('밥은 반만 먹었어요');
      expect(input.previousItems).toBeUndefined();
      // 요청한 순서대로, 보관본(JPEG) 그대로
      expect(input.photos.map((p) => [p.width, p.height])).toEqual([
        [600, 1200],
        [1600, 1200],
      ]);
      for (const p of input.photos) {
        const meta = await sharp(p.data).metadata();
        expect(meta.format).toBe('jpeg');
        expect([meta.width, meta.height]).toEqual([p.width, p.height]);
      }
    });

    it('does not save anything: the draft becomes a record only when the user saves it', async () => {
      const photo = await upload(a);
      await estimate(a, { photoIds: [photo] }).expect(200);
      expect(await prisma.mealRecord.count()).toBe(0);
      expect(await prisma.mealOutsideItem.count()).toBe(0);
      // 사진은 임시 사진 그대로다
      const row = await prisma.mealPhoto.findUniqueOrThrow({ where: { id: photo } });
      expect(row.mealRecordId).toBeNull();
      const day = await a.get(`/days/${TODAY}`).expect(200);
      expect(JSON.stringify(day.body)).not.toContain('김치찌개');
    });

    it('estimates from a hint alone and passes the previous lines on a retry', async () => {
      await estimate(a, { photoIds: [], hint: '김치찌개 1인분' }).expect(200);
      expect(fake.calls[0]).toMatchObject({ photos: [], hint: '김치찌개 1인분' });

      const previous = [
        { name: ' 김치찌개 1인분 ', kcal: 450, carbG: 20, proteinG: 25, fatG: 28 },
        { name: '공깃밥', kcal: null, carbG: null, proteinG: null, fatG: null },
        { name: '계란말이' },
      ];
      await estimate(a, {
        photoIds: [],
        hint: '둘이 나눠 먹었어요',
        previousItems: previous,
      }).expect(200);
      expect(fake.calls[1]!.previousItems).toEqual([
        STEW,
        { name: '공깃밥', kcal: null, carbG: null, proteinG: null, fatG: null },
        { name: '계란말이', kcal: null, carbG: null, proteinG: null, fatG: null },
      ]);
    });

    it('estimates from the menu names the user wrote, with or without photos (DEC-114)', async () => {
      // 글만: 이름은 한 줄로 다듬어 넘기고 공백뿐인 이름은 버린다
      await estimate(a, {
        photoIds: [],
        menuNames: ['  김치찌개 ', '공깃밥\n반 공기', '   '],
      }).expect(200);
      expect(fake.calls[0]).toMatchObject({
        photos: [],
        menuNames: ['김치찌개', '공깃밥 반 공기'],
      });
      expect(fake.calls[0]!.hint).toBeUndefined();
      expect(mealEstimateTexts(fake.calls[0]!).join('\n')).toContain(
        '<적어_둔_메뉴>\n- 김치찌개\n- 공깃밥 반 공기\n</적어_둔_메뉴>',
      );

      // 사진과 함께
      const photo = await upload(a);
      await estimate(a, { photoIds: [photo], menuNames: ['돈까스 정식'] }).expect(200);
      expect(fake.calls[1]!.photos).toHaveLength(1);
      expect(fake.calls[1]!.menuNames).toEqual(['돈까스 정식']);

      // 사진 없이 설명도 없는 '다시 추정': 지금 폼의 줄만으로 된다
      await estimate(a, { photoIds: [], previousItems: [STEW, { name: '공깃밥' }] }).expect(200);
      expect(fake.calls[2]!.menuNames).toBeUndefined();
      expect(fake.calls[2]!.previousItems).toHaveLength(2);

      // 요청의 모양: 글만 보낸 호출은 사진 0장으로 남는다. 이름은 남기지 않는다
      const rows = await usages();
      expect(rows.map((r) => [r.photoCount, r.hasHint, r.isRetry])).toEqual([
        [0, false, false],
        [1, false, false],
        [0, false, true],
      ]);
    });

    it('validates the request before reserving or calling', async () => {
      const ids = await Promise.all([1, 2, 3].map(() => upload(a)));
      const bad: Record<string, unknown>[] = [
        {},
        { photoIds: [] },
        { photoIds: [], hint: '   ' },
        { photoIds: [], menuNames: [] },
        { photoIds: [], menuNames: ['  ', ''] },
        { photoIds: [], previousItems: [] },
        { photoIds: [ids[0]], menuNames: '김치찌개' },
        { photoIds: [ids[0]], menuNames: [5] },
        { photoIds: [ids[0]], menuNames: ['ㄱ'.repeat(101)] },
        { photoIds: [ids[0]], menuNames: Array.from({ length: 21 }, () => '밥') },
        { photoIds: 'x' },
        { photoIds: ['not-a-uuid'] },
        { photoIds: [ids[0], ids[0]] },
        { photoIds: Array.from({ length: 6 }, () => randomUUID()) },
        { photoIds: [ids[0]], hint: 'ㄱ'.repeat(201) },
        { photoIds: [ids[0]], hint: 5 },
        { photoIds: [ids[0]], previousItems: [{ name: '' }] },
        { photoIds: [ids[0]], previousItems: [{ name: '밥', kcal: -1 }] },
        { photoIds: [ids[0]], previousItems: Array.from({ length: 21 }, () => ({ name: '밥' })) },
        { photoIds: [ids[0]], model: 'claude-haiku-5-5' },
      ];
      for (const body of bad) {
        const res = await estimate(a, body);
        expect([JSON.stringify(body).slice(0, 60), res.status, res.body.code]).toEqual([
          JSON.stringify(body).slice(0, 60),
          422,
          'VALIDATION_FAILED',
        ]);
      }
      expect(fake.calls).toHaveLength(0);
      expect(await usages()).toHaveLength(0);
      // 상한(5장)·힌트 200자는 된다
      const more = await Promise.all([1, 2].map(() => upload(a)));
      await estimate(a, { photoIds: [...ids, ...more], hint: 'ㄱ'.repeat(200) }).expect(200);
    });

    it("answers 404 for another user's, deleted, expired or unknown photos (D-06)", async () => {
      const mine = await upload(a);
      const theirs = await upload(b);
      const deleted = await upload(a);
      await a.delete(`/meal-photos/${deleted}`).expect(204);
      const expired = await upload(a);
      await prisma.mealPhoto.update({
        where: { id: expired },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

      for (const id of [theirs, deleted, expired, randomUUID()]) {
        // 내 사진과 섞어 보내도 통째로 404
        await estimate(a, { photoIds: [mine, id] }).expect(404);
        await estimate(a, { photoIds: [id] }).expect(404);
      }
      expect(fake.calls).toHaveLength(0);
      expect(await usages()).toHaveLength(0);
      // 주인은 된다
      await estimate(b, { photoIds: [theirs] }).expect(200);
    });

    it('answers 422 when no food was found, and the call still counts', async () => {
      fake.next = { kind: 'ok', estimate: { foodFound: false, items: [] }, usage: USAGE };
      const res = await estimate(a, { photoIds: [await upload(a)] }).expect(422);
      expect(res.body.code).toBe('MEAL_PHOTO_UNREADABLE');
      const [row] = await usages();
      expect(row).toMatchObject({ status: 'failed', errorCode: 'no_food', inputTokens: 3000 });
      expect(Number(row!.costUsd)).toBe(costUsd(MODEL, USAGE));
      expect((await a.get('/ai/status').expect(200)).body.remainingToday).toBe(19);
    });
  });

  describe('usage and limits', () => {
    it('reserves an upper bound, then settles to the real cost', async () => {
      const photo = await upload(a);
      let duringCall: Awaited<ReturnType<typeof usages>> = [];
      fake.next = async () => {
        duringCall = await usages();
        return ok([STEW]);
      };
      await estimate(a, { photoIds: [photo], hint: '반만 먹음' }).expect(200);

      const input = fake.calls[0]!;
      const bound = upperBoundUsd(MODEL, {
        photos: input.photos,
        texts: mealEstimateTexts(input),
        maxOutputTokens: MEAL_ESTIMATE_MAX_OUTPUT_TOKENS,
      });
      // 모델을 부르는 동안에는 예약만 잡혀 있다
      expect(duringCall).toHaveLength(1);
      expect(duringCall[0]).toMatchObject({ status: 'reserved', costUsd: null, userId: aId });
      expect(Number(duringCall[0]!.reservedUsd)).toBe(bound);

      const [row] = await usages();
      expect(row).toMatchObject({
        userId: aId,
        feature: 'meal_estimate',
        model: MODEL,
        status: 'succeeded',
        inputTokens: 3000,
        outputTokens: 500,
        errorCode: null,
        // 요청의 모양만 남긴다 (DEC-111)
        photoCount: 1,
        hasHint: true,
        isRetry: false,
      });
      expect(Number(row!.costUsd)).toBe(0.022);
      expect(Number(row!.reservedUsd)).toBe(bound);
      expect(bound).toBeGreaterThan(0.022);
      expect(row!.latencyMs).toBeGreaterThanOrEqual(0);

      // 사진 두 장, 설명 없는 다시 추정
      const second = await upload(a);
      await estimate(a, { photoIds: [photo, second], previousItems: [STEW] }).expect(200);
      expect((await usages())[1]).toMatchObject({ photoCount: 2, hasHint: false, isRetry: true });
    });

    it('answers 502 on provider failures and records what they cost', async () => {
      const fail = (
        reason: 'auth' | 'timeout' | 'refusal' | 'rate_limit',
        usage: typeof USAGE | null,
        maybeBilled: boolean,
      ): MealEstimateResult => ({ kind: 'failed', reason, detail: 'test', usage, maybeBilled });

      // 키가 거부됨: 과금 없음, 하루 횟수에도 넣지 않는다
      fake.next = fail('auth', null, false);
      const res = await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(502);
      expect(res.body.code).toBe('AI_UPSTREAM');
      // 내부 사유는 응답에 싣지 않는다
      expect(JSON.stringify(res.body)).not.toMatch(/auth|key|test/i);
      fake.next = fail('rate_limit', null, false);
      await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(502);
      expect((await a.get('/ai/status').expect(200)).body.remainingToday).toBe(20);

      // 시간 초과: 과금됐는지 모르므로 예약액 전부를 비용으로 본다
      fake.next = fail('timeout', null, true);
      await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(502);
      // 거절: 응답이 왔으므로 쓴 만큼
      fake.next = fail('refusal', USAGE, true);
      await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(502);

      const rows = await usages();
      expect(rows.map((r) => [r.status, r.errorCode])).toEqual([
        ['failed', 'auth'],
        ['failed', 'rate_limit'],
        ['failed', 'timeout'],
        ['failed', 'refusal'],
      ]);
      expect(rows.map((r) => Number(r.costUsd))).toEqual([
        0,
        0,
        Number(rows[2]!.reservedUsd),
        costUsd(MODEL, USAGE),
      ]);
      expect((await a.get('/ai/status').expect(200)).body.remainingToday).toBe(18);
    });

    it('closes the reservation even when the estimator throws', async () => {
      fake.next = async () => {
        throw new Error('boom');
      };
      await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(502);
      const [row] = await usages();
      expect(row).toMatchObject({ status: 'failed', errorCode: 'upstream' });
      expect(Number(row!.costUsd)).toBe(Number(row!.reservedUsd));
    });

    it('enforces the daily limit per user in their time zone', async () => {
      await withApp({ ...AI_ENV, AI_DAILY_LIMIT_PER_USER: '2' }, async ({ a, b }) => {
        // 어제 쓴 것은 세지 않는다
        await prisma.aiUsage.create({
          data: {
            userId: aId,
            feature: 'meal_estimate',
            model: MODEL,
            status: 'succeeded',
            reservedUsd: 0.2,
            costUsd: 0.02,
            createdAt: new Date(Date.now() - 25 * 3600_000),
          },
        });
        expect((await a.get('/ai/status').expect(200)).body).toMatchObject({
          dailyLimit: 2,
          remainingToday: 2,
        });
        await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(200);
        const second = await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(200);
        expect(second.body.remainingToday).toBe(0);
        fake.calls = [];
        const third = await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(422);
        expect(third.body.code).toBe('AI_DAILY_LIMIT');
        expect(fake.calls).toHaveLength(0);
        // 거부된 요청은 행을 남기지 않는다
        expect(await prisma.aiUsage.count({ where: { userId: aId } })).toBe(3);
        // 다른 사용자는 따로 센다
        await estimate(b, { photoIds: [], hint: '김치찌개' }).expect(200);
      });
    });

    it('refuses when the monthly budget would be exceeded, counting open reservations', async () => {
      const seed = (data: { status: 'succeeded' | 'reserved'; costUsd?: number; at?: Date }) =>
        prisma.aiUsage.create({
          data: {
            userId: bId,
            feature: 'meal_estimate',
            model: MODEL,
            status: data.status,
            reservedUsd: 0.95,
            costUsd: data.costUsd ?? null,
            createdAt: data.at ?? new Date(),
          },
        });
      await withApp({ ...AI_ENV, AI_MONTHLY_BUDGET_USD: '1' }, async ({ a }) => {
        // 지난달 지출은 이번 달 예산과 무관하다
        await seed({
          status: 'succeeded',
          costUsd: 50,
          at: new Date(budgetMonthStart(new Date()).getTime() - 60_000),
        });
        await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(200);

        // 이번 달에 이미 쓴 금액 + 이번 예약이 예산을 넘으면 거부
        const spent = await seed({ status: 'succeeded', costUsd: 0.9 });
        fake.calls = [];
        const res = await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(422);
        expect(res.body.code).toBe('AI_BUDGET_EXCEEDED');
        expect(fake.calls).toHaveLength(0);
        await prisma.aiUsage.delete({ where: { id: spent.id } });

        // 다른 사람의 진행 중인 예약도 잡힌 돈이다
        await seed({ status: 'reserved' });
        await estimate(a, { photoIds: [], hint: '김치찌개' }).expect(422);
      });
    });

    it('lets only one of two simultaneous requests through when one fits the budget', async () => {
      const input: MealEstimateInput = { photos: [], hint: '김치찌개' };
      const bound = upperBoundUsd(MODEL, {
        photos: [],
        texts: mealEstimateTexts(input),
        maxOutputTokens: MEAL_ESTIMATE_MAX_OUTPUT_TOKENS,
      });
      // 예약 하나는 들어가고 둘은 못 들어가는 예산
      await withApp({ ...AI_ENV, AI_MONTHLY_BUDGET_USD: String(bound * 1.5) }, async ({ a, b }) => {
        fake.next = async () => {
          await new Promise((r) => setTimeout(r, 300));
          return ok([STEW]);
        };
        const results = await Promise.all([
          estimate(a, { photoIds: [], hint: '김치찌개' }),
          estimate(b, { photoIds: [], hint: '김치찌개' }),
        ]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
        expect(results.find((r) => r.status === 422)!.body.code).toBe('AI_BUDGET_EXCEEDED');
        expect(fake.calls).toHaveLength(1);
        // 정산하면 쓰지 않은 예약분이 풀려 다음 요청이 들어간다
        await estimate(b, { photoIds: [], hint: '김치찌개' }).expect(200);
      });
    });

    it('daily cleanup closes abandoned reservations and drops old rows', async () => {
      const now = new Date();
      const row = (status: 'reserved' | 'succeeded', ageMs: number) =>
        prisma.aiUsage.create({
          data: {
            userId: aId,
            feature: 'meal_estimate',
            model: MODEL,
            status,
            reservedUsd: 0.19,
            costUsd: status === 'succeeded' ? 0.02 : null,
            createdAt: new Date(now.getTime() - ageMs),
          },
        });
      const stale = await row('reserved', 2 * 3600_000);
      const running = await row('reserved', 60_000);
      const old = await row('succeeded', 401 * 86_400_000);
      const kept = await row('succeeded', 399 * 86_400_000);

      const maintenance = app.get(MaintenanceService);
      const first = (await maintenance.cleanup(now)).ai;
      expect(first).toMatchObject({ abandoned: 1, deleted: 1 });
      // 닫힌 예약(0.19) + 진행 중인 예약(0.19). 399일 전 행은 이번 달이 아니다
      expect(first!.monthUsd).toBe(0.38);
      const closed = await prisma.aiUsage.findUniqueOrThrow({ where: { id: stale.id } });
      expect(closed).toMatchObject({ status: 'failed', errorCode: 'abandoned' });
      expect(Number(closed.costUsd)).toBe(0.19);
      expect((await prisma.aiUsage.findUniqueOrThrow({ where: { id: running.id } })).status).toBe(
        'reserved',
      );
      expect(await prisma.aiUsage.findUnique({ where: { id: old.id } })).toBeNull();
      expect(await prisma.aiUsage.findUnique({ where: { id: kept.id } })).not.toBeNull();
      // 두 번 돌아도 같은 결과
      expect((await maintenance.cleanup(now)).ai).toMatchObject({ abandoned: 0, deleted: 0 });
    });
  });

  describe('saving the draft (DEC-106)', () => {
    const outside = (outsideItems: Record<string, unknown>[]) => ({
      status: 'eaten',
      kind: 'outside',
      outsideItems,
      version: null,
    });

    it('stores where each line came from and returns it to the owner only', async () => {
      const saved = await a
        .put(`/meal-records/${TODAY}/lunch`)
        .send(
          outside([
            { ...STEW, source: 'ai_estimate' },
            { name: '공깃밥 반 공기', kcal: 150, source: 'ai_estimate', aiEdited: true },
            { name: '직접 적은 메뉴', kcal: 100 },
            // 출처가 없으면 고쳤다는 표시는 뜻이 없다
            { name: '직접 적은 메뉴 2', kcal: 50, aiEdited: true },
          ]),
        )
        .expect(200);
      expect(
        saved.body.outsideItems.map((o: { source: string | null; aiEdited: boolean }) => [
          o.source,
          o.aiEdited,
        ]),
      ).toEqual([
        ['ai_estimate', false],
        ['ai_estimate', true],
        [null, false],
        [null, false],
      ]);
      // 추가 간식도 같다
      const extra = await a
        .post(`/meal-records/${TODAY}/extra`)
        .send({
          status: 'eaten',
          kind: 'outside',
          outsideItems: [{ name: '붕어빵', kcal: 200, source: 'ai_estimate' }],
        })
        .expect(201);
      expect(extra.body.outsideItems[0]).toMatchObject({ source: 'ai_estimate', aiEdited: false });

      // 추정값도 직접 적은 값과 똑같이 그날 합계·통계에 들어간다 (DEC-106): 450 + 150 + 100 + 50 + 200
      const stats = await a.get(`/stats/daily?from=${TODAY}&to=${TODAY}`).expect(200);
      expect(stats.body.days[0]).toMatchObject({ kcal: 950 });
      expect(stats.body.days[0].complete.kcal).toBe(true);

      // 친구에게는 출처가 나가지 않는다 (이름만)
      const { code } = (await a.post('/friend-invites').send({}).expect(201)).body;
      await b.post(`/friend-invites/${code}/accept`).send({}).expect(200);
      await a.put('/me/sharing').send({ visibility: 'friends' }).expect(200);
      const shared = await b.get(`/friends/${aId}/days/${TODAY}`).expect(200);
      const text = JSON.stringify(shared.body);
      expect(text).toContain('김치찌개 1인분');
      expect(text).not.toMatch(/ai_estimate|aiEdited|aiOriginal|"source"/);
    });

    it('keeps what the AI first gave and decides aiEdited from it (DEC-111)', async () => {
      const rice = { name: '공깃밥 1공기', kcal: 300, carbG: 65, proteinG: 6, fatG: null };
      const saved = await a
        .put(`/meal-records/${TODAY}/dinner`)
        .send(
          outside([
            // 그대로 저장: 화면이 고쳤다고 보내도 원래 값과 같으면 고치지 않은 줄이다
            { ...STEW, source: 'ai_estimate', aiOriginal: STEW, aiEdited: true },
            // 값을 고쳐 저장
            { ...rice, name: '공깃밥 반 공기', kcal: 150, source: 'ai_estimate', aiOriginal: rice },
            // 출처가 없는 줄의 원래 값은 버린다
            { name: '직접 적은 메뉴', kcal: 100, aiOriginal: STEW },
          ]),
        )
        .expect(200);
      expect(saved.body.outsideItems).toMatchObject([
        { source: 'ai_estimate', aiEdited: false, aiOriginal: STEW },
        { name: '공깃밥 반 공기', source: 'ai_estimate', aiEdited: true, aiOriginal: rice },
        { source: null, aiEdited: false, aiOriginal: null },
      ]);
      const rows = await prisma.mealOutsideItem.findMany({
        where: { mealRecordId: saved.body.id },
        orderBy: { sortOrder: 'asc' },
      });
      expect(rows.map((r) => [r.aiName, r.aiKcal === null ? null : Number(r.aiKcal)])).toEqual([
        ['김치찌개 1인분', 450],
        ['공깃밥 1공기', 300],
        [null, null],
      ]);
      expect(rows[1]!.aiFatG).toBeNull();

      // 받은 값을 그대로 돌려보내 다시 저장해도 원래 값이 남고, 되돌린 줄은 고치지 않은 줄이 된다
      const again = await a
        .put(`/meal-records/${TODAY}/dinner`)
        .send({
          ...outside([
            { ...STEW, source: 'ai_estimate', aiOriginal: saved.body.outsideItems[0].aiOriginal },
            { ...rice, source: 'ai_estimate', aiOriginal: saved.body.outsideItems[1].aiOriginal },
          ]),
          version: saved.body.version,
        })
        .expect(200);
      expect(again.body.outsideItems).toMatchObject([
        { aiEdited: false, aiOriginal: STEW },
        { name: '공깃밥 1공기', aiEdited: false, aiOriginal: rice },
      ]);

      // 원래 값도 메뉴 줄과 같은 규칙으로 검증한다
      for (const aiOriginal of [
        { kcal: 100 },
        { name: '밥', kcal: -1 },
        { name: '', kcal: 1 },
        'x',
      ]) {
        await a
          .put(`/meal-records/${TODAY}/evening_snack`)
          .send(outside([{ name: '메뉴', source: 'ai_estimate', aiOriginal }]))
          .expect(422);
      }
    });

    it('rejects an unknown source', async () => {
      await a
        .put(`/meal-records/${TODAY}/lunch`)
        .send(outside([{ name: '메뉴', source: 'manual' }]))
        .expect(422);
      await a
        .put(`/meal-records/${TODAY}/lunch`)
        .send(outside([{ name: '메뉴', source: 'ai_estimate', aiEdited: 'yes' }]))
        .expect(422);
    });
  });
});
