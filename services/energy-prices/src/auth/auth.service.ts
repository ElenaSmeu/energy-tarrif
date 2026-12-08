import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AuthResponseDto, AuthUserDto } from '@energy/shared-types';
import bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service.js';
import type { JwtPayload } from './jwt.strategy.js';

const DEMO_EMAIL = 'demo@energy.local';
const BCRYPT_COST = 10;
// Compared against when the email is unknown, to even out response timing.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_COST);

interface UserRow {
  id: string;
  email: string;
  isDemo: boolean;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register(email: string, password: string): Promise<AuthResponseDto> {
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('Email already registered');
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    try {
      const user = await this.prisma.user.create({
        data: { email, passwordHash },
      });
      return this.respond(user);
    } catch (e) {
      // Unique violation from a concurrent register (Prisma P2002).
      if ((e as { code?: string }).code === 'P2002') {
        throw new ConflictException('Email already registered');
      }
      throw e;
    }
  }

  async login(email: string, password: string): Promise<AuthResponseDto> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new UnauthorizedException('Invalid credentials');
    return this.respond(user);
  }

  async demo(): Promise<AuthResponseDto> {
    const user = await this.prisma.user.findUnique({
      where: { email: DEMO_EMAIL },
    });
    if (!user?.isDemo) {
      throw new ServiceUnavailableException('Demo account not available');
    }
    return this.respond(user);
  }

  async me(id: string): Promise<AuthUserDto> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new UnauthorizedException();
    return toDto(user);
  }

  private async respond(user: UserRow): Promise<AuthResponseDto> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      isDemo: user.isDemo,
    };
    return {
      accessToken: await this.jwt.signAsync(payload),
      user: toDto(user),
    };
  }
}

function toDto(u: UserRow): AuthUserDto {
  return { id: u.id, email: u.email, isDemo: u.isDemo };
}
