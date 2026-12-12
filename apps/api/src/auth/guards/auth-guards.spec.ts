import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { RolesGuard } from './roles.guard.js';

function createHttpContext(request: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => (() => undefined) as never,
    getClass: () => class DummyController {} as never,
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard & RolesGuard', () => {
  const secret = 'guard-test-access-secret-16';
  let jwtService: JwtService;
  let prisma: { user: { findUnique: ReturnType<typeof vi.fn> } };
  let reflector: Reflector;
  let jwtGuard: JwtAuthGuard;
  let rolesGuard: RolesGuard;

  beforeEach(() => {
    jwtService = new JwtService({ secret });
    prisma = {
      user: {
        findUnique: vi.fn(),
      },
    };
    reflector = new Reflector();
    jwtGuard = new JwtAuthGuard(
      reflector,
      jwtService,
      { getOrThrow: () => secret } as unknown as ConfigService,
      prisma as unknown as PrismaService,
    );
    rolesGuard = new RolesGuard(reflector);
  });

  it('JwtAuthGuard allows @Public() routes without a token', async () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) =>
      key === IS_PUBLIC_KEY ? true : undefined,
    );

    await expect(
      jwtGuard.canActivate(createHttpContext({ headers: {} })),
    ).resolves.toBe(true);
  });

  it('JwtAuthGuard throws 401 when bearer token is missing or invalid', async () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);

    await expect(
      jwtGuard.canActivate(createHttpContext({ headers: {} })),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      jwtGuard.canActivate(
        createHttpContext({ headers: { authorization: 'Bearer invalid.jwt' } }),
      ),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('JwtAuthGuard attaches active user to request.user', async () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const token = await jwtService.signAsync({
      sub: 'user-1',
      role: Role.PROFESSOR,
    });
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      email: 'prof@example.com',
      firstName: 'Alan',
      lastName: 'Turing',
      role: Role.PROFESSOR,
      isActive: true,
      deletedAt: null,
    });
    const req: Record<string, unknown> = {
      headers: { authorization: `Bearer ${token}` },
    };

    await expect(jwtGuard.canActivate(createHttpContext(req))).resolves.toBe(
      true,
    );
    expect(req.user).toEqual({
      id: 'user-1',
      email: 'prof@example.com',
      firstName: 'Alan',
      lastName: 'Turing',
      role: Role.PROFESSOR,
    });
  });

  it('RolesGuard allows routes with no @Roles and denies mismatched roles with 403', () => {
    const spy = vi.spyOn(reflector, 'getAllAndOverride');
    spy.mockReturnValueOnce(undefined);
    expect(rolesGuard.canActivate(createHttpContext({}))).toBe(true);

    spy.mockImplementation((key) =>
      key === ROLES_KEY ? [Role.ADMIN] : undefined,
    );
    expect(() =>
      rolesGuard.canActivate(
        createHttpContext({ user: { id: 'u1', role: Role.STUDENT } }),
      ),
    ).toThrow(ForbiddenException);

    expect(
      rolesGuard.canActivate(
        createHttpContext({ user: { id: 'u2', role: Role.ADMIN } }),
      ),
    ).toBe(true);
  });
});
