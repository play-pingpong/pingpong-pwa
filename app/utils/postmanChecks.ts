import { readValue, type ProjectAction, type ProjectAssertion } from '@pingpong-js/core';
import { expressionOf, quoteText } from './assertions';

// Reads what Postman test scripts usually contain. Nothing is ever run: anything that isn't recognized is left out.

interface Token { kind: 'name' | 'text' | 'number' | 'mark'; value: string; isOnNewLine: boolean }

const TOKEN = /(\s+)|(\/\/[^\n]*|\/\*[^]*?\*\/)|([A-Za-z_$][\w$]*)|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\w$.]))|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`[^`\\$]*`)|(===|!==|=>|==|!=|<=|>=|&&|\|\||\?\?|\?\.|\+\+|--|[-+*%&|^]=|[^'"`/\d])/y;
const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"', '/': '/' };

/** Stops at what it can't read for sure, such as a regular expression */
function tokenize(code: string): { tokens: Token[]; isWhole: boolean } {
  const tokens: Token[] = [];
  let isOnNewLine = false;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < code.length) {
    const match = TOKEN.exec(code);
    if (!match) return { tokens, isWhole: false };
    const [, space, comment, name, number, text, mark] = match;
    if (space || comment) {
      isOnNewLine ||= (space ?? comment).includes('\n');
      continue;
    }
    let value = name ?? number ?? mark;
    if (text) {
      let isKnown = true;
      value = text.slice(1, -1).replace(/\\([^])/g, (_match, letter) => ((isKnown &&= Object.prototype.hasOwnProperty.call(ESCAPES, letter)), ESCAPES[letter]));
      if (!isKnown) return { tokens, isWhole: false };
    }
    tokens.push({ kind: name ? 'name' : number ? 'number' : text ? 'text' : 'mark', value, isOnNewLine });
    isOnNewLine = false;
  }
  return { tokens, isWhole: true };
}

/** Thrown when a statement isn't one of those that are known */
const UNKNOWN = Symbol('unknown');
const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
const SCOPES = ['environment', 'collectionVariables', 'globals', 'variables'];
const LITTLE_WORDS = ['to', 'be', 'been', 'is', 'deep', 'have', 'has', 'at', 'not'];
const TYPES = new Map([['string', 'isString'], ['number', 'isNumber'], ['array', 'isArray'], ['boolean', 'isBoolean']]);
type Value = string | number | boolean | null;

/** Throws for a path that the format can't read, such as a name with both kinds of quotes */
const checkPath = (expression: string): void => void readValue(expression, { status: 0, statusText: '', responseTime: 0, headers: {}, body: {}, text: '' });

