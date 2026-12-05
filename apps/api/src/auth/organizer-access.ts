import type {
  UserRole,
  UserStatus,
  VerificationStatus,
} from '../generated/prisma/enums.js';

export function isApprovedOrganizer(user: {
  role: UserRole;
  status: UserStatus;
  ownedOrganizations: { verificationStatus: VerificationStatus }[];
}) {
  return (
    user.role === 'ORGANIZER' &&
    user.status === 'ACTIVE' &&
    user.ownedOrganizations.length === 1 &&
    user.ownedOrganizations[0].verificationStatus === 'APPROVED'
  );
}
