import { Body, Controller, HttpCode, Injectable, Post } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Model } from 'mongoose';
import { Public } from './common/auth';
import { AppError } from './common/errors';
import { config } from './config';
import { User, UserDoc } from './schemas';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export class LoginDto {
  @IsString() @MinLength(1) @MaxLength(64) username!: string;
  @IsString() @MinLength(1) @MaxLength(200) password!: string;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly jwt: JwtService,
  ) {}

  private session(u: UserDoc) {
    const user = { id: String(u._id), name: u.name, role: u.role };
    return { token: this.jwt.sign({ sub: user.id, name: user.name, role: user.role }), user };
  }

  async demo() {
    if (!config.demoMode) throw new AppError('FORBIDDEN', 'La entrada demo está desactivada.');
    const u = await this.users.findOne({ username: 'demo' });
    if (!u) throw new AppError('INTERNAL', 'Falta el usuario demo. Corre el seed.');
    return this.session(u);
  }

  async login(dto: LoginDto) {
    const u = await this.users.findOne({ username: dto.username.toLowerCase() });
    // Misma respuesta si el usuario no existe, no tiene contraseña o la contraseña falla.
    if (!u || !u.passwordHash || !(await verifyPassword(dto.password, u.passwordHash))) {
      throw new AppError('UNAUTHORIZED', 'Usuario o contraseña incorrectos.');
    }
    return this.session(u);
  }
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public() @Post('demo') @HttpCode(200) demo() {
    return this.auth.demo();
  }

  @Public() @Post('login') @HttpCode(200) login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }
}
