import type { ExecutionContext } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ApiKeyGuard } from './api-key.guard.js';

describe('ApiKeyGuard', () => {
  function setup() {
    const findUnique = vi.fn().mockResolvedValueOnce({
      id: 'key-id',
      organizerId: 'organizer-id',
      organizer: {
        role: 'ORGANIZER',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        ownedOrganizations: [{ verificationStatus: 'APPROVED' }],
      },
    });
    const execute = vi.fn().mockResolvedValue(0);
    const db = { organizerApiKey: { findUnique }, $executeRaw: execute };
    const setHeader = vi.fn();
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ headers: { 'x-api-key': 'a'.repeat(43) } }),
        getResponse: () => ({ setHeader }),
      }),
    } as unknown as ExecutionContext;

    return { guard: new ApiKeyGuard(db as unknown as PrismaService), context, findUnique, execute, setHeader };
  }

  it('returns 401 if the key is revoked before quota can be counted', async () => {
    const { guard, context, findUnique, execute, setHeader } = setup();
    findUnique.mockResolvedValueOnce(null);

    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 401 });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(findUnique).toHaveBeenLastCalledWith({
      where: { id: 'key-id', revokedAt: null },
      select: { id: true },
    });
    expect(setHeader).not.toHaveBeenCalledWith('Retry-After', expect.anything());
  });

  it('returns 429 with Retry-After if an active key has exhausted its quota', async () => {
    const { guard, context, findUnique, setHeader } = setup();
    findUnique.mockResolvedValueOnce({ id: 'key-id' });

    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 429 });
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '60');
  });
});
