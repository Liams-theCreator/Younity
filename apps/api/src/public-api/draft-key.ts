import { createHash, randomBytes } from 'node:crypto';
import { isApprovedOrganizer } from '../auth/organizer-access.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';

export const organizerAccess = {
  role: true,
  status: true,
  emailVerifiedAt: true,
  ownedOrganizations: { select: { verificationStatus: true } },
} satisfies Prisma.UserSelect;

type OrganizerAccess = Prisma.UserGetPayload<{
  select: typeof organizerAccess;
}>;

export function canManageDrafts(user: OrganizerAccess) {
  return user.emailVerifiedAt !== null && isApprovedOrganizer(user);
}

export function hashDraftKey(secret: string) {
  return createHash('sha256').update(secret).digest('hex');
}

export async function issueDraftKey(db: PrismaClient, organizerId: string) {
  const user = await db.user.findUnique({
    where: { id: organizerId },
    select: organizerAccess,
  });
  if (!user || !canManageDrafts(user)) return null;

  const secret = randomBytes(32).toString('base64url');
  const { id } = await db.organizerApiKey.create({
    data: { organizerId, keyHash: hashDraftKey(secret) },
    select: { id: true },
  });
  return { id, secret };
}

export async function revokeDraftKey(db: PrismaClient, id: string, organizerId?: string) {
  const { count } = await db.organizerApiKey.updateMany({
    where: { id, organizerId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return count === 1;
}
