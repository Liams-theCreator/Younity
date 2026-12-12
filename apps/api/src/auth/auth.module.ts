import { PasswordResetController } from './password-reset.controller.js';
import { jwtSettings } from '../config/jwt.js';
import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthService } from './auth.service.js';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PassportModule } from '@nestjs/passport';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { EmailVerificationModule } from './email-verification/email-verification.module.js';
import { MailModule } from './mail/mail.module.js';
import { ResendRateLimitGuard } from './guards/resend-rate-limit.guard.js';
import { RolesGuard } from './guards/roles.guard.js';
import { RegistrationModule } from './registration/registration.module.js';

@Module({
	imports: [
		RegistrationModule,
		EmailVerificationModule,
		MailModule,
		PassportModule.register({
			defaultStrategy: 'jwt',
			session: false,
		}),
		PrismaModule,
		JwtModule.registerAsync({
			imports: [ConfigModule],
			inject: [ConfigService],

			useFactory: (config: ConfigService) => {
				const { secret, ttl } = jwtSettings(config);
				return { secret, signOptions: { expiresIn: ttl } };
			},
		}),
		MailModule,
	],
	controllers: [AuthController, PasswordResetController],
	providers: [AuthService, JwtStrategy, JwtAuthGuard, RolesGuard, ResendRateLimitGuard],
	exports: [PassportModule, JwtModule, JwtStrategy, JwtAuthGuard, RolesGuard, AuthService],
})
export class AuthModule {}
