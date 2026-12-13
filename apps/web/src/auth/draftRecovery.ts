import type { EventValues } from '../events/model'

const retentionMs = 15 * 60_000

type Edit = {
  owner: string | number
  event?: string
  version?: string
  values: EventValues
  uncertain: boolean
}

// Owned by a single AuthProvider. Never serialize event data into history or storage.
export class DraftRecovery {
  private active?: Edit
  private pending?: Edit
  private deadline = 0
  private timeout?: ReturnType<typeof setTimeout>

  track(edit: Edit) {
    this.active = edit
    return () => { if (this.active === edit) this.active = undefined }
  }

  expire() {
    if (!this.active) return
    this.deadline = Date.now() + retentionMs
    this.pending = this.active
    this.active = undefined
    clearTimeout(this.timeout)
    this.timeout = setTimeout(() => { this.pending = undefined }, retentionMs)
  }

  clear() {
    clearTimeout(this.timeout)
    this.deadline = 0
    this.pending = this.active = undefined
  }

  restrictTo(owner: Edit['owner']) {
    if (this.pending && this.pending.owner !== owner) this.clear()
    if (this.active && this.active.owner !== owner) this.active = undefined
  }

  read(owner: Edit['owner']) {
    return Date.now() < this.deadline && this.pending?.owner === owner ? this.pending : undefined
  }
}
