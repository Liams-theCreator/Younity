import { PrismaService } from '../prisma/prisma.service.js'
import { Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { JwtService } from '@nestjs/jwt';
import type { OnModuleInit } from '@nestjs/common';
import type { AuthenticatedUser } from './types/authenticated-user.type.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import { UserStatus } from '../generated/prisma/enums.js';

@Injectable()
export class AuthService implements OnModuleInit
{
	constructor(
		private readonly prisma: PrismaService,
		private readonly jwtService: JwtService,
	) {}
	private dummyPasswordHash!: string;

	async onModuleInit(): Promise<void> {
		const randomPassword = randomBytes(32).toString('hex');
		this.dummyPasswordHash = await argon2.hash(randomPassword);
	}

	async findUserForLogin(email: string)
	{
		const normalizedEmail = email.trim().toLowerCase();
		return this.prisma.user.findUnique({
			where: {
				email: normalizedEmail,
			},
			select: {
				id: true,
				email: true,
				passwordHash: true,
				sessionVersion: true,
				status: true,
				emailVerifiedAt: true,
			},
		});
	}

	async validateCredentials(email: string, password: string)
	{
		const user = await this.findUserForLogin(email);

		const hashToCheck = user?.passwordHash ?? this.dummyPasswordHash;
		const passwordMatches = await argon2.verify(hashToCheck, password);

		if (!passwordMatches || user == null)
			throw new UnauthorizedException('Invalid credentials');
		if (user.status === UserStatus.SUSPENDED)
			throw new ForbiddenException({ code: 'ACCOUNT_SUSPENDED', message: 'Account suspended' });
		if (!user.emailVerifiedAt)
			throw new ForbiddenException({
				code: 'EMAIL_NOT_VERIFIED',
				message: 'Verify your email before signing in.',
			});

		return {
			id: user.id,
			email: user.email,
			sessionVersion: user.sessionVersion,
		};
	}

	async getOrganizerOnboarding(organizationId: string) {
		const application = await this.prisma.organizationApplication.findFirst({
			where: { organizationId },
			select: { id: true, status: true, reviewerNote: true },
		});

		const complete = application !== null;
		const organization = await this.prisma.organization.findUniqueOrThrow({
			where: { id: organizationId },
			select: { approvalAcknowledgedAt: true },
		});

		return {
			complete,
			application,
			approvalAcknowledged: organization.approvalAcknowledgedAt !== null,
			nextStep: complete ? 'NONE' : 'COMPLETE_ORGANIZER_APPLICATION',
		};
	}

	async getStudentOnboarding(userId: string) {
		const profile = await this.prisma.studentProfile.findUnique({
			where: { userId },
			select: { interests: true },
		});
		const complete = new Set(profile?.interests ?? []).size >= 2;
		return {
			complete,
			nextStep: complete ? 'NONE' : 'SELECT_INTERESTS',
		};
	}

	async acknowledgeApproval(ownerId: string) {
		await this.prisma.$transaction(async (tx) => {
			const where = {
				ownerId,
				verificationStatus: 'APPROVED' as const,
				owner: {
					role: 'ORGANIZER' as const,
					status: 'ACTIVE' as const,
					emailVerifiedAt: { not: null },
				},
			};

			const organizations = await tx.organization.findMany({
				where,
				select: { id: true },
				take: 2,
			});

			if (organizations.length !== 1)
				throw new ForbiddenException('Approved organizer access required');

			await tx.organization.updateMany({
				where: {
					...where,
					id: organizations[0]!.id,
					approvalAcknowledgedAt: null,
				},
				data: { approvalAcknowledgedAt: new Date() },
			});

			const confirmed = await tx.organization.findFirst({
				where: {
					...where,
					approvalAcknowledgedAt: { not: null },
				},
				select: { id: true },
			});

			if (!confirmed)
				throw new ForbiddenException('Approval acknowledgment is unavailable');
		});
	}

	// A row survives until every token signed for this session has expired.
	async revoke(token?: string) {
		if (!token) return;
		let claims: { sid?: string; exp: number };
		try {
			claims = await this.jwtService.verifyAsync(token, { algorithms: ['HS256'], ignoreExpiration: true });
		} catch { return; }
		if (!claims.sid) return;
		await this.prisma.sessionRotation.upsert({
			where: { id: claims.sid },
			create: { id: claims.sid, generation: -1, expiresAt: new Date(claims.exp * 1000) },
			update: { generation: -1 },
		});
	}

	async extend(user: AuthenticatedUser, ttl: number) {
		if (!user.rotation || !user.sessionExpiresAt || user.rotation.generation >= 10) {
			throw new ForbiddenException();
		}
		const { sid, generation, sessionVersion } = user.rotation;
		const now = Date.now();
		if (now >= user.sessionExpiresAt) throw new UnauthorizedException();
		const exp = Math.floor(now / 1000) + ttl;
		const token = await this.jwtService.signAsync(
			{ iat: Math.floor(now / 1000), sub: user.id, sid, generation: generation + 1, sessionVersion },
			{ expiresIn: ttl },
		);
		// Serialize against simultaneous renewal and logout, including the first rotation.
		await this.prisma.$transaction(async tx => {
			if (generation === 0) {
				await tx.sessionRotation.createMany({
					data: [{ id: sid, generation, expiresAt: new Date(user.sessionExpiresAt!) }],
					skipDuplicates: true,
				});
			}
			const changed = await tx.sessionRotation.updateMany({
				where: { id: sid, generation, expiresAt: { gt: new Date() } },
				data: { generation: generation + 1, expiresAt: new Date(exp * 1000) },
			});
			if (!changed.count || Date.now() >= user.sessionExpiresAt!) throw new UnauthorizedException();
		});
		return token;
	}

	async login(email: string, password: string)
	{
		const { sessionVersion, ...user } = await this.validateCredentials(email, password);

		await this.prisma.sessionRotation.deleteMany({ where: { expiresAt: { lte: new Date() } } });
		const token = await this.jwtService.signAsync({
			sub: String(user.id), sid: randomUUID(),
			sessionVersion,
		});

		return {
			accessToken: token,
			user,
		};
	}
}