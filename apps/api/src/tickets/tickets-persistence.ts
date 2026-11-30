import { randomUUID } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client.js';

export const attendanceSelect = {
  id: true,
  bookingId: true,
  checkedInAt: true,
} satisfies Prisma.AttendanceSelect;

type Attendance = Prisma.AttendanceGetPayload<{
  select: typeof attendanceSelect;
}>;

export async function recordAttendance(
  tx: Prisma.TransactionClient,
  bookingId: string,
  checkedInById: string,
) {
  const [inserted] = await tx.$queryRaw<Attendance[]>`
    INSERT INTO attendances (id, booking_id, checked_in_by_id)
    VALUES (${randomUUID()}::uuid, ${bookingId}::uuid, ${checkedInById}::uuid)
    ON CONFLICT (booking_id) DO NOTHING
    RETURNING id, booking_id AS "bookingId", checked_in_at AS "checkedInAt"
  `;
  if (inserted) return { result: 'CHECKED_IN' as const, attendance: inserted };

  // A new statement at READ COMMITTED sees the committed winning row.
  const existing = await tx.attendance.findUniqueOrThrow({
    where: { bookingId },
    select: attendanceSelect,
  });
  return { result: 'ALREADY_CHECKED_IN' as const, attendance: existing };
}
