/**
 * Encrypts text with AES-256-GCM and a key made from the person's passphrase. The text says which salt it was made with,
 * so the passphrase is enough to read it.
 */

import { fromBase64, toBase64 } from './bytes';

const VERSION = 'v3';
// Makes each guess slow. As OWASP advises for PBKDF2 with SHA-256.
const ROUNDS = 600_000;
/** Before version 3, everyone had the same salt and fewer rounds */
const OLDER = { salt: new TextEncoder().encode('PingPong-History-Salt-v2'), rounds: 100_000 };

/** The salt of the passphrase in use. Everything shares it, because making a key takes a moment. */
let salt: Uint8Array<ArrayBuffer> | undefined;
const keys = new Map<string, Promise<CryptoKey>>();

function keyFrom(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const name = `${iterations} ${toBase64(salt)} ${passphrase}`;
  if (!keys.has(name)) {
    keys.set(name, crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']).then((base) =>
      crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])));
  }
  return keys.get(name)!;
}

export async function encryptData(data: string, passphrase: string): Promise<string> {
  salt ??= crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(passphrase, salt, ROUNDS), new TextEncoder().encode(data)));
  const combined = new Uint8Array(iv.length + encrypted.length);
  combined.set(iv);
  combined.set(encrypted, iv.length);
  return [VERSION, toBase64(salt), toBase64(combined)].join('.');
}

const saltOf = (text: string) => (text.startsWith(`${VERSION}.`) ? fromBase64(text.split('.')[1]) : undefined);

export async function decryptData(text: string, passphrase: string): Promise<string> {
  const own = saltOf(text);
  const key = await (own ? keyFrom(passphrase, own, ROUNDS) : keyFrom(passphrase, OLDER.salt, OLDER.rounds));
  const combined = fromBase64(text.split('.').pop()!);
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: combined.slice(0, 12) }, key, combined.slice(12)));
  } catch {
    throw new Error('Failed to decrypt data');
  }
}

const CHECK = 'PingPong';

/** What is stored to recognize a passphrase: text that only it can decrypt, so guessing is as slow as for the history itself */
export const passphraseCheck = (passphrase: string): Promise<string> => encryptData(CHECK, passphrase);

/** One of an older version, which was quicker to guess. It is replaced when the passphrase is entered. */
export const isOlderCheck = (check: string): boolean => !saltOf(check);

export async function verifyPassphrase(passphrase: string, check: string): Promise<boolean> {
  // The first ones were a plain SHA-256 of the passphrase
  if (/^[0-9a-f]{64}$/.test(check)) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(passphrase)));
    return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('') === check;
  }
  const isRight = await decryptData(check, passphrase).then((text) => text === CHECK, () => false);
  if (isRight) salt = saltOf(check);
  return isRight;
}
