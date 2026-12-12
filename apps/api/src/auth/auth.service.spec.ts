import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { Prisma, Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { loginSchema, registerSchema } from './auth.schemas.js';
import { AuthService, hashRefreshToken } from './auth.service.js';

describe('AuthService', () => {
  let authService: AuthService;
  let prisma: {
    user: {
      create: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
    };
    refreshToken: {
      create: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let jwtService: JwtService;

  const baseUser = {
    id: '11111111-1111-1111-1111-111111111111',
    email: 'student@example.com',
    firstName: 'Ada',
    lastName: 'Lovelace',
    role: Role.STUDENT,
  };

  beforeEach(async () => {
    prisma = {
      user: {
        create: vi.fn(),
        findUnique: vi.fn(),
      },
      refreshToken: {
        create: vi.fn().mockResolvedValue({ id: 'rt-1' }),
        findUnique: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: vi.fn(),
    };

    prisma.$transaction.mockImplementation(
      (callback: (tx: typeof prisma) => unknown) => callback(prisma),
    );

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        JwtService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
        {
          provide: ConfigService,
          useValue: {
            get: vi.fn((key: string) =>
              key === 'NODE_ENV' ? 'test' : undefined,
            ),
            getOrThrow: vi.fn((key: string) => {
              if (key === 'JWT_ACCESS_SECRET') {
                return 'unit-test-access-secret-16';
              }
              throw new Error(`Unexpected config key: ${key}`);
            }),
          },
        },
      ],
    }).compile();

    authService = moduleRef.get(AuthService);
    jwtService = moduleRef.get(JwtService);
  });

  describe('schemas', () => {
    it('strips unknown fields and normalizes email on register', () => {
      const parsed = registerSchema.parse({
        email: '  Ada.Lovelace@Example.COM ',
        password: 'password123',
        firstName: ' Ada ',
        lastName: ' Lovelace ',
        role: 'ADMIN',
      });

      expect(parsed).toEqual({
        email: 'ada.lovelace@example.com',
        password: 'password123',
        firstName: 'Ada',
        lastName: 'Lovelace',
      });
    });

    it('rejects passwords outside 8-72 chars on register', () => {
      expect(
        registerSchema.safeParse({
          email: 'a@b.com',
          password: 'short',
          firstName: 'A',
          lastName: 'B',
        }).success,
      ).toBe(false);

      expect(
        registerSchema.safeParse({
          email: 'a@b.com',
          password: 'x'.repeat(73),
          firstName: 'A',
          lastName: 'B',
        }).success,
      ).toBe(false);
    });

    it('normalizes email on login', () => {
      expect(
        loginSchema.parse({
          email: '  Ada@Example.COM ',
          password: 'secret',
          extra: true,
        }),
      ).toEqual({
        email: 'ada@example.com',
        password: 'secret',
      });
    });
  });

  describe('register', () => {
    it('creates a STUDENT user with bcrypt cost 12, hashes refresh token, and returns access token', async () => {
      prisma.user.create.mockResolvedValueOnce(baseUser);

      const result = await authService.register({
        email: 'student@example.com',
        password: 'supersecretpassword',
        firstName: 'Ada',
        lastName: 'Lovelace',
      });

      expect(prisma.user.create).toHaveBeenCalledTimes(1);
      const createCall = prisma.user.create.mock.calls[0][0] as {
        data: {
          email: string;
          passwordHash: string;
          firstName: string;
          lastName: string;
          role: Role;
        };
      };
      expect(createCall.data.role).toBe(Role.STUDENT);
      expect(createCall.data.passwordHash).toMatch(/^\$2[aby]\$12\$/);
      await expect(
        bcrypt.compare('supersecretpassword', createCall.data.passwordHash),
      ).resolves.toBe(true);

      expect(prisma.refreshToken.create).toHaveBeenCalledTimes(1);
      const rtCreate = prisma.refreshToken.create.mock.calls[0][0] as {
        data: { userId: string; tokenHash: string; expiresAt: Date };
      };
      expect(rtCreate.data.userId).toBe(baseUser.id);
      expect(rtCreate.data.tokenHash).toBe(
        hashRefreshToken(result.refreshToken),
      );
      expect(rtCreate.data.tokenHash).not.toBe(result.refreshToken);

      const decoded = await jwtService.verifyAsync<{
        sub: string;
        role: Role;
      }>(result.auth.accessToken, { secret: 'unit-test-access-secret-16' });
      expect(decoded.sub).toBe(baseUser.id);
      expect(decoded.role).toBe(Role.STUDENT);
      expect(result.auth.user).toEqual(baseUser);
    });

    it('throws ConflictException (409) when email is already registered', async () => {
      prisma.user.create.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: '7.10.1',
        }),
      );

      await expect(
        authService.register({
          email: 'student@example.com',
          password: 'supersecretpassword',
          firstName: 'Ada',
          lastName: 'Lovelace',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('returns accessToken, user, and refreshToken on valid credentials', async () => {
      const passwordHash = await bcrypt.hash('correct-password', 12);
      prisma.user.findUnique.mockResolvedValueOnce({
        ...baseUser,
        passwordHash,
        isActive: true,
        deletedAt: null,
      });

      const result = await authService.login({
        email: 'student@example.com',
        password: 'correct-password',
      });

      expect(result.auth.user).toEqual(baseUser);
      expect(result.auth.user).not.toHaveProperty('passwordHash');
      expect(result.auth.accessToken).toBeTruthy();
      expect(result.refreshToken).toBeTruthy();
    });

    it('throws UnauthorizedException for unknown email', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(null);

      await expect(
        authService.login({
          email: 'missing@example.com',
          password: 'any-password',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('throws UnauthorizedException for wrong password', async () => {
      const passwordHash = await bcrypt.hash('correct-password', 12);
      prisma.user.findUnique.mockResolvedValueOnce({
        ...baseUser,
        passwordHash,
        isActive: true,
        deletedAt: null,
      });

      await expect(
        authService.login({
          email: 'student@example.com',
          password: 'wrong-password',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('throws UnauthorizedException for inactive or soft-deleted user', async () => {
      const passwordHash = await bcrypt.hash('correct-password', 12);

      prisma.user.findUnique.mockResolvedValueOnce({
        ...baseUser,
        passwordHash,
        isActive: false,
        deletedAt: null,
      });
      await expect(
        authService.login({
          email: 'student@example.com',
          password: 'correct-password',
        }),
      ).rejects.toThrow(UnauthorizedException);

      prisma.user.findUnique.mockResolvedValueOnce({
        ...baseUser,
        passwordHash,
        isActive: true,
        deletedAt: new Date(),
      });
      await expect(
        authService.login({
          email: 'student@example.com',
          password: 'correct-password',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('refresh', () => {
    it('throws UnauthorizedException when token is missing or unknown', async () => {
      await expect(authService.refresh(undefined)).rejects.toThrow(
        UnauthorizedException,
      );

      prisma.refreshToken.findUnique.mockResolvedValueOnce(null);
      await expect(authService.refresh('unknown-token')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('revokes all user tokens and throws 401 when a revoked token is reused', async () => {
      prisma.refreshToken.findUnique.mockResolvedValueOnce({
        id: 'rt-1',
        userId: baseUser.id,
        tokenHash: hashRefreshToken('reused-token'),
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: new Date(Date.now() - 1_000),
        user: { ...baseUser, isActive: true, deletedAt: null },
      });

      await expect(authService.refresh('reused-token')).rejects.toThrow(
        UnauthorizedException,
      );
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: baseUser.id, revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });

    it('throws UnauthorizedException for expired token', async () => {
      prisma.refreshToken.findUnique.mockResolvedValueOnce({
        id: 'rt-1',
        userId: baseUser.id,
        tokenHash: hashRefreshToken('expired-token'),
        expiresAt: new Date(Date.now() - 1_000),
        revokedAt: null,
        user: { ...baseUser, isActive: true, deletedAt: null },
      });

      await expect(authService.refresh('expired-token')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rotates a valid refresh token and returns a new access token', async () => {
      const oldRaw = 'valid-opaque-token';
      prisma.refreshToken.findUnique.mockResolvedValueOnce({
        id: 'rt-1',
        userId: baseUser.id,
        tokenHash: hashRefreshToken(oldRaw),
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
        user: { ...baseUser, isActive: true, deletedAt: null },
      });

      const result = await authService.refresh(oldRaw);

      expect(result.refreshToken).not.toBe(oldRaw);
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { id: 'rt-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
      expect(prisma.refreshToken.create).toHaveBeenCalledWith({
        data: {
          userId: baseUser.id,
          tokenHash: hashRefreshToken(result.refreshToken),
          expiresAt: expect.any(Date),
        },
      });
      expect(result.auth.user).toEqual(baseUser);
      expect(result.auth.accessToken).toBeTruthy();
    });
  });

  describe('logout', () => {
    it('does nothing when refresh token is missing', async () => {
      await authService.logout(undefined);
      expect(prisma.refreshToken.updateMany).not.toHaveBeenCalled();
    });

    it('revokes the matching refresh token hash', async () => {
      await authService.logout('raw-refresh-token');

      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: {
          tokenHash: hashRefreshToken('raw-refresh-token'),
          revokedAt: null,
        },
        data: { revokedAt: expect.any(Date) },
      });
    });
  });
});
