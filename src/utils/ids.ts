export function uuid(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10).join('')}`;
}

/** Payload estable del QR propio: no contiene precio ni existencia. */
export function buildOwnQr(businessId: string, productId: string): string {
  return `INV360|${businessId}|${productId}`;
}

export function parseOwnQr(payload: string): { businessId: string; productId: string } | null {
  const parts = payload.trim().split('|');
  if (parts.length !== 3 || parts[0] !== 'INV360' || !parts[1] || !parts[2]) return null;
  return { businessId: parts[1], productId: parts[2] };
}
