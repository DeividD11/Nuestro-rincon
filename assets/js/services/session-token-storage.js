/**
 * Único adaptador para el refresh token del navegador. No persiste access tokens.
 * sessionStorage mantiene la restauración dentro de la pestaña y se limpia al
 * cerrar sesión; si el navegador lo bloquea, la sesión funciona solo en memoria.
 */
export class SessionTokenStorage {
  constructor(key, storageProvider = () => globalThis.sessionStorage) {
    this.key = String(key || '');
    this.storageProvider = storageProvider;
    this.available = Boolean(this.key);
  }

  read() {
    try {
      const value = this.storageProvider()?.getItem(this.key) || null;
      this.available = Boolean(this.key);
      return value;
    } catch {
      this.available = false;
      return null;
    }
  }

  write(value) {
    try {
      const storage = this.storageProvider();
      if (!storage) { this.available = false; return false; }
      if (value) storage.setItem(this.key, String(value));
      else storage.removeItem(this.key);
      this.available = true;
      return true;
    } catch {
      this.available = false;
      return false;
    }
  }

  clear() { return this.write(null); }
}