export function readPostmanTests(script: string | string[]): { assertions: ProjectAssertion[]; actions: ProjectAction[]; isWhole: boolean } {
  const assertions: ProjectAssertion[] = [];
  const actions: ProjectAction[] = [];
  const code = [script ?? ''].flat().join('\n');
  // shortcut: longer scripts aren't read at all, raise the limit if real ones are longer
  if (code.length > 200_000) return { assertions, actions, isWhole: false };
  const { tokens, isWhole: isRead } = tokenize(code);
  let isWhole = isRead;

  // Where each bracket ends
  const ends = new Map<number, number>();
  const open: number[] = [];
  tokens.forEach(({ kind, value }, index) => {
    if (kind !== 'mark') return;
    if (PAIRS[value]) open.push(index);
    else if (')]}'.includes(value)) {
      const start = open.pop();
      if (start !== undefined && PAIRS[tokens[start].value] === value) ends.set(start, index);
      else isWhole = false;
    }
  });
  // What is inside something that isn't closed could be inside an `if`, so it all stays out
  const end = open.length ? open[0] : tokens.length;
  isWhole &&= !open.length;

  const is = (index: number, value: string) => (tokens[index]?.kind === 'mark' || tokens[index]?.kind === 'name') && tokens[index].value === value;
  const after = (index: number) => (ends.get(index) ?? tokens.length) + 1;

  /** True when a statement can end before this token */
  const isBoundary = (index: number, last: number): boolean => {
    if (index >= last || is(index, ';')) return true;
    const [before, next] = [tokens[index - 1], tokens[index]];
    return next.isOnNewLine && (before.kind !== 'mark' || [')', ']', '}', '++', '--'].includes(before.value))
      && (next.kind !== 'mark' || next.value === '{') && !['in', 'instanceof'].includes(next.value);
  };

  /** The end of a statement that isn't read, together with all that belongs to it */
  const skip = (index: number, last: number): number => {
    if (index >= last) return last;
    const word = tokens[index].kind === 'name' ? tokens[index].value : tokens[index].value === '{' ? '{' : '';
    if (word === '{') return after(index);
    if (['if', 'for', 'while', 'with', 'switch'].includes(word)) {
      const paren = is(index + 1, 'await') ? index + 2 : index + 1;
      const body = skip(after(paren), last);
      return word === 'if' && is(body, 'else') ? skip(body + 1, last) : body;
    }
    if (word === 'do') {
      const condition = skip(index + 1, last);
      return is(condition, 'while') ? after(condition + 1) : condition;
    }
    if (word === 'try') {
      let next = after(index + 1);
      if (is(next, 'catch')) next = after(is(next + 1, '(') ? after(next + 1) : next + 1);
      return is(next, 'finally') ? after(next + 1) : next;
    }
    if (word === 'function' || word === 'class' || (word === 'async' && is(index + 1, 'function'))) {
      let next = index + 1;
      while (next < last && !is(next, '{')) next = is(next, '(') ? after(next) : next + 1;
      return after(next);
    }
    let next = index;
    do next = ends.has(next) ? after(next) : next + 1;
    while (!isBoundary(next, last));
    return next;
  };

  /** Reads the statements between two tokens. `names` are the variables that hold the body of the response. */
  const block = (from: number, last: number, names: Set<string>, description?: string): void => {
    let at = from;
    const expect = (...values: string[]) => {
      for (const value of values) {
        if (!is(at, value)) throw UNKNOWN;
        at++;
      }
    };
    const accept = (...values: string[]): boolean => {
      const isNext = values.every((value, i) => is(at + i, value));
      if (isNext) at += values.length;
      return isNext;
    };
    const take = (kind: Token['kind']): string => {
      if (tokens[at]?.kind !== kind) throw UNKNOWN;
      return tokens[at++].value;
    };
    const literal = (): Value => {
      if (accept('-')) return -take('number');
      if (tokens[at]?.kind === 'number') return Number(take('number'));
      if (tokens[at]?.kind === 'text') return take('text');
      for (const word of ['true', 'false', 'null']) if (accept(word)) return JSON.parse(word);
      throw UNKNOWN;
    };
    const number = (): number => {
      const value = literal();
      if (typeof value !== 'number') throw UNKNOWN;
      return value;
    };
    /** A part of the body of the response, as the steps to it */
    const path = (): (string | number)[] => {
      if (!accept('pm', '.', 'response', '.', 'json', '(', ')') && !accept('JSON', '.', 'parse', '(', 'responseBody', ')')) {
        if (!names.has(take('name'))) throw UNKNOWN;
      }
      const steps: (string | number)[] = [];
      for (;;) {
        let step: string | number;
        if (accept('.')) step = take('name');
        else if (accept('[')) {
          step = tokens[at]?.kind === 'number' ? Number(take('number')) : take('text');
          expect(']');
        } else return steps;
        // Every object has these in a script, but not in a response
        if (step in Object.prototype || (typeof step === 'number' && !Number.isInteger(step))) throw UNKNOWN;
        steps.push(step);
      }
    };

    const found: ProjectAssertion[] = [];
    const check = (expression: string, operator: string, value?: string) =>
      found.push({ expression, operator, ...(value !== undefined && { value }), ...(description && { description }) });
    /** A value as the format writes it. Some texts would mean something else there. */
    const written = (value: Value): string => {
      if (typeof value !== 'string') return String(value);
      if (/\{\{|\$\{/.test(value)) throw UNKNOWN;
      return quoteText(value);
    };
    const headerOf = (name: Value): string => {
      if (typeof name !== 'string' || !/^[!#$%&*+.^_`|~0-9A-Za-z-]+$/.test(name)) throw UNKNOWN;
      return `res.headers['${name.toLowerCase()}']`;
    };

    /** `.to.be.above(1)` and the like, after `pm.expect(...)` */
    const chain = (subject: (string | number)[] | string) => {
      const words: string[] = [];
      while (accept('.')) words.push(take('name'));
      const isNot = words.includes('not');
      const [word, ...more] = words.filter((item) => !LITTLE_WORDS.includes(item));
      if (words[0] !== 'to' || !word || more.length) throw UNKNOWN;
      const expression = typeof subject === 'string' ? subject : expressionOf(subject);
      // Reading the body fails in Postman when it isn't JSON, and here "not equal" would pass
      if (isNot && typeof subject !== 'string') check('res.body', 'isJson');
      const isProperty = !is(at, '(');
      if (isProperty !== ['exist', 'true', 'false', 'null', 'empty'].includes(word)) throw UNKNOWN;
      if (!isProperty) expect('(');

      if (['equal', 'equals', 'eq', 'eql', 'eqls'].includes(word)) check(expression, isNot ? 'neq' : 'eq', written(literal()));
      else if (['include', 'includes', 'contain', 'contains'].includes(word)) {
        // With a number this would also find it inside a text, which Postman doesn't
        const value = literal();
        if (typeof value !== 'string') throw UNKNOWN;
        check(expression, isNot ? 'notContains' : 'contains', written(value));
      } else if (word === 'exist' && !isNot) {
        check(expression, 'isDefined');
        check(expression, 'neq', 'null');
      } else if (word === 'true' || word === 'false') check(expression, isNot ? 'neq' : 'eq', word);
      else if (word === 'null') check(expression, isNot ? 'neq' : 'eq', 'null');
      else if (word === 'empty') check(expression, isNot ? 'isNotEmpty' : 'isEmpty');
      else if ((word === 'a' || word === 'an') && !isNot) {
        // `object` is left out: here it would also allow a list
        const operator = TYPES.get(take('text'));
        if (!operator) throw UNKNOWN;
        check(expression, operator);
      } else if (['above', 'below', 'least', 'most'].includes(word) && !isNot) {
        check(expression, { above: 'gt', below: 'lt', least: 'gte', most: 'lte' }[word as 'above'], String(number()));
      } else if ((word === 'length' || word === 'lengthOf') && !isNot) check(expression, 'length', String(number()));
      else if (word === 'oneOf' && !isNot) {
        expect('[');
        const values: string[] = [];
        while (!accept(']')) {
          const value = literal();
          // The list is split at commas, and its brackets are dropped
          if (typeof value === 'string' && /[,[\]]/.test(value)) throw UNKNOWN;
          values.push(written(value));
          if (!is(at, ']')) expect(',');
        }
        if (!values.length) throw UNKNOWN;
        check(expression, 'in', values.join(', '));
      } else if (word === 'property' && typeof subject !== 'string') {
        const name = take('text');
        if (name in Object.prototype) throw UNKNOWN;
        const child = expressionOf([...subject, name]);
        if (accept(',')) {
          if (isNot) throw UNKNOWN;
          check(child, 'eq', written(literal()));
        } else check(child, isNot ? 'isUndefined' : 'isDefined');
      } else throw UNKNOWN;
      if (!isProperty) expect(')');
    };

    const statement = (): void => {
      // A declaration of the body
      if (accept('const') || accept('let') || accept('var')) {
        const name = take('name');
        expect('=');
        if (path().length || !isBoundary(at, last)) throw UNKNOWN;
        names.add(name);
        return;
      }
      if (accept('console', '.')) {
        take('name');
        const start = at;
        expect('(');
        at = after(start);
        if (tokens.slice(start, at).some(({ kind, value }) => kind === 'mark' && /^(=|\+\+|--|[-+*%&|^]=)$/.test(value))) throw UNKNOWN;
        return;
      }
      if (accept('tests', '[')) {
        const name = take('text');
        expect(']', '=', 'responseCode', '.', 'code');
        if (!accept('===')) expect('==');
        found.push({ expression: 'res.status', operator: 'eq', value: String(number()), description: name });
        return;
      }
      expect('pm', '.');
      const word = take('name');
      if (word === 'test') {
        const start = at;
        expect('(');
        const name = take('text');
        expect(',');
        accept('function');
        expect('(', ')');
        const isArrow = accept('=>');
        const close = ends.get(start)!;
        if (is(at, '{')) {
          const stop = ends.get(at)!;
          if (stop + 1 !== close) throw UNKNOWN;
          block(at + 1, stop, new Set(names), name);
        } else if (isArrow) block(at, close, new Set(names), name);
        else throw UNKNOWN;
        at = close + 1;
      } else if (word === 'expect') {
        expect('(');
        let subject: (string | number)[] | string;
        if (accept('pm', '.', 'response', '.', 'code')) subject = 'res.status';
        else if (accept('pm', '.', 'response', '.', 'responseTime')) subject = 'res.responseTime';
        else subject = path();
        // The second one is a message
        if (accept(',')) take('text');
        expect(')');
        chain(subject);
      } else if (word === 'response') {
        expect('.', 'to', '.');
        const isNot = accept('not', '.');
        if (accept('have', '.', 'header', '(')) {
          const expression = headerOf(literal());
          if (accept(',')) {
            const value = literal();
            if (isNot || typeof value !== 'string') throw UNKNOWN;
            check(expression, 'eq', written(value));
          } else check(expression, isNot ? 'isUndefined' : 'isDefined');
          expect(')');
        } else if (isNot) throw UNKNOWN;
        else if (accept('have', '.', 'status', '(')) {
          check('res.status', 'eq', String(number()));
          expect(')');
        } else if (accept('be', '.', 'ok')) check('res.status', 'eq', '200');
        else if (accept('be', '.', 'success')) check('res.status', 'between', '200, 299');
        else throw UNKNOWN;
      } else if (SCOPES.includes(word)) {
        expect('.', 'set', '(');
        const name = take('text');
        expect(',');
        const expression = expressionOf(path());
        expect(')');
        if (!/^[\w.-]+$/.test(name) || !isBoundary(at, last)) throw UNKNOWN;
        checkPath(expression);
        actions.push({ type: 'set-variable', phase: 'after-response', selector: { expression, method: 'jsonq' }, variable: { name, scope: word === 'environment' ? 'environment' : 'runtime' } });
      } else throw UNKNOWN;
    };

    while (at < last) {
      if (accept(';')) continue;
      const start = at;
      found.length = 0;
      try {
        statement();
        if (!isBoundary(at, last)) throw UNKNOWN;
        found.forEach(({ expression }) => checkPath(expression));
        assertions.push(...found);
      } catch {
        isWhole = false;
        // What comes after these may never run
        if (is(start, 'return') || is(start, 'throw')) return;
        at = skip(start, last);
        const skipped = tokens.slice(start, at);
        if (!['function', 'class', 'const', 'let', 'var', 'pm'].includes(skipped[0].value) && skipped.some(({ kind, value }) => kind === 'name' && (value === 'return' || value === 'throw'))) return;
        // It may have changed them
        for (const { kind, value } of skipped) if (kind === 'name') names.delete(value);
      }
    }
  };

  try {
    block(0, end, new Set());
  } catch {
    // Nested deeper than anything written by a person
    return { assertions: [], actions: [], isWhole: false };
  }
  return { assertions, actions, isWhole };
}
