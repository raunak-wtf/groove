// Short-lived, process-local like Groove's chat presence. No room codes or history.
export class GamePresence {
  private entries = new Map<string, { session: string; game: string; until: number }>();

  update(user: string, session: string, game: string | null, now = Date.now()) {
    if (game === null) {
      if (this.entries.get(user)?.session === session) this.entries.delete(user);
      return;
    }
    for (const [id, entry] of this.entries) if (entry.until <= now) this.entries.delete(id);
    this.entries.set(user, { session, game, until: now + 75_000 });
  }

  get(user: string, now = Date.now()) {
    const entry = this.entries.get(user);
    return entry && entry.until > now ? entry.game : null;
  }
}
