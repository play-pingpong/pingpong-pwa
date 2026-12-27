import { mapCredentials } from './backup';
import { decryptData, encryptData } from './encryption';

// With a passphrase, secret values, tokens and passwords are stored encrypted, each in its own place. While it isn't
// entered they stay that way in memory too, so nothing is lost when something around them is saved.

/** Where they are */
export const WITH_SECRETS = ['collections', 'environments', 'oauthTokens'];
const MARK = 'pingpong-sealed-';
export const LOCKED = 'It needs a secret value that is locked. Enter your passphrase to unlock it.';

/** The passphrase that was entered, and what is stored to recognize it */
export interface Entered { passphrase: string; check: string }
let entered: Entered | null = null;
export const enter = (next: Entered | null): Entered | null => {
  const before = entered;
  entered = next;
  return before;
};

type Change = (text: unknown) => unknown;
const mapSecrets = (name: string, value: any, change: Change): any =>
  name !== 'oauthTokens' ? mapCredentials(value, change) : Object.fromEntries(Object.entries<any>(value).map(([key, token]) =>
    [key, { ...token, ...Object.fromEntries(['access', 'id', 'refresh'].filter((part) => token[part]).map((part) => [part, change(token[part])])) }]));

/** Replaces the texts that `isWanted` picks. They are collected first, because encrypting can't be waited for in between. */
async function replace(name: string, value: any, isWanted: (text: string) => boolean, convert: (text: string) => Promise<string>): Promise<any> {
  if (!value || !WITH_SECRETS.includes(name)) return value;
  const texts = new Set<string>();
  mapSecrets(name, value, (text) => (typeof text === 'string' && text && isWanted(text) && texts.add(text), text));
  if (!texts.size) return value;
  const converted = new Map(await Promise.all([...texts].map(async (text) => [text, await convert(text)] as const)));
  return mapSecrets(name, value, (text) => converted.get(text as string) ?? text);
}

/** `check` is the one stored now. When another page changed the passphrase, the one entered here can't be used any more. */
export const seal = (name: string, value: any, check: string | null | undefined): Promise<any> | any =>
  entered && entered.check === check ? replace(name, value, (text) => !text.startsWith(MARK), async (text) => MARK + await encryptData(text, entered!.passphrase)) : value;

export const unseal = (name: string, value: any): Promise<any> | any =>
  entered ? replace(name, value, (text) => text.startsWith(MARK), (text) => decryptData(text.slice(MARK.length), entered!.passphrase).catch(() => text)) : value;

/** Whether something that is about to be sent has a value in it that is still locked */
export function isLockedIn(url: string, headers: Record<string, string> = {}, body?: string | FormData): boolean {
  const texts = [url, ...Object.values(headers), ...(typeof body === 'string' ? [body] : body ? [...body.values()].filter((value) => typeof value === 'string') : [])];
  return texts.some((text) => {
    const [, basic] = /^basic ([\w+/=]+)$/i.exec(text) ?? [];
    return text.includes(MARK) || (!!basic && atob(basic).includes(MARK));
  });
}
