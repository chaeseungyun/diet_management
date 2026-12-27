/**
 * 체험 계정 (DEC-113).
 * 본다: 꺼져 있으면 404, 만들기(CSRF·쿠키·다시 누르기), 예시 데이터가 규칙과 맞는가(남은 양 = 입고 − 섭취,
 * 완료·미기록, 시각이 과거로 옮겨졌는가, 고치면 남은 양이 되돌아오는가), 체험 계정에 막은 것(초대·AI),
 * 사용자 격리, 상한·잦은 요청, 만료 뒤 401 과 삭제(남는 행·파일 없음, 일반 계정은 그대로).
 */
import { INestApplication } from '@nestjs/common';
import { createECDH } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import type {
  MealEstimateInput,
  MealEstimateResult,
  MealEstimator,
} from '../src/ai/meal-estimator';
import { DEMO_MAX_PER_IP_PER_HOUR } from '../src/demo/demo.service';
import { addDays } from '../src/domain/dates';
import {
  DEMO_HISTORY_DAYS,
  DEMO_PRODUCTS,
  DEMO_START_TIME,
  buildDemoPlan,
  demoInstant,
} from '../src/domain/demo-seed';
import { MaintenanceService } from '../src/maintenance/maintenance.service';
import { NotificationScheduler } from '../src/notifications/notification-scheduler';
import type { PushPayload, PushSender, SendResult } from '../src/notifications/push-sender';
import { PrismaService } from '../src/prisma/prisma.service';
import { WEB, api, createApp, login, setCookies, testEnv } from './helpers';

const DEMO_ENV = { DEMO_ENABLED: 'true' };

class CountingEstimator implements MealEstimator {
  readonly model = 'claude-opus-5-5';
  calls = 0;
  async estimate(_input: MealEstimateInput): Promise<MealEstimateResult> {
    this.calls += 1;
    return { kind: 'failed', reason: 'upstream', detail: 'e2e', usage: null, maybeBilled: false };
  }
}

const truncate = (prisma: PrismaService) =>
  prisma.$executeRawUnsafe('TRUNCATE TABLE users, idempotency_keys RESTART IDENTITY CASCADE');

/** 지금 앱 인스턴스에서 새로 만들어진 체험 계정 수(새 쿠키를 받은 횟수) */
let created = 0;

/** '체험하기' 를 누른다(같은 오리진 폼 POST) */
const startDemo = (server: Parameters<typeof request>[0], cookie?: string) => {
  const req = request(server).post('/api/v1/auth/demo').set('Origin', WEB);
  return (cookie ? req.set('Cookie', cookie) : req).expect((res) => {
    if (res.headers['set-cookie']) created += 1;
  });
};

