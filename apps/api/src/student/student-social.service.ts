import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationDeliveryService } from '../notifications/notification-delivery.service.js';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { eligibleStudent } from './student-profile.service.js';

export const avatarLimit = 2 * 1024 * 1024;
const mediaTypes = [
  { type: 'image/png', signature: [137, 80, 78, 71, 13, 10, 26, 10] },
  { type: 'image/jpeg', signature: [255, 216, 255] },
];

type AvatarUpload = { buffer: Buffer; mimetype: string };
const person = {
  id: true,
  firstName: true,
  lastName: true,
  studentAvatar: { select: { version: true } },
} satisfies Prisma.UserSelect;

function publicPerson(user: Prisma.UserGetPayload<{ select: typeof person }>) {
  return {
    id: user.id,
    name: `${user.firstName} ${user.lastName}`,
    avatarUrl: user.studentAvatar
      ? `/api/student/social/avatar/${user.id}?v=${user.studentAvatar.version}`
      : null,
  };
}

function pair(first: string, second: string) {
  return first < second
    ? { firstId: first, secondId: second }
    : { firstId: second, secondId: first };
}

@Injectable()
export class StudentSocialService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly delivery: NotificationDeliveryService,
  ) {}

  async requireStudent(id: string) {
    const accessible = await this.prisma.user.findFirst({
      where: { id, ...eligibleStudent },
      select: { id: true },
    });
    if (!accessible)
      throw new ForbiddenException(
        'An active, email-verified student account is required.',
      );
  }

  async avatar(id: string) {
    const student = await this.prisma.user.findFirst({
      where: { id, ...eligibleStudent },
      select: person,
    });
    if (!student)
      throw new ForbiddenException(
        'An active, email-verified student account is required.',
      );
    return { avatarUrl: publicPerson(student).avatarUrl };
  }

  async saveAvatar(id: string, file?: AvatarUpload) {
    const format = mediaTypes.find(({ type }) => type === file?.mimetype);
    if (
      !file ||
      !format ||
      file.buffer.length <= format.signature.length ||
      file.buffer.length > avatarLimit ||
      !format.signature.every((value, index) => file.buffer[index] === value)
    ) {
      throw new BadRequestException(
        'Choose a valid PNG or JPEG avatar up to 2 MB.',
      );
    }
    const data = {
      data: new Uint8Array(file.buffer),
      mediaType: format.type,
      version: randomUUID(),
    };
    // Nested upsert changes the only owned reference and its data atomically.
    const user = await this.prisma.user.update({
      where: { id, ...eligibleStudent },
      data: { studentAvatar: { upsert: { create: data, update: data } } },
      select: person,
    });
    return { avatarUrl: publicPerson(user).avatarUrl };
  }

  async removeAvatar(id: string) {
    await this.prisma.studentAvatar.deleteMany({
      where: { userId: id, user: eligibleStudent },
    });
    return { avatarUrl: null };
  }

  async readAvatar(viewerId: string, id: string) {
    const record = await this.prisma.studentAvatar.findFirst({
      where: {
        userId: id,
        user: eligibleStudent,
        ...(viewerId === id
          ? {}
          : {
              user: {
                ...eligibleStudent,
                OR: [
                  {
                    studentFriendsFirst: {
                      some: { secondId: viewerId, acceptedAt: { not: null } },
                    },
                  },
                  {
                    studentFriendsSecond: {
                      some: { firstId: viewerId, acceptedAt: { not: null } },
                    },
                  },
                ],
              },
            }),
      },
      select: { data: true, mediaType: true },
    });
    if (!record) throw new NotFoundException('Avatar not found.');
    return new StreamableFile(record.data, { type: record.mediaType });
  }

  async search(id: string, query: string) {
    const terms = query.trim().split(/\s+/).filter(Boolean);
    if (query.trim().length < 2) return [];
    const users = await this.prisma.user.findMany({
      where: {
        ...eligibleStudent,
        id: { not: id },
        AND: terms.map((term) => {
          const contains = {
            contains: term.replace(/[\\%_]/g, '\\$&'),
            mode: 'insensitive' as const,
          };
          return { OR: [{ firstName: contains }, { lastName: contains }] };
        }),
      },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
      take: 20,
    });
    return users.map((user) => ({
      id: user.id,
      name: `${user.firstName} ${user.lastName}`,
    }));
  }

  async list(id: string) {
    const rows = await this.prisma.studentFriendship.findMany({
      where: {
        OR: [{ firstId: id }, { secondId: id }],
        first: eligibleStudent,
        second: eligibleStudent,
      },
      include: { first: { select: person }, second: { select: person } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return rows.map((row) => {
      const friend = publicPerson(row.firstId === id ? row.second : row.first);
      return {
        requestId: row.id,
        state: row.acceptedAt
          ? 'friend'
          : row.sentById === id
            ? 'outgoing'
            : 'incoming',
        person: {
          ...friend,
          avatarUrl: row.acceptedAt ? friend.avatarUrl : null,
        },
      };
    });
  }

  async send(sender: string, rawRecipient: string) {
    const recipient = rawRecipient.toLowerCase();
    if (sender === recipient)
      throw new BadRequestException(
        'You cannot send yourself a friend request.',
      );
    const available = await this.prisma.user.findFirst({
      where: { id: recipient, ...eligibleStudent },
      select: { id: true },
    });
    if (!available) throw new NotFoundException('Student not found.');
    try {
      const { friendship, notification } = await this.prisma.$transaction(async (tx) => {
        const friendship = await tx.studentFriendship.create({
          data: { ...pair(sender, recipient), sentById: sender },
          select: { id: true },
        });
        const requester = await tx.user.findUniqueOrThrow({
          where: { id: sender },
          select: { firstName: true, lastName: true },
        });
        const name = [requester.firstName, requester.lastName].join(' ').trim();
        const notification = await this.notifications.create({
          userId: recipient,
          type: 'FRIEND_REQUEST',
          title: 'New friend request',
          message: `${name} sent you a friend request. Open Friends to respond.`,
        }, tx);
        return { friendship, notification };
      });
      this.delivery.publish([{ userId: recipient, notificationId: notification.id }]);
      return friendship;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'A friend request or friendship already exists for this student.',
        );
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new NotFoundException('Student not found.');
      }
      throw error;
    }
  }

  async accept(recipient: string, requestId: string) {
    const delivery = await this.prisma.$transaction(async (tx) => {
      const [accepted] = await tx.studentFriendship.updateManyAndReturn({
        where: {
          id: requestId,
          OR: [{ firstId: recipient }, { secondId: recipient }],
          sentById: { not: recipient },
          acceptedAt: null,
          first: eligibleStudent,
          second: eligibleStudent,
        },
        select: { sentById: true },
        data: { acceptedAt: new Date() },
      });
      if (!accepted) {
        throw new NotFoundException('An incoming friend request could not be found.');
      }
      const user = await tx.user.findUniqueOrThrow({
        where: { id: recipient },
        select: { firstName: true, lastName: true },
      });
      const notification = await this.notifications.create({
        userId: accepted.sentById,
        type: 'FRIEND_REQUEST_ACCEPTED',
        title: 'Friend request accepted',
        message: `${user.firstName} ${user.lastName} accepted your friend request.`,
      }, tx);
      return { userId: accepted.sentById, notificationId: notification.id };
    });
    this.delivery.publish([delivery]);
  }
}
