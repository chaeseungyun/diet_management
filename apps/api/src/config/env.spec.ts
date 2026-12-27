import { createECDH } from 'node:crypto';
import { loadEnv } from './env';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
  KAKAO_CLIENT_ID: 'kid',
  KAKAO_REDIRECT_URI: 'http://localhost:3000/api/v1/auth/kakao/callback',
  WEB_ORIGIN: 'http://localhost:3000/',
};

describe('loadEnv', () => {
  it('applies defaults and normalises WEB_ORIGIN to an origin', () => {
    const env = loadEnv({ ...base });
    expect(env.PORT).toBe(4000);
    expect(env.JWT_TTL_DAYS).toBe(7);
    expect(env.WEB_ORIGIN).toBe('http://localhost:3000');
    expect(env.cookieSecure).toBe(false);
    expect(env.devLoginEnabled).toBe(false);
  });

  it('forces secure cookies in production unless overridden', () => {
    expect(loadEnv({ ...base, NODE_ENV: 'production' }).cookieSecure).toBe(true);
    expect(loadEnv({ ...base, NODE_ENV: 'production', COOKIE_SECURE: 'false' }).cookieSecure).toBe(
      false,
    );
  });

  it('rejects a short JWT secret', () => {
    expect(() => loadEnv({ ...base, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });

  it('allows the dev login outside production only (DEC-067)', () => {
    expect(loadEnv({ ...base, DEV_LOGIN_ENABLED: 'true' }).devLoginEnabled).toBe(true);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', DEV_LOGIN_ENABLED: 'true' })).toThrow(
      /DEV_LOGIN_ENABLED/,
    );
  });

  it('demo accounts are off by default and may be on in production (DEC-113)', () => {
    const off = loadEnv(base);
    expect(off.demoEnabled).toBe(false);
    expect(off.DEMO_TTL_HOURS).toBe(24);
    expect(off.DEMO_MAX_ACTIVE).toBe(100);
    // docker compose 가 넘기는 빈 문자열은 기본값이다
    const blank = loadEnv({ ...base, DEMO_ENABLED: '', DEMO_TTL_HOURS: '', DEMO_MAX_ACTIVE: '' });
    expect([blank.demoEnabled, blank.DEMO_TTL_HOURS, blank.DEMO_MAX_ACTIVE]).toEqual([
      false,
      24,
      100,
    ]);
    const on = loadEnv({
      ...base,
      NODE_ENV: 'production',
      DEMO_ENABLED: 'true',
      DEMO_TTL_HOURS: '6',
    });
    expect([on.demoEnabled, on.DEMO_TTL_HOURS]).toEqual([true, 6]);
    expect(() => loadEnv({ ...base, DEMO_TTL_HOURS: '0' })).toThrow(/DEMO_TTL_HOURS/);
  });

  describe('VAPID (DEC-074)', () => {
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    const vapid = {
      VAPID_PUBLIC_KEY: ecdh.getPublicKey().toString('base64url'),
      VAPID_PRIVATE_KEY: ecdh.getPrivateKey().toString('base64url'),
      VAPID_SUBJECT: 'mailto:ops@example.com',
    };

    it('turns push off when no key is set', () => {
      const env = loadEnv({ ...base });
      expect(env.pushEnabled).toBe(false);
      expect(env.notificationsEnabled).toBe(false);
    });

    it('accepts a valid key pair and subject', () => {
      const env = loadEnv({ ...base, ...vapid, NOTIFICATIONS_ENABLED: 'true' });
      expect(env.pushEnabled).toBe(true);
      expect(env.notificationsEnabled).toBe(true);
    });

    it('rejects partial or malformed keys', () => {
      expect(() => loadEnv({ ...base, VAPID_PUBLIC_KEY: vapid.VAPID_PUBLIC_KEY })).toThrow(
        /together/,
      );
      expect(() => loadEnv({ ...base, ...vapid, VAPID_PUBLIC_KEY: 'abc' })).toThrow(/PUBLIC_KEY/);
      expect(() =>
        loadEnv({ ...base, ...vapid, VAPID_PRIVATE_KEY: vapid.VAPID_PUBLIC_KEY }),
      ).toThrow(/PRIVATE_KEY/);
      expect(() => loadEnv({ ...base, ...vapid, VAPID_SUBJECT: 'ops@example.com' })).toThrow(
        /SUBJECT/,
      );
    });

    it('refuses to start the scheduler without keys', () => {
      expect(() => loadEnv({ ...base, NOTIFICATIONS_ENABLED: 'true' })).toThrow(
        /NOTIFICATIONS_ENABLED/,
      );
    });
  });

  describe('AI (DEC-108)', () => {
    it('is off without a key and uses the defaults', () => {
      const env = loadEnv({ ...base });
      expect(env.aiEnabled).toBe(false);
      expect(env.AI_MEAL_MODEL).toBe('claude-opus-5-5');
      expect(env.AI_MEAL_EFFORT).toBe('low');
      expect(env.AI_MONTHLY_BUDGET_USD).toBe(30);
      expect(env.AI_DAILY_LIMIT_PER_USER).toBe(20);
      expect(env.AI_TIMEOUT_MS).toBe(60_000);
    });

    it('treats empty values as unset (docker compose passes empty strings)', () => {
      const env = loadEnv({
        ...base,
        ANTHROPIC_API_KEY: '',
        AI_MEAL_MODEL: '',
        AI_MEAL_EFFORT: '',
        AI_MONTHLY_BUDGET_USD: '',
        AI_DAILY_LIMIT_PER_USER: '',
        AI_TIMEOUT_MS: '',
      });
      expect(env.aiEnabled).toBe(false);
      expect(env.AI_MEAL_MODEL).toBe('claude-opus-5-5');
      expect(env.AI_MONTHLY_BUDGET_USD).toBe(30);
    });

    it('turns on with a key and reads overrides', () => {
      const env = loadEnv({
        ...base,
        ANTHROPIC_API_KEY: 'sk-test',
        AI_MEAL_MODEL: 'claude-haiku-5-5',
        AI_MEAL_EFFORT: 'medium',
        AI_MONTHLY_BUDGET_USD: '2.5',
        AI_DAILY_LIMIT_PER_USER: '3',
      });
      expect(env.aiEnabled).toBe(true);
      expect(env.AI_MEAL_MODEL).toBe('claude-haiku-5-5');
      expect(env.AI_MEAL_EFFORT).toBe('medium');
      expect(env.AI_MONTHLY_BUDGET_USD).toBe(2.5);
      expect(env.AI_DAILY_LIMIT_PER_USER).toBe(3);
    });

    it('refuses a model that is not in the price table', () => {
      expect(() => loadEnv({ ...base, AI_MEAL_MODEL: 'some-other-model' })).toThrow(
        /AI_MEAL_MODEL/,
      );
    });

    it('refuses invalid limits', () => {
      expect(() => loadEnv({ ...base, AI_MEAL_EFFORT: 'turbo' })).toThrow(/AI_MEAL_EFFORT/);
      expect(() => loadEnv({ ...base, AI_MONTHLY_BUDGET_USD: '-1' })).toThrow(
        /AI_MONTHLY_BUDGET_USD/,
      );
      expect(() => loadEnv({ ...base, AI_DAILY_LIMIT_PER_USER: '1.5' })).toThrow(
        /AI_DAILY_LIMIT_PER_USER/,
      );
    });
  });
});