/** user_id 컬럼이 있는 모든 테이블에서 그 사용자의 행 수를 센다(새 테이블이 생겨도 따라간다) */
async function rowsOwnedBy(prisma: PrismaService, userId: string): Promise<Record<string, number>> {
  const tables = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
    `SELECT table_name FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'user_id'`,
  );
  const out: Record<string, number> = {};
  for (const { table_name } of tables) {
    const rows = await prisma.$queryRawUnsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM "${table_name}" WHERE user_id = $1::uuid`,
      userId,
    );
    if (rows[0] && rows[0].n > 0) out[table_name] = rows[0].n;
  }
  return out;
}

describe('demo guest accounts', () => {
  describe('disabled (default)', () => {
    let app: INestApplication;
    let server: Parameters<typeof request>[0];

    beforeAll(async () => {
      ({ app } = await createApp());
      server = app.getHttpServer();
    });
    afterAll(() => app.close());

    it('reports disabled and has no start route', async () => {
      const status = await request(server).get('/api/v1/auth/demo').expect(200);
      expect(status.body).toEqual({ enabled: false, ttlHours: 24 });
      await startDemo(server).expect(404);
    });
  });

  describe('enabled', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let server: Parameters<typeof request>[0];
    const estimator = new CountingEstimator();
    let guestCookie: string;
    let guest: ReturnType<typeof api>;
    let guestId: string;
    const now = new Date();
    const plan = buildDemoPlan(now);

    beforeAll(async () => {
      created = 0;
      rmSync(testEnv.photosDir, { recursive: true, force: true });
      ({ app, prisma } = await createApp({
        env: { ...DEMO_ENV, ANTHROPIC_API_KEY: 'e2e-not-a-real-key' },
        mealEstimator: estimator,
      }));
      server = app.getHttpServer();
      await truncate(prisma);
    });
    afterAll(() => app.close());

    it('rejects a cross-site start (CSRF)', async () => {
      await request(server).post('/api/v1/auth/demo').expect(403);
      await request(server)
        .post('/api/v1/auth/demo')
        .set('Origin', 'https://evil.example')
        .expect(403);
      expect(await prisma.user.count()).toBe(0);
    });

    it('creates a seeded guest and signs it in', async () => {
      expect((await request(server).get('/api/v1/auth/demo').expect(200)).body).toEqual({
        enabled: true,
        ttlHours: 24,
      });
      const started = Date.now();
      const res = await startDemo(server).expect(303);
      const elapsed = Date.now() - started;
      expect(res.headers['location']).toBe(`${WEB}/`);
      const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []).join(';');
      expect(raw).toMatch(/HttpOnly/);
      const maxAge = Number(/Max-Age=(\d+)/.exec(raw)?.[1]);
      // 쿠키는 체험 계정과 함께 끝난다(테스트 환경의 토큰 수명 1일 = 체험 24시간)
      expect(maxAge).toBeGreaterThan(23 * 3600);
      expect(maxAge).toBeLessThanOrEqual(24 * 3600);

      guestCookie = `session=${setCookies(res)['session']}`;
      guest = api(server, guestCookie);
      const me = (await guest.get('/me').expect(200)).body;
      guestId = me.id;
      expect(me.nickname).toBe('체험 사용자');
      expect(me.onboardedAt).not.toBeNull();
      expect(me.activeSlots).toEqual(['breakfast', 'lunch', 'afternoon_snack', 'dinner']);
      const life = new Date(me.guestExpiresAt).getTime() - Date.now();
      expect(life).toBeGreaterThan(23 * 3600_000);
      expect(life).toBeLessThanOrEqual(24 * 3600_000);
      // 가입일이 예시 기록의 첫날이다
      expect(me.createdAt).toBe(demoInstant(plan.startDate, DEMO_START_TIME).toISOString());

      const row = await prisma.user.findUniqueOrThrow({ where: { id: guestId } });
      expect(row.kakaoId).toMatch(/^guest:/);
      // 예시 데이터 넣기가 화면에서 기다릴 만한 시간 안에 끝난다(측정값은 DEC-113)
      console.info(`demo start took ${elapsed} ms`);
      expect(elapsed).toBeLessThan(15_000);
    });

    it('does not create another guest when a live guest presses start again', async () => {
      const res = await startDemo(server, guestCookie).expect(303);
      expect(res.headers['location']).toBe(`${WEB}/`);
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(await prisma.user.count()).toBe(1);
    });

    it('seeded stock equals receipts minus consumption, never flagged', async () => {
      const products = (await guest.get('/products').expect(200)).body as {
        id: string;
        name: string;
        currentStock: number | null;
        orderedQuantity: number;
      }[];
      expect(products).toHaveLength(DEMO_PRODUCTS.length);
      for (const p of DEMO_PRODUCTS) {
        const got = products.find((x) => x.name === p.name);
        if (p.isStockTracked === false) {
          expect([p.name, got?.currentStock]).toEqual([p.name, null]);
          continue;
        }
        const received = plan.purchases
          .filter((b) => b.product === p.key && b.received)
          .reduce((s, b) => s + b.quantity * p.unitsPerPackage, 0);
        const ordered = plan.purchases
          .filter((b) => b.product === p.key && !b.received)
          .reduce((s, b) => s + b.quantity * p.unitsPerPackage, 0);
        const eaten = plan.meals
          .flatMap((m) => (m.status === 'eaten' && m.kind === 'home' ? m.items : []))
          .filter((i) => i.product === p.key)
          .reduce((s, i) => s + i.quantity, 0);
        expect([p.name, got?.currentStock]).toEqual([
          p.name,
          (p.initialStock ?? 0) + received - eaten,
        ]);
        // 배송 중은 남은 양에 넣지 않는다
        expect([p.name, got?.orderedQuantity]).toEqual([p.name, ordered]);
        expect(got!.currentStock!).toBeGreaterThan(0);
      }
      expect(
        await prisma.mealItemSnapshot.count({
          where: { record: { userId: guestId }, stockCheckNeeded: true },
        }),
      ).toBe(0);
      // 영양이 모두 계산된 스냅샷이다(영양 미상은 식단 외 식사 한 끼뿐)
      expect(
        await prisma.mealItemSnapshot.count({ where: { record: { userId: guestId }, kcal: null } }),
      ).toBe(0);
    });

    it('past days are completed except the one with an unrecorded slot; today is open', async () => {
      const days = (await guest.get(`/days?from=${plan.startDate}&to=${plan.today}`).expect(200))
        .body as { date: string; completed: boolean; unrecordedCount: number | null }[];
      const past = days.filter((d) => d.date < plan.today);
      expect(past).toHaveLength(DEMO_HISTORY_DAYS);
      const completed = past.filter((d) => d.completed).map((d) => d.date);
      expect(completed.sort()).toEqual([...plan.completions].sort());
      // 완료하지 않은 지난 날은 하루뿐이고, 식단 끼니 하나가 미기록이다
      const open = past.filter((d) => !d.completed);
      expect(open.map((d) => d.unrecordedCount)).toEqual([1]);

      const today = (await guest.get(`/days/${plan.today}`).expect(200)).body;
      const statuses = Object.fromEntries(
        (today.slots as { slot: string; status: string }[]).map((s) => [s.slot, s.status]),
      );
      const breakfastEaten = plan.meals.some((m) => m.date === plan.today);
      expect(statuses.breakfast).toBe(breakfastEaten ? 'eaten' : 'unrecorded');
      expect(statuses.dinner).toBe('unrecorded');
      expect(today.completion).toBeNull();
      expect(today.nutrition.goal.dailyKcal).toBe(plan.goal.dailyKcal);

      const stats = (
        await guest.get(`/stats/summary?from=${plan.startDate}&to=${plan.today}`).expect(200)
      ).body;
      expect(stats.completedDays).toBe(DEMO_HISTORY_DAYS - 1);
      // 추적일: 첫날(기록 없음)부터 오늘까지
      expect(stats.trackedDays).toBe(DEMO_HISTORY_DAYS + 1);
    });

    it('moves timestamps into the past so the ledger reads like real use', async () => {
      const start = demoInstant(plan.startDate, DEMO_START_TIME);
      const first = await prisma.stockMovement.findFirstOrThrow({
        where: { userId: guestId },
        orderBy: { createdAt: 'asc' },
      });
      expect(first.createdAt.toISOString()).toBe(start.toISOString());
      expect(first.reason).toBe('initial');
      // 섭취 차감은 그 끼니의 날짜에 찍힌다
      const consumes = await prisma.stockMovement.findMany({
        where: { userId: guestId, reason: 'consume' },
        include: { record: true },
      });
      expect(consumes.length).toBeGreaterThan(50);
      for (const m of consumes) {
        const kstDate = new Date(m.createdAt.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
        expect(kstDate).toBe(m.record!.mealDate.toISOString().slice(0, 10));
        expect(m.createdAt.getTime()).toBeLessThan(Date.now());
      }
      const future = await prisma.mealRecord.count({
        where: {
          userId: guestId,
          OR: [{ createdAt: { gt: new Date() } }, { eatenAt: { gt: new Date() } }],
        },
      });
      expect(future).toBe(0);
      // 식단표를 첫날 만든 것으로 보므로, 기록하지 않은 식단 끼니의 식품은 '추정 신뢰도 낮음' 이다
      const stock = (await guest.get('/stock').expect(200)).body as {
        items: { name: string; lowConfidence: boolean; level: string }[];
      };
      const low = stock.items.filter((i) => i.lowConfidence).map((i) => i.name);
      expect(low.sort()).toEqual(['그릭요거트', '프로틴바']);
    });

    it('editing a seeded record restores stock and clears that day’s completion', async () => {
      const yesterday = addDays(plan.today, -1);
      const before = (await guest.get(`/meal-records/${yesterday}/dinner`).expect(200)).body;
      expect(before.status).toBe('eaten');
      const egg = (name: string, list: { name: string; currentStock: number }[]) =>
        list.find((p) => p.name === name)!.currentStock;
      const stockBefore = egg('달걀', (await guest.get('/products').expect(200)).body);
      const eggs = (before.items as { productName: string; actualQuantity: number }[]).find(
        (i) => i.productName === '달걀',
      );

      const res = await guest
        .put(`/meal-records/${yesterday}/dinner`)
        .send({ status: 'unrecorded', version: before.version })
        .expect(200);
      expect(res.body.status).toBe('unrecorded');
      const stockAfter = egg('달걀', (await guest.get('/products').expect(200)).body);
      expect(stockAfter - stockBefore).toBe(eggs?.actualQuantity ?? 0);
      if (plan.completions.includes(yesterday)) expect(res.body.completionCleared).toBe(true);
    });

    it('blocks what must not reach real users or cost money', async () => {
      const invite = await guest.post('/friend-invites').expect(422);
      expect(invite.body.code).toBe('DEMO_NOT_ALLOWED');

      // 일반 사용자는 그대로 쓸 수 있고, 체험 계정은 그 초대를 받을 수 없다
      const real = api(server, await login(server, 'demo-real', '진짜'));
      const made = (await real.post('/friend-invites').expect(201)).body;
      const accept = await guest.post(`/friend-invites/${made.code}/accept`).expect(422);
      expect(accept.body.code).toBe('DEMO_NOT_ALLOWED');
      expect(await prisma.friendLink.count()).toBe(0);

      const status = (await guest.get('/ai/status').expect(200)).body;
      expect(status.mealEstimate).toBe(false);
      expect(status.remainingToday).toBe(0);
      expect((await real.get('/ai/status').expect(200)).body.mealEstimate).toBe(true);
      const consent = await guest.put('/ai/consent').send({ agreed: true }).expect(422);
      expect(consent.body.code).toBe('DEMO_NOT_ALLOWED');
      const estimate = await guest
        .post('/ai/meal-estimate')
        .send({ photoIds: [], hint: '김치찌개' })
        .expect(422);
      expect(estimate.body.code).toBe('DEMO_NOT_ALLOWED');
      expect(estimator.calls).toBe(0);
      expect(await prisma.aiUsage.count()).toBe(0);
    });

    it('isolates guests from each other and from real users', async () => {
      const other = await startDemo(server).expect(303);
      const otherApi = api(server, `session=${setCookies(other)['session']}`);
      const mine = (await guest.get('/products').expect(200)).body as { id: string }[];
      await otherApi.get(`/products/${mine[0]!.id}`).expect(404);
      const real = api(server, await login(server, 'demo-real', '진짜'));
      await real.get(`/products/${mine[0]!.id}`).expect(404);
      expect((await real.get('/products').expect(200)).body).toEqual([]);
      expect((await real.get('/me').expect(200)).body.guestExpiresAt).toBeNull();
    });

    it('expires: requests are refused, then the daily cleanup removes everything', async () => {
      // 지울 것을 더 만든다: 사진 파일, 멱등 키, 알림 설정, 체중, 계정 삭제 요청
      const jpeg = await sharp({
        create: { width: 400, height: 300, channels: 3, background: '#cc8844' },
      })
        .jpeg()
        .toBuffer();
      await guest.post('/meal-photos').attach('file', jpeg, 'meal.jpg').expect(201);
      await guest.put(`/weights/${plan.today}`).send({ weightKg: 70.4 }).expect(200);
      const anyProduct = (
        (await guest.get('/stock').expect(200)).body as {
          items: { productId: string; currentStock: number | null }[];
        }
      ).items.find((i) => i.currentStock !== null)!;
      await guest
        .post('/stock-receipts')
        .set('Idempotency-Key', 'demo-e2e-2')
        .send({ productId: anyProduct.productId, quantity: 1 })
        .expect(201);
      await prisma.notificationSetting.create({
        data: { userId: guestId, kind: 'lunch', enabled: true, notifyMinute: 720 },
      });
      const dir = join(testEnv.photosDir, guestId);
      expect(existsSync(dir)).toBe(true);
      expect(Object.keys(await rowsOwnedBy(prisma, guestId)).length).toBeGreaterThan(10);

      const realCookie = await login(server, 'demo-real', '진짜');
      const real = api(server, realCookie);
      const realId = (await real.get('/me').expect(200)).body.id;
      await real
        .post('/products')
        .send({ name: '내 식품', stockUnit: 'g', initialStock: 100 })
        .expect(201);
      const realRows = await rowsOwnedBy(prisma, realId);

      const maintenance = app.get(MaintenanceService);
      // 아직 살아 있으면 지우지 않는다
      expect((await maintenance.cleanup(new Date())).guests).toBe(0);
      await guest.get('/me').expect(200);

      await prisma.user.update({
        where: { id: guestId },
        data: { guestExpiresAt: new Date(Date.now() - 1000) },
      });
      await guest.get('/me').expect(401);
      await guest.get('/products').expect(401);
      // 만료된 세션으로 다시 누르면 새 체험 계정을 만든다(예전 것을 되살리지 않는다)
      const again = await startDemo(server, guestCookie).expect(303);
      expect(setCookies(again)['session']).toBeDefined();
      expect(`session=${setCookies(again)['session']}`).not.toBe(guestCookie);

      const result = await maintenance.cleanup(new Date());
      expect(result.guests).toBe(1);
      expect(await prisma.user.findUnique({ where: { id: guestId } })).toBeNull();
      expect(await rowsOwnedBy(prisma, guestId)).toEqual({});
      expect(
        await prisma.productNutritionVersion.count({ where: { product: { userId: guestId } } }),
      ).toBe(0);
      expect(existsSync(dir)).toBe(false);
      // 두 번 돌아도 같은 결과
      expect((await maintenance.cleanup(new Date())).guests).toBe(0);

      // 일반 계정과 살아 있는 다른 체험 계정은 그대로다
      expect(await rowsOwnedBy(prisma, realId)).toEqual(realRows);
      await real.get('/me').expect(200);
      expect(await prisma.user.count({ where: { guestExpiresAt: { not: null } } })).toBe(2);
      const orphans = await prisma.$queryRawUnsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM meal_item_snapshots s
         LEFT JOIN meal_records r ON r.id = s.meal_record_id WHERE r.id IS NULL`,
      );
      expect(orphans[0]?.n).toBe(0);
    });

    it('limits how often one address can start', async () => {
      // 이 앱 인스턴스에서 앞의 테스트들이 이미 몇 번 만들었다. 한도까지 채우고 그다음은 거절된다
      expect(created).toBeLessThan(DEMO_MAX_PER_IP_PER_HOUR);
      while (created < DEMO_MAX_PER_IP_PER_HOUR) await startDemo(server).expect(303);
      const count = await prisma.user.count();
      const res = await startDemo(server).expect(303);
      expect(res.headers['location']).toBe(`${WEB}/login?demo=busy`);
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(await prisma.user.count()).toBe(count);
    });
  });

  describe('notifications', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let server: Parameters<typeof request>[0];
    const sent: PushPayload[] = [];
    const sender: PushSender = {
      async send(_target, payload): Promise<SendResult> {
        sent.push(payload);
        return { kind: 'ok', status: 201 };
      },
    };

    beforeAll(async () => {
      const ecdh = createECDH('prime256v1');
      ecdh.generateKeys();
      ({ app, prisma } = await createApp({
        env: {
          ...DEMO_ENV,
          VAPID_PUBLIC_KEY: ecdh.getPublicKey().toString('base64url'),
          VAPID_PRIVATE_KEY: ecdh.getPrivateKey().toString('base64url'),
          VAPID_SUBJECT: 'mailto:ops@example.com',
        },
        pushSender: sender,
      }));
      server = app.getHttpServer();
      await truncate(prisma);
    });
    afterAll(async () => {
      await truncate(prisma);
      await app.close();
    });

    it('stops notifying a guest once it has expired, before the cleanup removes it', async () => {
      const res = await startDemo(server).expect(303);
      const guest = api(server, `session=${setCookies(res)['session']}`);
      const me = (await guest.get('/me').expect(200)).body as { id: string };
      // 저녁은 모든 요일에 식단 끼니이고, 예시 데이터는 오늘 저녁을 기록하지 않는다
      await guest
        .put('/notification-settings/dinner')
        .send({ enabled: true, notifyMinute: 19 * 60 })
        .expect(200);
      await guest
        .post('/push/subscriptions')
        .send({
          endpoint: 'https://fcm.googleapis.com/fcm/send/demo-guest',
          keys: {
            p256dh: 'BOr5x2bD0z7xXq9vY1kq0y6sQ0b0lQe2c4c1s3m5n7p9r1t3v5x7',
            auth: 'k3Jz8wQ1u5Yt2Pq9Lm4NcA',
          },
        })
        .expect(200);

      const scheduler = app.get(NotificationScheduler);
      const today = buildDemoPlan(new Date()).today;
      const dinnerTime = demoInstant(today, '19:00');
      const claim = {
        type: 'friend_accepted' as const,
        targetDate: today,
        targetKey: 'e2e',
        slot: null,
        seq: 0,
        scheduledAt: dinnerTime,
        payload: { title: 't', body: 'b', url: '/', tag: 'e2e' },
      };
      const rows = () => prisma.notificationDelivery.count({ where: { userId: me.id } });

      // 만료된 뒤: 매분 판정도, 바로 보내기(친구 소식 경로)도 보내지 않는다
      const realExpiry = (await prisma.user.findUniqueOrThrow({ where: { id: me.id } }))
        .guestExpiresAt;
      await prisma.user.update({
        where: { id: me.id },
        data: { guestExpiresAt: new Date(dinnerTime.getTime() - 60_000) },
      });
      expect(await scheduler.tick(dinnerTime)).toMatchObject({ claimed: 0, sent: 0 });
      expect(await scheduler.sendNow(me.id, 'social', claim, dinnerTime)).toBeNull();
      expect(sent).toHaveLength(0);
      expect(await rows()).toBe(0);

      // 같은 시각이라도 만료 전이면 보낸다(위에서 안 보낸 까닭이 만료뿐임을 확인)
      await prisma.user.update({ where: { id: me.id }, data: { guestExpiresAt: realExpiry } });
      expect(await scheduler.tick(dinnerTime)).toMatchObject({ claimed: 1, sent: 1 });
      expect(sent).toHaveLength(1);
      expect(sent[0]?.tag).toBe(`meal-${today}-dinner`);
    });
  });

  describe('capacity', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let server: Parameters<typeof request>[0];

    beforeAll(async () => {
      ({ app, prisma } = await createApp({
        env: { ...DEMO_ENV, DEMO_MAX_ACTIVE: '1', DEMO_TTL_HOURS: '2' },
      }));
      server = app.getHttpServer();
      await truncate(prisma);
    });
    afterAll(async () => {
      await truncate(prisma);
      await app.close();
    });

    it('refuses new guests at the cap and frees a seat when one expires', async () => {
      const first = await startDemo(server).expect(303);
      expect(first.headers['location']).toBe(`${WEB}/`);
      const maxAge = Number(
        /Max-Age=(\d+)/.exec(
          ([] as string[]).concat(first.headers['set-cookie'] ?? []).join(';'),
        )?.[1],
      );
      // 체험 2시간 < 토큰 1일: 쿠키는 체험 계정의 수명을 따른다
      expect(maxAge).toBeGreaterThan(3600);
      expect(maxAge).toBeLessThanOrEqual(2 * 3600);

      const full = await startDemo(server).expect(303);
      expect(full.headers['location']).toBe(`${WEB}/login?demo=busy`);
      expect(await prisma.user.count()).toBe(1);

      await prisma.user.updateMany({ data: { guestExpiresAt: new Date(Date.now() - 1000) } });
      const next = await startDemo(server).expect(303);
      expect(next.headers['location']).toBe(`${WEB}/`);
    });
  });
});
