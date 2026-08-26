import { Logger } from '@nestjs/common';

/**
 * TR-3.2.1 — these are registries, not switch statements.
 *
 * The difference is the whole point: adding an entry requires no edit to any
 * existing file other than the contributing module's own registration. A
 * `switch` on voucher kind would put every new document type into a file owned
 * by someone else, and that file grows until nobody dares touch it.
 */
export interface RegistryEntry {
  readonly id: string;
  /** Owning module, so entries vanish when the module is disabled (TR-3.1.5). */
  readonly module: string;
}

export class Registry<T extends RegistryEntry> {
  private readonly entries = new Map<string, T>();
  private readonly logger: Logger;
  private frozen = false;

  constructor(private readonly name: string) {
    this.logger = new Logger(`${name}Registry`);
  }

  register(entry: T): void {
    if (this.frozen) {
      throw new Error(
        `${this.name} registry is frozen. Registration happens at boot, not at request time — ` +
          `a registry that changes under load is a source of behaviour that cannot be reproduced.`,
      );
    }
    if (this.entries.has(entry.id)) {
      const existing = this.entries.get(entry.id)!;
      throw new Error(
        `${this.name} "${entry.id}" is already registered by module "${existing.module}"; ` +
          `"${entry.module}" tried to register it again.`,
      );
    }
    this.entries.set(entry.id, entry);
  }

  /** Used by MOD-2/MOD-3: add a synthetic entry at runtime, then remove it. */
  registerTransient(entry: T): () => void {
    const wasFrozen = this.frozen;
    this.frozen = false;
    this.register(entry);
    this.frozen = wasFrozen;
    return () => this.entries.delete(entry.id);
  }

  get(id: string): T | undefined {
    return this.entries.get(id);
  }

  require(id: string): T {
    const entry = this.entries.get(id);
    if (!entry) {
      throw new Error(
        `No ${this.name} registered for "${id}". Known: ${[...this.entries.keys()].join(', ') || '(none)'}`,
      );
    }
    return entry;
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  all(): readonly T[] {
    return [...this.entries.values()];
  }

  byModule(module: string): readonly T[] {
    return this.all().filter((e) => e.module === module);
  }

  /** Drops everything a disabled module contributed. */
  removeModule(module: string): void {
    for (const [id, entry] of this.entries) {
      if (entry.module === module) this.entries.delete(id);
    }
  }

  freeze(): void {
    this.frozen = true;
    this.logger.log(`${this.entries.size} entr${this.entries.size === 1 ? 'y' : 'ies'} registered`);
  }

  get size(): number {
    return this.entries.size;
  }
}
