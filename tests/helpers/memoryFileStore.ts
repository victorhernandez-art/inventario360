import type { FileStore } from '../../src/services/files/types';

export class MemoryFileStore implements FileStore {
  files = new Map<string, Uint8Array>();

  async write(path: string, bytes: Uint8Array) {
    this.files.set(path, new Uint8Array(bytes));
  }

  async read(path: string) {
    const f = this.files.get(path);
    if (!f) throw new Error(`No existe ${path}`);
    return f;
  }

  async exists(path: string) {
    return this.files.has(path);
  }

  async remove(path: string) {
    this.files.delete(path);
  }

  async list(dir: string) {
    return [...this.files.keys()].filter((k) => k.startsWith(`${dir}/`));
  }
}
