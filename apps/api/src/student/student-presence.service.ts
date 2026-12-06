import { Injectable } from '@nestjs/common';

export const disconnectGraceMs = 6_000;
type Presence = { connections: number; expiresAt: number };

@Injectable()
export class StudentPresenceService {
  private readonly students = new Map<string, Presence>();

  connect(id: string) {
    const state = this.students.get(id) ?? { connections: 0, expiresAt: 0 };
    state.connections++;
    this.students.set(id, state);
    let connected = true;
    return () => {
      if (!connected) return;
      connected = false;
      state.connections--;
      if (state.connections > 0) return;
      const expiresAt = Date.now() + disconnectGraceMs;
      state.expiresAt = expiresAt;
      const timer = setTimeout(() => {
        if (state.connections === 0 && state.expiresAt === expiresAt)
          this.students.delete(id);
      }, disconnectGraceMs);
      timer.unref();
    };
  }

  isOnline(id: string) {
    const state = this.students.get(id);
    return Boolean(
      state && (state.connections > 0 || state.expiresAt > Date.now()),
    );
  }
}
