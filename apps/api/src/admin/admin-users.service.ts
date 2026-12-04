import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  AdminUserNamesDto,
  AdminUserRoleDto,
  AdminUsersQuery,
} from './dto/admin-user.dto.js';

const publicAccount = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  role: true,
  status: true,
  emailVerifiedAt: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

const pageSize = 20;

@Injectable()
export class AdminUsersService {
  constructor(private readonly prisma: PrismaService) {}

  async list({ q, page }: AdminUsersQuery) {
    // Escape LIKE wildcards so search matches the literal input.
    const terms = q.trim().split(/\s+/).filter(Boolean);
    const filters = terms.map((term) => {
      const contains = {
        contains: term.replace(/[\\%_]/g, '\\$&'),
        mode: 'insensitive' as const,
      };
      return {
        OR: [
          { firstName: contains },
          { lastName: contains },
          { email: contains },
        ],
      };
    });
    const accounts = await this.prisma.user.findMany({
      where: { AND: filters },
      select: publicAccount,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize + 1,
    });
    return {
      items: accounts.slice(0, pageSize),
      page,
      hasNextPage: accounts.length > pageSize && page < 10000,
    };
  }

  async get(id: string) {
    const account = await this.prisma.user.findUnique({
      where: { id },
      select: publicAccount,
    });
    if (!account) throw new NotFoundException('Account not found.');
    return account;
  }

  async edit(id: string, names: AdminUserNamesDto) {
    try {
      return await this.prisma.user.update({
        where: { id },
        data: names,
        select: publicAccount,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Account not found.');
      }
      throw error;
    }
  }

  async changeRole(id: string, { role }: AdminUserRoleDto) {
    return this.transaction(async (tx) => {
      const account = await tx.user.findUnique({
        where: { id },
        select: {
          ...publicAccount,
          ownedOrganizations: { select: { verificationStatus: true }, take: 2 },
        },
      });
      if (!account) throw new NotFoundException('Account not found.');
      if (account.role === 'ADMIN')
        throw new ConflictException(
          'Administrator roles cannot be changed here.',
        );
      if (account.status === 'SUSPENDED' || !account.emailVerifiedAt) {
        throw new ConflictException(
          'Role changes require a verified account that is not suspended.',
        );
      }
      if (account.role === role)
        return tx.user.findUniqueOrThrow({
          where: { id },
          select: publicAccount,
        });

      const organization = account.ownedOrganizations.at(0);
      if (role === 'ORGANIZER' && account.ownedOrganizations.length > 1) {
        throw new ConflictException(
          'Resolve the account’s organization ownership before changing its role.',
        );
      }
      return tx.user.update({
        where: { id },
        data: {
          role,
          status:
            role === 'STUDENT' ||
            organization?.verificationStatus === 'APPROVED'
              ? 'ACTIVE'
              : 'PENDING',
          ...(role === 'STUDENT' && {
            studentProfile: { upsert: { create: {}, update: {} } },
          }),
          ...(role === 'ORGANIZER' &&
            !organization && {
              // The existing organizer onboarding collects official details before submission.
              ownedOrganizations: {
                create: {
                  orgName: 'Organization application',
                  type: 'COMMUNITY',
                  representativeFullName: `${account.firstName} ${account.lastName}`,
                  academicPosition: '',
                  phoneNumber: '',
                  verificationStatus: 'PENDING',
                },
              },
            }),
        },
        select: publicAccount,
      });
    });
  }

  async deactivate(id: string) {
    return this.transaction(async (tx) => {
      const account = await tx.user.findUnique({
        where: { id },
        select: publicAccount,
      });
      if (!account) throw new NotFoundException('Account not found.');
      if (account.role === 'ADMIN') {
        throw new ConflictException(
          'Administrator accounts cannot be deactivated here.',
        );
      }
      if (account.status === 'SUSPENDED') return account;
      return tx.user.update({
        where: { id },
        data: { status: 'SUSPENDED' },
        select: publicAccount,
      });
    });
  }

  async reactivate(id: string) {
    return this.transaction(async (tx) => {
      const account = await tx.user.findUnique({
        where: { id },
        select: {
          ...publicAccount,
          ownedOrganizations: { select: { verificationStatus: true }, take: 2 },
        },
      });
      if (!account) throw new NotFoundException('Account not found.');
      if (account.role === 'ADMIN' || account.status !== 'SUSPENDED') {
        throw new ConflictException(
          'Only suspended student or organizer accounts can be reactivated.',
        );
      }
      if (
        account.role === 'ORGANIZER' &&
        account.ownedOrganizations.length !== 1
      ) {
        throw new ConflictException(
          'Resolve the account’s organization ownership before reactivating it.',
        );
      }
      const approved =
        account.ownedOrganizations.at(0)?.verificationStatus === 'APPROVED';
      return tx.user.update({
        where: { id },
        data: {
          status: account.role === 'STUDENT' || approved ? 'ACTIVE' : 'PENDING',
        },
        select: publicAccount,
      });
    });
  }

  async remove(id: string) {
    try {
      await this.transaction(async (tx) => {
        const account = await tx.user.findUnique({
          where: { id },
          select: { role: true },
        });
        if (!account) throw new NotFoundException('Account not found.');
        if (account.role === 'ADMIN')
          throw new ConflictException(
            'Administrator accounts cannot be deleted here.',
          );

        await tx.emailVerificationToken.deleteMany({ where: { userId: id } });
        await tx.studentInterest.deleteMany({ where: { studentId: id } });
        await tx.studentProfile.deleteMany({ where: { userId: id } });
        await tx.organizationFollow.deleteMany({ where: { followerId: id } });
        // A promotion creates a pending organization before an application exists.
        // Remove that empty record without dropping submitted or verified history.
        await tx.organization.deleteMany({
          where: {
            ownerId: id,
            verificationStatus: 'PENDING',
            applications: { none: {} },
            proof: { is: null },
            proofUrl: null,
            verifiedAt: null,
            verifiedById: null,
          },
        });
        // The schema cascades only the unsubmitted organizer draft and its proof.
        // Historical foreign keys reject the delete and roll the transaction back.
        await tx.user.delete({ where: { id } });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException(
          'This account has linked organization, event, booking, notification, or audit records and cannot be deleted.',
        );
      }
      throw error;
    }
  }

  private async transaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(operation, {
        isolationLevel: 'Serializable',
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2025', 'P2034'].includes(error.code)
      ) {
        throw new ConflictException(
          'The account changed during this action. Reload and try again.',
        );
      }
      throw error;
    }
  }
}
