/** Almacenamiento de archivos de la app (fotografías, logotipos, respaldos). Las rutas son relativas. */
export interface FileStore {
  write(path: string, bytes: Uint8Array): Promise<void>;
  read(path: string): Promise<Uint8Array>;
  exists(path: string): Promise<boolean>;
  remove(path: string): Promise<void>;
  /** Lista recursivamente los archivos bajo un directorio. */
  list(dir: string): Promise<string[]>;
}
