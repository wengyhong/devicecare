// Private bytes stay in memory only. Entries are scoped by the owning auth session.
export class PhotoCache {
  private readonly entries = new Map<string, Blob>();
  private readonly pending = new Map<
    string,
    { controller: AbortController; promise: Promise<Blob> }
  >();
  private bytes = 0;

  constructor(private readonly maxBytes = 32 * 1024 * 1024) {}

  async load(key: string, signedUrl: string): Promise<Blob> {
    const cached = this.entries.get(key);
    if (cached) {
      this.entries.delete(key);
      this.entries.set(key, cached);
      return cached;
    }
    const pending = this.pending.get(key);
    if (pending) return pending.promise;

    const controller = new AbortController();
    const promise = (async () => {
      const response = await fetch(signedUrl, {
        signal: controller.signal,
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Photo download failed');
      const blob = await response.blob();
      if (
        controller.signal.aborted ||
        blob.size > 5 * 1024 * 1024 ||
        !['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)
      )
        throw new Error('Invalid photo download');
      while (this.bytes + blob.size > this.maxBytes && this.entries.size) {
        const oldest = this.entries.keys().next().value!;
        this.delete(oldest);
      }
      if (blob.size <= this.maxBytes) {
        this.entries.set(key, blob);
        this.bytes += blob.size;
      }
      return blob;
    })();
    this.pending.set(key, { controller, promise });
    try {
      return await promise;
    } finally {
      if (this.pending.get(key)?.promise === promise) this.pending.delete(key);
    }
  }

  delete(key: string) {
    const blob = this.entries.get(key);
    if (blob) this.bytes -= blob.size;
    this.entries.delete(key);
    this.pending.get(key)?.controller.abort();
    this.pending.delete(key);
  }

  clear() {
    for (const { controller } of this.pending.values()) controller.abort();
    this.pending.clear();
    this.entries.clear();
    this.bytes = 0;
  }
}
