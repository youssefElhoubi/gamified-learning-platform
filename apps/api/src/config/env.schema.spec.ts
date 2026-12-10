import { envSchema } from './env.schema.js';

describe('envSchema', () => {
  it('fails fast when DATABASE_URL is missing or empty', () => {
    expect(envSchema.safeParse({}).success).toBe(false);
    expect(envSchema.safeParse({ DATABASE_URL: '' }).success).toBe(false);
  });

  it('applies defaults for PORT and WEB_ORIGIN when DATABASE_URL is provided', () => {
    const result = envSchema.parse({
      DATABASE_URL: 'postgresql://glp:pass@localhost:5433/db',
    });

    expect(result).toEqual({
      DATABASE_URL: 'postgresql://glp:pass@localhost:5433/db',
      PORT: 4000,
      WEB_ORIGIN: 'http://localhost:3000',
    });
  });

  it('coerces PORT and preserves explicit WEB_ORIGIN', () => {
    const result = envSchema.parse({
      DATABASE_URL: 'postgresql://glp:pass@localhost:5433/db',
      PORT: '4500',
      WEB_ORIGIN: 'https://app.example.com',
    });

    expect(result.PORT).toBe(4500);
    expect(result.WEB_ORIGIN).toBe('https://app.example.com');
  });
});
