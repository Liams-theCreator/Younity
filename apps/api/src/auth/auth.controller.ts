import { jwtSettings } from '../config/jwt.js';
import { MAX_SESSION_EXTENSIONS, writeSessionCookie } from './session-cookie.js';
import {
	Body, Req, Headers, ForbiddenException, ConflictException,
	Controller,
	Post,
	Get,
	Res,
	UseGuards,
	UseFilters,
	HttpCode,
	HttpStatus,
	InternalServerErrorException,
	Header,
} from '@nestjs/common';
import { LoginDto } from './dto/login.dto.js';
import { ResendVerificationDto } from './dto/resend-verification.dto.js';
import { ResendRateLimitGuard } from './guards/resend-rate-limit.guard.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import type { AuthenticatedUser } from './types/authenticated-user.type.js';
import { UserRole } from '../generated/prisma/enums.js';
import { Roles } from './decorators/roles.decorator.js';
import { RolesGuard } from './guards/roles.guard.js';
import type { Request, Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { EmailVerificationService } from './email-verification/email-verification.service.js';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import { SessionProbeFilter } from './session-probe.filter.js';

@Controller('auth')
export class AuthController {
	constructor(
		private readonly authService: AuthService,
		private readonly config: ConfigService,
		private readonly emailVerification: EmailVerificationService,
	) {}

	@Post('resend-verification')
	@ApiOperation({
		summary: 'Request a verification email using only the account email',
	})
	@ApiResponse({
		status: 200,
		description:
			'Identical response for eligible, unknown, verified, suspended, cooldown-suppressed and failed-delivery addresses.',
		schema: {
			example: {
				message:
					'If this address belongs to an account awaiting verification, check your inbox.',
			},
		},
	})
	@ApiResponse({
		status: 400,
		description: 'Invalid email or unexpected fields, including password.',
	})
	@ApiResponse({
		status: 429,
		description:
			'Request limit exceeded (30 requests per IP per minute), independent of account status. Retry-After is provided.',
	})
	@UseGuards(ResendRateLimitGuard)
	@HttpCode(HttpStatus.OK)
	@Header('Cache-Control', 'no-store')
	async resendVerification(@Body() dto: ResendVerificationDto) {
		return this.emailVerification.resendVerification(dto.email);
	}

	@Post('login')
	@HttpCode(HttpStatus.OK)
	async login(
		@Body() dto: LoginDto,
		@Res({ passthrough: true }) response: Response,
	) {
		const result = await this.authService.login(dto.email, dto.password);
		const { ttl: ttlSeconds } = jwtSettings(this.config);

		writeSessionCookie(response, result.accessToken, ttlSeconds);

		response.setHeader('Cache-Control', 'no-store');
		return { user: result.user };
	}

	@Post('extend')
	@UseGuards(JwtAuthGuard)
	@HttpCode(HttpStatus.NO_CONTENT)
	@Header('Cache-Control', 'no-store')
	async extend(
		@CurrentUser() user: AuthenticatedUser,
		@Headers('origin') origin: string,
		@Headers('x-session-user') expectedUser: string,
		@Headers('x-session-extensions') remaining: string | undefined,
		@Res({ passthrough: true }) response: Response,
	) {
		if (!origin || origin !== this.config.get('FRONTEND_ORIGIN') || expectedUser !== user.id) {
			throw new ForbiddenException();
		}
		// A queued click from another tab must not spend a second extension.
		if (remaining !== undefined && user.rotation && remaining !== String(MAX_SESSION_EXTENSIONS - user.rotation.generation)) {
			throw new ConflictException();
		}
		const { ttl } = jwtSettings(this.config);
		writeSessionCookie(response, await this.authService.extend(user, ttl), ttl);
	}

	@Post('logout')
	@HttpCode(HttpStatus.NO_CONTENT)
	async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
		const origin = request.headers.origin;
		if (origin && origin !== this.config.get('FRONTEND_ORIGIN')) throw new ForbiddenException();
		await this.authService.revoke(request.cookies?.access_token);
		response.clearCookie('access_token', {
			httpOnly: true,
			secure: true,
			sameSite: 'lax',
			path: '/',
		});
		response.setHeader('Cache-Control', 'no-store');
	}

	@Get('me')
	@Header('Cache-Control', 'no-store')
	@ApiResponse({ status: 204, description: 'No valid session.' })
	@UseFilters(SessionProbeFilter)
	@UseGuards(JwtAuthGuard)
	async me(@CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) response: Response) {
		response.setHeader('X-Session-Remaining', String((user.sessionExpiresAt ?? 0) - Date.now()));
		response.setHeader('X-Session-Extensions', String(user.rotation ? MAX_SESSION_EXTENSIONS - user.rotation.generation : 0));
		const profile = {
			id: user.id,
			email: user.email,
			role: user.role,
			status: user.status,
		};

		if (user.role === UserRole.STUDENT) {
			return {
				...profile,
				organization: null,
				onboarding: await this.authService.getStudentOnboarding(user.id),
			};
		}

		if (user.role !== UserRole.ORGANIZER) {
			return { ...profile, organization: null };
		}

		const [organization] = user.ownedOrganizations;

		if (user.ownedOrganizations.length !== 1 || !organization) {
			throw new InternalServerErrorException(
				'Organization context is not configured',
			);
		}

		const {
			approvalAcknowledged,
			application,
			...onboarding
		} = await this.authService.getOrganizerOnboarding(organization.id);

		return {
			...profile,
			organization: {
				verificationStatus:
					application?.status ?? organization.verificationStatus,
				approvalAcknowledged,
				application,
			},
			onboarding,
		};
	}

	@Post('acknowledge-approval')
	@HttpCode(HttpStatus.NO_CONTENT)
	@Header('Cache-Control', 'no-store')
	@UseGuards(JwtAuthGuard, RolesGuard)
	@Roles(UserRole.ORGANIZER)
	async acknowledgeApproval(@CurrentUser() user: AuthenticatedUser) {
		await this.authService.acknowledgeApproval(user.id);
	}

	@Get('admin-check')
	@UseGuards(JwtAuthGuard, RolesGuard)
	@Roles(UserRole.ADMIN)
	adminCheck() {
		return { message: 'admin access granted' };
	}

	@Get('student-check')
	@UseGuards(JwtAuthGuard, RolesGuard)
	@Roles(UserRole.STUDENT, UserRole.ORGANIZER)
	studentCheck() {
		return { message: 'Student access granted' };
	}

	@Get('organizer-check')
	@UseGuards(JwtAuthGuard, RolesGuard)
	@Roles(UserRole.ORGANIZER)
	organizerCheck() {
		return { message: 'Organizer access granted' };
	}
}
