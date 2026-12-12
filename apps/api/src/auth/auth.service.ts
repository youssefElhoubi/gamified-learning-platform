import { createHash, randomBytes } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import type { CookieOptions } from 'express';
import { Prisma, Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';
import type { AuthResponse, AuthUser, JwtPayload } from './auth.types.js';

export const REFRESH_COOKIE_NAME = 'refresh_token';
const REFRESH_COOKIE_PATH = '/api/v1/auth';
const BCRYPT_COST = 12;
const ACCESS_TOKEN_EXPIRES_IN = '15m';
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(
  'dummy-timing-guard-password',
  BCRYPT_COST,
);

const USER_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
} as const;

export function hashRefreshToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function isUniqueConstraintError(error: unknown): boolean {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    return true;
  }
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(
    input: RegisterInput,
  ): Promise<{ auth: AuthResponse; refreshToken: string }> {
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);

    let user: AuthUser;
    try {
      user = await this.prisma.user.create({
        data: {
          email: input.email,
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          role: Role.STUDENT,
        },
        select: USER_SELECT,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('Email already registered');
      }
      throw error;
    }

    const { accessToken, refreshToken } = await this.issueTokenPair(user);
    return { auth: { accessToken, user }, refreshToken };
  }

  async login(
    input: LoginInput,
  ): Promise<{ auth: AuthResponse; refreshToken: string }> {
    const record = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: {
        ...USER_SELECT,
        passwordHash: true,
        isActive: true,
        deletedAt: true,
      },
    });

    const passwordMatches = await bcrypt.compare(
      input.password,
      record?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );

    if (
      !record ||
      !record.isActive ||
      record.deletedAt !== null ||
      !passwordMatches
    ) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const user: AuthUser = {
      id: record.id,
      email: record.email,
      firstName: record.firstName,
      lastName: record.lastName,
      role: record.role,
    };

    const { accessToken, refreshToken } = await this.issueTokenPair(user);
    return { auth: { accessToken, user }, refreshToken };
  }

  async refresh(
    rawToken: string | undefined,
  ): Promise<{ auth: AuthResponse; refreshToken: string }> {
    if (!rawToken) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const tokenHash = hashRefreshToken(rawToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            ...USER_SELECT,
            isActive: true,
            deletedAt: true,
          },
        },
      },
    });

    if (!existing) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const now = new Date();
    if (existing.revokedAt !== null) {
      await this.revokeAllUserTokens(existing.userId, now);
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (
      existing.expiresAt <= now ||
      !existing.user.isActive ||
      existing.user.deletedAt !== null
    ) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const newRawToken = this.generateOpaqueToken();
    const newTokenHash = hashRefreshToken(newRawToken);
    const newExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);

    const rotated = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.refreshToken.updateMany({
        where: { id: existing.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (updated.count !== 1) {
        return false;
      }

      await tx.refreshToken.create({
        data: {
          userId: existing.userId,
          tokenHash: newTokenHash,
          expiresAt: newExpiresAt,
        },
      });
      return true;
    });

    if (!rotated) {
      await this.revokeAllUserTokens(existing.userId, now);
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user: AuthUser = {
      id: existing.user.id,
      email: existing.user.email,
      firstName: existing.user.firstName,
      lastName: existing.user.lastName,
      role: existing.user.role,
    };

    const accessToken = await this.signAccessToken(user);
    return { auth: { accessToken, user }, refreshToken: newRawToken };
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) {
      return;
    }

    const tokenHash = hashRefreshToken(rawToken);
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  getRefreshCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      path: REFRESH_COOKIE_PATH,
      secure: this.config.get<string>('NODE_ENV') === 'production',
      maxAge: REFRESH_TOKEN_TTL_MS,
    };
  }

  getClearCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      path: REFRESH_COOKIE_PATH,
      secure: this.config.get<string>('NODE_ENV') === 'production',
    };
  }

  private async issueTokenPair(
    user: AuthUser,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const refreshToken = this.generateOpaqueToken();
    const tokenHash = hashRefreshToken(refreshToken);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    const accessToken = await this.signAccessToken(user);
    return { accessToken, refreshToken };
  }

  private signAccessToken(user: AuthUser): Promise<string> {
    const payload: JwtPayload = { sub: user.id, role: user.role };
    return this.jwtService.signAsync(payload, {
      secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      expiresIn: ACCESS_TOKEN_EXPIRES_IN,
    });
  }

  private generateOpaqueToken(): string {
    return randomBytes(48).toString('base64url');
  }

  private async revokeAllUserTokens(userId: string, now: Date): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
  }
}
