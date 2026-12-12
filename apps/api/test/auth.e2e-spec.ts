import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const rawEmail = `  Auth.E2E.${uniqueSuffix}@Example.COM `;
  const normalizedEmail = `auth.e2e.${uniqueSuffix}@example.com`;
  const password = 'e2e-password-123';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    await app.init();

    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.user.deleteMany({
        where: { email: normalizedEmail },
      });
    }
    await app?.close();
  });

  it('keeps /api/v1/health public while protecting /api/v1/auth/me', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200)
      .expect({ status: 'ok' });

    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
  });

  it('completes register -> login -> me -> refresh -> logout lifecycle', async () => {
    const registerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: rawEmail,
        password,
        firstName: '  Grace  ',
        lastName: '  Hopper ',
        role: 'ADMIN',
        extraField: 'should-be-stripped',
      })
      .expect(201);

    expect(registerRes.body.user).toEqual({
      id: expect.any(String),
      email: normalizedEmail,
      firstName: 'Grace',
      lastName: 'Hopper',
      role: 'STUDENT',
    });
    expect(registerRes.body.user).not.toHaveProperty('passwordHash');
    expect(registerRes.body.accessToken).toEqual(expect.any(String));

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: normalizedEmail,
        password,
        firstName: 'Grace',
        lastName: 'Hopper',
      })
      .expect(409);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: normalizedEmail,
        password: 'wrong-password',
      })
      .expect(401);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: normalizedEmail,
        password,
      })
      .expect(200);

    expect(loginRes.body.user).toEqual({
      id: registerRes.body.user.id,
      email: normalizedEmail,
      firstName: 'Grace',
      lastName: 'Hopper',
      role: 'STUDENT',
    });
    expect(loginRes.body.user).not.toHaveProperty('passwordHash');
    expect(loginRes.body.accessToken).toEqual(expect.any(String));

    const loginCookies = loginRes.headers['set-cookie'] as unknown as string[];
    expect(loginCookies).toBeDefined();
    const loginCookie = loginCookies.find((c) =>
      c.startsWith('refresh_token='),
    );
    expect(loginCookie).toBeDefined();
    expect(loginCookie).toContain('HttpOnly');
    expect(loginCookie).toContain('Path=/api/v1/auth');
    expect(loginCookie).toContain('SameSite=Lax');

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
      .expect(200);

    expect(meRes.body).toEqual(loginRes.body.user);
    expect(meRes.body).not.toHaveProperty('passwordHash');

    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', loginCookie!)
      .expect(200);

    expect(refreshRes.body.accessToken).toEqual(expect.any(String));
    expect(refreshRes.body.user).toEqual(loginRes.body.user);

    const rotatedCookies = refreshRes.headers[
      'set-cookie'
    ] as unknown as string[];
    const rotatedCookie = rotatedCookies.find((c) =>
      c.startsWith('refresh_token='),
    );
    expect(rotatedCookie).toBeDefined();
    expect(rotatedCookie).not.toBe(loginCookie);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refreshRes.body.accessToken}`)
      .expect(200);

    // Reusing the already-rotated token returns 401 and revokes active tokens.
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', loginCookie!)
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', rotatedCookie!)
      .expect(401);

    // Log in again to verify logout revokes the refresh token and clears the cookie.
    const secondLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: normalizedEmail, password })
      .expect(200);
    const secondCookie = (
      secondLogin.headers['set-cookie'] as unknown as string[]
    ).find((c) => c.startsWith('refresh_token='))!;

    const logoutRes = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', secondCookie)
      .expect(204);

    const clearedCookies = logoutRes.headers[
      'set-cookie'
    ] as unknown as string[];
    expect(clearedCookies.some((c) => c.startsWith('refresh_token=;'))).toBe(
      true,
    );

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', secondCookie)
      .expect(401);
  });

  it('rate limits login to 10 requests per 15 minutes', async () => {
    // Earlier test made 3 login requests, so 7 more reach the 10-request budget; the 8th triggers 429.
    for (let i = 0; i < 7; i += 1) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: normalizedEmail, password: 'wrong-password' })
        .expect(401);
    }

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: normalizedEmail, password: 'wrong-password' })
      .expect(429);
  });
});
