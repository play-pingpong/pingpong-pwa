const LISTS = ['collections', 'environments', 'history', 'workspaces'];
const VALUES = /^(activeWorkspace|activeEnvironment(_.+)?|appSettings|themeMode|defaultCollectionLoaded|variablesConverted)$/;

const CREDENTIAL_HEADER = /^(authorization|proxy-authorization|(set-)?cookie|(x-)?api[-_]?key|(x-)?(auth|access|session|csrf|xsrf)[-_]?(token|key|id)?|token|bearer|secret.*|session.*)$/i;
const CREDENTIAL = /^(password|token|value|clientSecret)$/;

export const isCredentialHeader = (name: string): boolean => CREDENTIAL_HEADER.test(name);

/** Text that only names variables, such as "Bearer {{token}}", gives nothing away */
const isOnlyVariables = (text: unknown): boolean => typeof text === 'string' && /^(\s*(bearer|basic|token)\s+)?(\{\{[\w.-]+\}\}\s*)+$/i.test(text);

/** Replaces every credential and secret value in something that is stored */
export function mapCredentials(value: any, replace: (text: unknown) => unknown, key = ''): any {
  if (Array.isArray(value)) return value.map((item) => mapCredentials(item, replace));
  if (!value || typeof value !== 'object') return value;
  const change = (keep: (name: string, item: any) => any) => Object.fromEntries(Object.entries(value).map(([name, item]) => [name, keep(name, item)]));
  const hide = (text: unknown) => (isOnlyVariables(text) ? text : replace(text));
  if (key === 'headers') return change((name, item) => (CREDENTIAL_HEADER.test(name) ? hide(item) : item));
  // OAuth 2.0 has its client's secret one level deeper
  if (key === 'auth' || key === 'credentials' || key === 'resourceOwner') return change((name, item) => (CREDENTIAL.test(name) ? hide(item) : item && typeof item === 'object' ? mapCredentials(item, replace, name) : item));
  if (value.isSecret || (typeof value.name === 'string' && 'value' in value && CREDENTIAL_HEADER.test(value.name))) return { ...value, value: hide(value.value) };
  return change((name, item) => mapCredentials(item, replace, name));
}
export const withoutCredentials = (value: any): any => mapCredentials(value, () => '');

/** What can be saved to a file: everything stored, without credentials. The history isn't in it, because nobody can tell which part of a response is a token. */
export const toBackup = (stored: Record<string, any>): Record<string, any> =>
  withoutCredentials(Object.fromEntries(Object.entries(stored).filter(([key]) => key !== 'history' && (LISTS.includes(key) || VALUES.test(key)))));

/**
 * Checks a backup before it replaces anything. Leaves out what doesn't belong in one, like the passphrase of older ones.
 * Older ones can have a history. `current` is the one on this device: what is encrypted there is in no backup, so it stays.
 */
export function fromBackup(data: any, current: any[] = []): Record<string, any> {
  const known: Record<string, any> = Object.fromEntries(Object.entries(data && !Array.isArray(data) ? data : {}).filter(([key]) => LISTS.includes(key) || VALUES.test(key)));
  const isListOf = (key: string, isValid: (item: any) => boolean) => known[key] === undefined || (Array.isArray(known[key]) && known[key].every((item: any) => item && isValid(item)));
  const isValid =
    LISTS.some((key) => known[key]) &&
    isListOf('collections', ({ id, name }) => !!id && !!name) &&
    isListOf('environments', ({ name, variables }) => !!name && Array.isArray(variables)) &&
    isListOf('history', ({ id, request }) => !!id && !!request) &&
    isListOf('workspaces', ({ id, name }) => !!id && !!name);
  if (!isValid) throw new Error('it isn\'t an export of PingPong\'s data');
  const kept = current.filter(({ id, encrypted }) => encrypted && !known.history?.some((item: any) => item.id === id));
  if (known.history && kept.length) known.history = [...known.history, ...kept].sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
  // Backups of older versions can still have the older way to write variables
  return { variablesConverted: false, ...known };
}
