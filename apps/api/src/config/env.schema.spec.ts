import { envSchema } from './env.schema.js';

const VALID_BASE = {
  DATABASE_URL: 'postgresql://glp:pass@localhost:5433/db',
  JWT_ACCESS_SECRET: 'access-secret-at-least-16-chars',
  JWT_REFRESH_SECRET: 'refresh-secret-at-least-16-chars',
};

describe('envSchema', () => {
  it('fails fast when DATABASE_URL is missing or empty', () => {
    expect(
      envSchema.safeParse({
        JWT_ACCESS_SECRET: VALID_BASE.JWT_ACCESS_SECRET,
        JWT_REFRESH_SECRET: VALID_BASE.JWT_REFRESH_SECRET,
      }).success,
    ).toBe(false);
    expect(
      envSchema.safeParse({
        ...VALID_BASE,
        DATABASE_URL: '',
      }).success,
    ).toBe(false);
  });

  it('fails fast when JWT secrets are missing or shorter than 16 chars', () => {
    expect(
      envSchema.safeParse({
        DATABASE_URL: VALID_BASE.DATABASE_URL,
        JWT_REFRESH_SECRET: VALID_BASE.JWT_REFRESH_SECRET,
      }).success,
    ).toBe(false);

    expect(
      envSchema.safeParse({
        DATABASE_URL: VALID_BASE.DATABASE_URL,
        JWT_ACCESS_SECRET: VALID_BASE.JWT_ACCESS_SECRET,
      }).success,
    ).toBe(false);

    expect(
      envSchema.safeParse({
        ...VALID_BASE,
        JWT_ACCESS_SECRET: 'too-short',
      }).success,
    ).toBe(false);

    expect(
      envSchema.safeParse({
        ...VALID_BASE,
        JWT_REFRESH_SECRET: 'too-short',
      }).success,
    ).toBe(false);
  });

  it('applies defaults for NODE_ENV, PORT, and WEB_ORIGIN', () => {
    const result = envSchema.parse(VALID_BASE);

    expect(result).toEqual({
      ...VALID_BASE,
      NODE_ENV: 'development',
      PORT: 4000,
      WEB_ORIGIN: 'http://localhost:3000',
    });
  });

  it('coerces PORT and preserves explicit NODE_ENV and WEB_ORIGIN', () => {
    const result = envSchema.parse({
      ...VALID_BASE,
      NODE_ENV: 'production',
      PORT: '4500',
      WEB_ORIGIN: 'https://app.example.com',
    });

    expect(result.NODE_ENV).toBe('production');
    expect(result.PORT).toBe(4500);
    expect(result.WEB_ORIGIN).toBe('https://app.example.com');
  });
});
