import type { Collection, ProjectAssertion, ProjectPart, SavedRequest } from '@pingpong-js/core';
import { parse as parseYaml } from 'yaml';
import type { Auth } from './draft';
import { VALID_NAME, encodeForm } from './project';

/** JSON or YAML. Undefined when it is neither. */
export function parseOpenApi(text: string): unknown {
  for (const read of [JSON.parse, (source: string) => parseYaml(source, { logLevel: 'error' })]) {
    try {
      const data = read(text);
      if (data && typeof data === 'object') return data;
    } catch {
      // Try the next one
    }
  }
  return undefined;
}

const isObject = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);
/** Only what the file says itself, never what every object has, such as `constructor` */
const own = (object: unknown, key: string): any => (isObject(object) && Object.prototype.hasOwnProperty.call(object, key) ? object[key] : undefined);
const entriesOf = (value: unknown): [string, any][] => (isObject(value) ? Object.entries(value) : []);
const listOf = (value: unknown): any[] => (Array.isArray(value) ? value : []);

export const isOpenApi = (data: unknown): boolean => /^3\.\d/.test(word(own(data, 'openapi'))) || /^2(\.0)?$/.test(word(own(data, 'swagger')));

/** Text of a plain value. A list or object in its place could be anything, and `String` can fail on one. */
const word = (value: unknown): string => (value !== null && typeof value === 'object' ? '' : String(value));
/** `{{` in the file must not pull in a variable of this workspace, such as a password, and send it to the file's server */
const plain = (value: unknown, limit = 10_000): string => word(value).slice(0, limit).replace(/\{(?=\{)/g, '{ ');
const textOf = (value: unknown, limit?: number): string | undefined => (typeof value === 'string' && value.trim() ? value.slice(0, limit) : undefined);
const scalar = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  try {
    return plain(typeof value === 'object' ? JSON.stringify(value) : value);
  } catch {
    // It refers to itself, or is nested without end
    return '';
  }
};
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const isHeaderName = (name: string): boolean => HEADER_NAME.test(name) && !(name in Object.prototype);
/** A name that can be a variable, and can't be mistaken for part of every object */
const variableName = (name: string): string => {
  const valid = VALID_NAME.test(name) ? name : name.replace(/[^\w.-]+/g, '_') || 'value';
  return valid in Object.prototype ? `param_${valid}` : valid;
};

/** An http or https address without a name and password in it. Undefined for anything else. */
function webAddress(text: unknown, base?: string): string | undefined {
  if (typeof text !== 'string' || !text || text.includes('{{')) return undefined;
  try {
    const url = new URL(text, base || undefined);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const FORMATS: Record<string, string> = {
  'date-time': '2025-01-01T00:00:00Z', date: '2025-01-01', uuid: '00000000-0000-0000-0000-000000000000', email: 'user@example.com',
  uri: 'https://example.com', url: 'https://example.com', hostname: 'example.com', ipv4: '127.0.0.1', binary: '', byte: '',
};
// A file from a stranger can't fill the memory or keep the page busy
const MAX_REQUESTS = 2000;
const MAX_DEPTH = 10;
interface Budget { nodes: number; chars: number }

export function importOpenApi(data: any): { collection: Collection; leftOut: string[] } {
  const notes = new Set<string>();
  const tell = (note: string) => notes.size < 200 && notes.add(note.slice(0, 300));
  const doc = isObject(data) ? data : {};
  const isSwagger = own(doc, 'swagger') !== undefined;

  /** What a `$ref` points to in this file. Undefined when that is nowhere. */
  const resolve = (node: any): any => {
    // A `$ref` can point to another one, but not without end
    for (let hops = 0; hops < 20; hops++) {
      const ref = own(node, '$ref');
      if (typeof ref !== 'string') return node;
      if (!ref.startsWith('#/')) return void tell(`What another file describes: ${ref}`);
      let target: any = doc;
      for (const step of ref.slice(2).split('/')) {
        const key = step.replace(/~1/g, '/').replace(/~0/g, '~');
        target = Array.isArray(target) ? target[Number(key)] : own(target, key);
      }
      if (target === undefined) tell(`What ${ref} refers to, which is not in the file`);
      node = target;
    }
    return undefined;
  };

  const total: Budget = { nodes: 500_000, chars: 10_000_000 };
  const spend = (budgets: Budget[], chars = 0): boolean => budgets.every((budget) => (budget.chars -= chars) >= 0 && --budget.nodes >= 0);

  /** A copy of an example that ends, however the file is made */
  const copy = (value: unknown, budgets: Budget[], seen: Set<unknown>, depth = 0): any => {
    const text = typeof value === 'string' ? plain(value, 100_000) : undefined;
    if (!spend(budgets, text?.length ?? 8)) return void tell('Parts of very large example bodies');
    if (text !== undefined) return text;
    if (!value || typeof value !== 'object') return value;
    if (depth > MAX_DEPTH || seen.has(value)) return null;
    seen.add(value);
    const result = Array.isArray(value)
      ? value.slice(0, 100).map((item) => copy(item, budgets, seen, depth + 1))
      : Object.fromEntries(Object.entries(value).slice(0, 200).map(([key, item]) => [plain(key, 200), copy(item, budgets, seen, depth + 1)]));
    seen.delete(value);
    return result;
  };

  /** A value that fits a schema. Undefined for what is left out, such as a part that refers to itself. */
  const sample = (written: unknown, budgets: Budget[], seen = new Set<unknown>(), depth = 0): any => {
    if (!spend(budgets, 8)) return void tell('Parts of very large example bodies');
    const schema = resolve(written);
    if (!isObject(schema) || depth > MAX_DEPTH || seen.has(schema)) return undefined;
    for (const given of [own(schema, 'example'), listOf(own(schema, 'examples'))[0], own(schema, 'default'), own(schema, 'const'), listOf(own(schema, 'enum'))[0]]) {
      if (given !== undefined) return copy(given, budgets, new Set());
    }
    seen.add(schema);
    const next = (child: unknown) => sample(child, budgets, seen, depth + 1);
    const result = (() => {
      const parts = listOf(own(schema, 'allOf')).slice(0, 50);
      const either = listOf(own(schema, 'oneOf') ?? own(schema, 'anyOf'))[0];
      const properties = entriesOf(own(schema, 'properties')).slice(0, 200);
      const type = [own(schema, 'type')].flat().find((name) => name !== 'null') ?? (properties.length ? 'object' : own(schema, 'items') ? 'array' : undefined);
      const fields = properties.flatMap(([name, child]) => {
        if (own(resolve(child), 'readOnly') === true) return [];
        const value = next(child);
        return value === undefined ? [] : [[plain(name, 200), value] as const];
      });
      if (parts.length || either !== undefined) {
        const values = [...parts, ...(either === undefined ? [] : [either])].map(next).filter((value) => value !== undefined);
        const merged = values.filter(isObject);
        return merged.length || fields.length ? Object.fromEntries([...merged.flatMap(Object.entries), ...fields]) : values[0];
      }
      if (type === 'object') return Object.fromEntries(fields);
      if (type === 'array') {
        const item = next(own(schema, 'items'));
        return item === undefined ? [] : [item];
      }
      if (type === 'string') return own(FORMATS, word(own(schema, 'format'))) ?? 'string';
      if (type === 'integer' || type === 'number') return typeof own(schema, 'minimum') === 'number' ? schema.minimum : 0;
      return type === 'boolean' ? true : null;
    })();
    seen.delete(schema);
    return result;
  };

  /** The example of a parameter or a media type, without making one up */
  const exampleOf = (item: any): unknown => {
    const schema = resolve(own(item, 'schema')) ?? item;
    const first = resolve(Object.values(own(item, 'examples') ?? {})[0]);
    return [own(item, 'example'), own(item, 'x-example'), own(first, 'value'), own(schema, 'example'), listOf(own(schema, 'examples'))[0], own(item, 'default'), own(schema, 'default'), listOf(own(schema, 'enum'))[0]]
      .find((value) => value !== undefined);
  };

  const variables = new Map<string, { value: string; isSecret?: boolean }>();
  /** Adds a variable of the collection, under another name when this one means something else */
  const addVariable = (wanted: string, value: string, isSecret = false): string => {
    let name = wanted;
    for (let count = 2; variables.has(name) && (!!variables.get(name)!.isSecret !== isSecret || name === 'baseUrl'); count++) name = `${wanted}_${count}`;
    const known = variables.get(name);
    if (!known) variables.set(name, { value, ...(isSecret && { isSecret }) });
    else if (!known.value) known.value = value;
    return name;
  };

  // The server
  const servers: string[] = [];
  if (isSwagger) {
    const schemes = listOf(own(doc, 'schemes')).filter((scheme) => scheme === 'https' || scheme === 'http');
    const host = own(doc, 'host');
    const basePath = typeof own(doc, 'basePath') === 'string' ? doc.basePath : '';
    if (typeof host === 'string' && /^[^/\\?#@\s]+$/.test(host)) {
      for (const scheme of schemes.length ? schemes.sort().reverse() : ['https']) servers.push(`${scheme}://${host}${basePath.replace(/^(?!\/)/, '/')}`);
    } else servers.push(basePath || '/');
  } else {
    for (const server of listOf(own(doc, 'servers')).slice(0, 20)) {
      const url = own(server, 'url');
      if (typeof url !== 'string') continue;
      servers.push(url.replace(/\{([^{}]*)\}/g, (part, name) => {
        const value = own(own(own(server, 'variables'), name), 'default');
        return value === undefined ? part : word(value);
      }));
    }
  }
  const address = servers[0]?.includes('{') ? undefined : webAddress(servers[0]);
  const baseUrl = address?.replace(/[?#].*$/, '').replace(/\/+$/, '') ?? '';
  addVariable('baseUrl', baseUrl);
  if (!baseUrl) tell(`The address of the server${servers[0] ? ` (${servers[0]})` : ''}. Fill in the variable baseUrl, starting with http:// or https://`);
  if (!isSwagger) for (const url of new Set(servers.slice(1))) tell(`The server ${url}. Only the first one is in baseUrl`);

  // Authorization
  const schemes = own(isSwagger ? doc : own(doc, 'components'), isSwagger ? 'securityDefinitions' : 'securitySchemes');
  const made = new Map<string, Auth | null>();
  const secret = (name: string, scheme: string) => `{{${addVariable(variables.has(name) ? variableName(`${name}_${scheme}`) : name, '', true)}}}`;
  const endpoint = (url: unknown, scheme: string): string => {
    if (url === undefined) return '';
    const full = webAddress(url, baseUrl && `${baseUrl}/`);
    if (!full) tell(`An address for signing in with ${scheme}: ${scalar(url)}`);
    return full ?? '';
  };
  const authOf = (name: string, scopes: unknown): Auth | null => {
    const key = `${name}\n${listOf(scopes).map(word).join(' ')}`;
    if (made.has(key)) return made.get(key)!;
    const scheme = resolve(own(schemes, name));
    const type = own(scheme, 'type');
    const kind = type === 'http' ? word(own(scheme, 'scheme')).toLowerCase() : type;
    let auth: Auth | null = null;
    if (kind === 'basic') auth = { type: 'basic', username: secret('username', name), password: secret('password', name) };
    else if (kind === 'bearer') auth = { type: 'bearer', token: secret('token', name) };
    else if (kind === 'apiKey' && ['header', 'query'].includes(own(scheme, 'in')) && isHeaderName(word(own(scheme, 'name')))) {
      auth = { type: 'apikey', key: plain(scheme.name), value: secret('apiKey', name), placement: scheme.in };
    } else if (kind === 'oauth2') {
      const flows = isSwagger ? { [{ accessCode: 'authorizationCode', application: 'clientCredentials' }[word(own(scheme, 'flow'))] ?? '']: scheme } : own(scheme, 'flows');
      const [code, client] = [own(flows, 'authorizationCode'), own(flows, 'clientCredentials')];
      const flow = code ?? client;
      if (flow) {
        auth = {
          type: 'oauth2', flow: code ? 'authorization_code' : 'client_credentials',
          authorizationUrl: code ? endpoint(own(flow, 'authorizationUrl'), name) : '',
          accessTokenUrl: endpoint(own(flow, 'tokenUrl'), name),
          scope: plain((listOf(scopes).length ? listOf(scopes).map(word) : Object.keys(own(flow, 'scopes') ?? {})).join(' ')),
          credentials: { clientId: secret('clientId', name), clientSecret: secret('clientSecret', name) },
        };
      }
    }
    made.set(key, auth);
    return auth;
  };
  /** The first of the ways to sign in that works here */
  const toAuth = (security: unknown, owner: string): Auth => {
    const ways = listOf(security).map((way) => entriesOf(way));
    for (const way of ways) {
      const auth = way.length === 1 ? authOf(...way[0]) : null;
      if (auth) return auth;
    }
    if (ways.length && !ways.some((way) => !way.length)) tell(`${owner}: its authorization (${(ways[0] ?? []).map(([name]) => name).join(' and ')})`);
    return { type: 'none' };
  };
  const shared = own(doc, 'security') === undefined ? undefined : toAuth(doc.security, 'The collection');
  const collectionAuth = shared && shared.type !== 'none' ? shared : undefined;

  const newNode = (name: string) => ({ id: crypto.randomUUID(), type: 'folder' as const, name, requests: [] as SavedRequest[], folders: [] as any[] });
  const top = newNode('');
  const folders = new Map<string, ReturnType<typeof newNode>>();
  let count = 0;

  for (const [path, writtenItem] of entriesOf(own(doc, 'paths'))) {
    if (path.startsWith('x-')) continue;
    const pathItem = resolve(writtenItem);
    if (!path.startsWith('/') || !isObject(pathItem)) {
      tell(`The path ${path}, which can't be read`);
      continue;
    }
    for (const method of METHODS) {
      const operation = own(pathItem, method);
      if (operation === undefined) continue;
      if (!isObject(operation)) {
        tell(`${method.toUpperCase()} ${path}, which can't be read`);
        continue;
      }
      if (++count > MAX_REQUESTS) {
        tell(`Requests after the first ${MAX_REQUESTS}`);
        break;
      }
      const name = textOf(operation.summary, 200) ?? textOf(operation.operationId, 200) ?? `${method.toUpperCase()} ${path.slice(0, 200)}`;
      const say = (what: string) => tell(`${name}: ${what}`);

      // Those of the operation replace those of the path with the same name and place
      const parameters = new Map<string, any>();
      for (const written of [...listOf(pathItem.parameters).slice(0, 100), ...listOf(operation.parameters).slice(0, 100)]) {
        const parameter = resolve(written);
        if (typeof own(parameter, 'name') === 'string' && typeof own(parameter, 'in') === 'string') parameters.set(`${parameter.in} ${parameter.name}`, parameter);
        else if (parameter !== undefined) say('a parameter that can\'t be read');
      }

      const names = new Map<string, string>();
      const query: [string, string][] = [];
      const disabledParams: { name: string; value: string }[] = [];
      const headers: [string, string][] = [];
      const disabledHeaders: { name: string; value: string }[] = [];
      for (const parameter of parameters.values()) {
        const { name: key, in: place } = parameter;
        const given = exampleOf(parameter);
        // The same parameter can be used by thousands of requests
        const example = spend([total], Math.min(scalar(given).length, 10_000)) ? given : undefined;
        if (place === 'path') {
          names.set(key, addVariable(variableName(key), scalar(example)));
          continue;
        }
        const isRepeated = isSwagger ? parameter.collectionFormat === 'multi' : parameter.explode !== false;
        const values = !Array.isArray(example) ? [scalar(example)] : place === 'query' && isRepeated ? example.slice(0, 20).map(scalar) : [example.slice(0, 20).map(scalar).join(',')];
        if (place === 'query') {
          for (const value of values) {
            if (parameter.required === true) query.push([plain(key), value]);
            else disabledParams.push({ name: plain(key), value });
          }
        } else if (place === 'header') {
          // The specification says these three come from elsewhere
          if (/^(accept|content-type|authorization)$/i.test(key)) continue;
          if (!isHeaderName(key)) say(`the header ${key}, because of its name`);
          else if (parameter.required === true) headers.push([key, values[0].replace(/[\r\n]+/g, ' ')]);
          else disabledHeaders.push({ name: key, value: values[0].replace(/[\r\n]+/g, ' ') });
        } else if (place === 'cookie') say(`the cookie ${key}`);
      }

      const url = plain(path.replace(/[?#].*$/, ''), 2000).replace(/\{([^{}/]+)\}/g, (_part, key) => `{{${names.get(key) ?? addVariable(variableName(key), '')}}}`);

      // The body
      let body: string | undefined;
      let multipart: ProjectPart[] | undefined;
      const budgets = [{ nodes: 2000, chars: 100_000 }, total];
      let type: string | undefined;
      let media: any;
      if (isSwagger) {
        const all = [...parameters.values()];
        const form = all.filter((parameter) => parameter.in === 'formData');
        const consumes = listOf(operation.consumes ?? doc.consumes).map(word);
        const whole = all.find((parameter) => parameter.in === 'body');
        if (form.length) {
          type = form.some((field) => field.type === 'file') || consumes.includes('multipart/form-data') ? 'multipart/form-data' : 'application/x-www-form-urlencoded';
          media = { schema: { type: 'object', required: form.filter((field) => field.required === true).map((field) => field.name), properties: Object.fromEntries(form.map((field) => [field.name, field.type === 'file' ? { type: 'string', format: 'binary' } : { ...field, required: undefined }])) } };
        } else if (whole) {
          type = consumes.find((item) => /json/i.test(item)) ?? consumes[0] ?? 'application/json';
          media = whole;
        }
      } else {
        const content = entriesOf(own(resolve(operation.requestBody), 'content'));
        const best = [/json/i, /x-www-form-urlencoded/i, /^multipart\/form-data/i, /^text\/|xml/i, /^\*\/\*/]
          .map((kind) => content.find(([key]) => kind.test(key))).find(Boolean) ?? content[0];
        [type, media] = best ?? [];
      }
      if (type && ['get', 'head'].includes(method)) say(`the body, which a ${method.toUpperCase()} request can't have here`);
      else if (type) {
        const first = resolve(Object.values(own(media, 'examples') ?? {})[0]);
        const given = own(media, 'example') ?? own(first, 'value');
        const value = () => (given === undefined ? sample(own(media, 'schema'), budgets) : copy(given, budgets, new Set()));
        const schema = resolve(own(media, 'schema'));
        if (/json/i.test(type) || type === '*/*') {
          let result = value();
          // An example can be the JSON as text
          if (typeof result === 'string') {
            try {
              const parsed = JSON.parse(result);
              if (parsed && typeof parsed === 'object') result = copy(parsed, budgets, new Set());
            } catch {
              // A text, which is sent in quotes
            }
          }
          if (result !== undefined) {
            body = JSON.stringify(result, null, 2);
            headers.push(['Content-Type', type === '*/*' ? 'application/json' : plain(type, 200).replace(/[\r\n]+/g, '')]);
          }
        } else if (/x-www-form-urlencoded/i.test(type)) {
          body = encodeForm(entriesOf(value()).map(([key, field]) => [key, scalar(field)]));
          headers.push(['Content-Type', 'application/x-www-form-urlencoded']);
        } else if (/^multipart\/form-data/i.test(type)) {
          const fields = entriesOf(value());
          const properties = entriesOf(own(schema, 'properties')).slice(0, 200);
          const isFile = (field: any): boolean => {
            const schema = resolve(field);
            const item = schema?.type === 'array' ? resolve(schema.items) : schema;
            return item?.format === 'binary' || item?.contentEncoding !== undefined || item?.contentMediaType === 'application/octet-stream';
          };
          const files = new Set(properties.filter(([, field]) => isFile(field)).map(([key]) => key));
          const required = new Set(listOf(own(schema, 'required')));
          multipart = [
            ...fields.filter(([key]) => !files.has(key)).map(([key, field]) => ({ name: key, type: 'text' as const, value: scalar(field) })),
            // A file is chosen by the person, so one that isn't needed is switched off
            ...[...files].map((key) => ({ name: plain(key, 200), type: 'file' as const, value: [], ...(!required.has(key) && { disabled: true }) })),
          ];
        } else {
          const result = value();
          if (typeof result === 'string' && (/^text\//i.test(type) || given !== undefined)) {
            body = result;
            headers.push(['Content-Type', plain(type, 200).replace(/[\r\n]+/g, '')]);
          } else say(`its body, of the type ${type}`);
        }
      }

      let auth: Auth = collectionAuth ? { type: 'inherit' } : { type: 'none' };
      if (operation.security !== undefined) {
        const chosen = toAuth(operation.security, name);
        if (JSON.stringify(chosen) !== JSON.stringify(collectionAuth)) auth = chosen;
      }

      const success = entriesOf(operation.responses).map(([status]) => status).filter((status) => /^2\d\d$/.test(status)).sort()[0];
      const request = {
        id: crypto.randomUUID(),
        name,
        method: method.toUpperCase(),
        url: `{{baseUrl}}${url}${query.length ? `?${encodeForm(query)}` : ''}`,
        headers: Object.fromEntries(headers),
        body,
        multipart,
        auth,
        disabledHeaders,
        disabledParams,
        disabledForm: [],
        description: textOf(operation.description, 20_000),
        extracts: [],
        assertions: success ? [{ expression: 'res.status', operator: 'eq', value: success } satisfies ProjectAssertion] : [],
        actions: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      } as unknown as SavedRequest;

      const tag = textOf(listOf(operation.tags)[0], 200);
      let folder = top;
      if (tag) {
        if (!folders.has(tag)) folders.set(tag, newNode(tag));
        folder = folders.get(tag)!;
      }
      folder.requests.push(request);
    }
  }
  if (own(doc, 'webhooks') !== undefined) tell('The webhooks');

  const info = own(doc, 'info');
  const collection = {
    id: crypto.randomUUID(),
    name: textOf(own(info, 'title'), 200) ?? 'API',
    description: textOf(own(info, 'description'), 20_000),
    variables: [...variables].map(([key, variable]) => ({ key, enabled: true, ...variable })),
    ...(collectionAuth && { defaults: { auth: collectionAuth } }),
    requests: top.requests,
    folders: [...folders.values()],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  } as unknown as Collection;
  return { collection, leftOut: [...notes] };
}
