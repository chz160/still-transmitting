import ts from 'typescript';

/**
 * What a state looks like, taken from the TypeScript types themselves. Objects list their fields, with `?` after those that may be missing.
 * `[x]` is a list of x, `{ "*": x }` a map from numbers or names to x, `{ "or": [...] }` a choice, `"#0"` one of the words in `words[0]`.
 */
export type Form = string | [Form] | { [field: string]: Form | Form[] };
export interface Shape {
  words: (string | number)[][];
  state: Form;
}

/** Works the shape out from the source. Takes a second or two, because it reads all types. */
export function readShape(root = process.cwd()): Shape {
  const file = `${root}/src/sim/types.ts`;
  const program = ts.createProgram([file], { strict: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, allowImportingTsExtensions: true, noEmit: true, types: [] });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file)!;
  const symbol = checker.getExportsOfModule(checker.getSymbolAtLocation(source)!).find((s) => s.name === 'GameState')!;
  const words: (string | number)[][] = [];
  const list = (of: (string | number)[]): string => {
    const key = JSON.stringify(of);
    let i = words.findIndex((w) => JSON.stringify(w) === key);
    if (i < 0) i = words.push(of) - 1;
    return `#${i}`;
  };
  const isWord = (t: ts.Type): t is ts.LiteralType => (t.flags & (ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral)) !== 0;
  const sorted = (of: Iterable<string | number>) => [...of].sort((a, b) => (a < b ? -1 : 1));

  function form(t: ts.Type, path: string): Form {
    const { flags } = t;
    if (flags & ts.TypeFlags.Number) return 'number';
    if (flags & ts.TypeFlags.String) return 'string';
    if (flags & ts.TypeFlags.Null) return 'null';
    if (flags & ts.TypeFlags.BooleanLiteral) return checker.typeToString(t);
    if (isWord(t)) return list([t.value as string | number]);
    if (t.isUnion()) {
      const parts = t.types.filter((p) => !(p.flags & ts.TypeFlags.Undefined));
      const some: Form[] = [];
      const values = parts.filter(isWord).map((p) => p.value as string | number);
      if (values.length) some.push(list(sorted(values)));
      const rest = parts.filter((p) => !isWord(p)).map((p) => form(p, path));
      if (rest.includes('true') && rest.includes('false')) some.push('boolean', ...rest.filter((p) => p !== 'true' && p !== 'false'));
      else some.push(...rest);
      some.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
      return some.length === 1 ? some[0]! : { or: some };
    }
    if (checker.isArrayType(t)) return [form(checker.getTypeArguments(t as ts.TypeReference)[0]!, `${path}[]`)];
    if (checker.isTupleType(t)) return { tuple: checker.getTypeArguments(t as ts.TypeReference).map((p, i) => form(p, `${path}[${i}]`)) };
    if (flags & ts.TypeFlags.Object) {
      const index = checker.getIndexInfosOfType(t)[0];
      if (index) return { '*': form(index.type, `${path}.*`) };
      const fields = checker.getPropertiesOfType(t);
      const typeOf = (f: ts.Symbol) => checker.getTypeOfSymbolAtLocation(f, source);
      const missing = (f: ts.Symbol) => (f.flags & ts.SymbolFlags.Optional ? '?' : '');
      // `Record<ItemId, x>` or areas: more of them may be added to the list without a change to the shape. The three needs are fields like any other.
      if ((t as ts.ObjectType).objectFlags & ts.ObjectFlags.Mapped && fields.length > 4) {
        return { [`${list(sorted(fields.map((f) => f.name)))}${missing(fields[0]!)}`]: form(typeOf(fields[0]!), `${path}.*`) };
      }
      return Object.fromEntries(fields.map((f): [string, Form] => [f.name + missing(f), form(typeOf(f), `${path}.${f.name}`)]).sort(([a], [b]) => (a < b ? -1 : 1)));
    }
    throw new Error(`${path}: ${checker.typeToString(t)} cannot be saved as JSON`);
  }
  return { state: form(checker.getDeclaredTypeOfSymbol(symbol), 'state'), words };
}

const lookUp = (s: Shape, f: string) => (f.startsWith('#') ? s.words[Number(f.slice(1))]! : null);

/** What is wrong with a value, one line for each place. Adds the fields that it has to `seen`. */
export function misfits(shape: Shape, value: unknown, seen = new Set<string>(), f: Form | Form[] = shape.state, path = 'state'): string[] {
  const no = () => [`${path}: ${JSON.stringify(value)?.slice(0, 60)} is no ${JSON.stringify(f).slice(0, 80)}`];
  if (typeof f === 'string') {
    const words = lookUp(shape, f);
    if (words) return words.includes(value as string) ? [] : no();
    if (f === 'number') return Number.isFinite(value) ? [] : no();
    if (f === 'null') return value === null ? [] : no();
    if (f === 'true' || f === 'false') return String(value) === f && typeof value === 'boolean' ? [] : no();
    return typeof value === f ? [] : no();
  }
  if (Array.isArray(f)) return Array.isArray(value) ? value.flatMap((v) => misfits(shape, v, seen, f[0], `${path}[]`)) : no();
  if ('tuple' in f) {
    const of = f.tuple as Form[];
    return Array.isArray(value) && value.length === of.length ? value.flatMap((v, i) => misfits(shape, v, seen, of[i], `${path}[${i}]`)) : no();
  }
  if ('or' in f) {
    // The one that comes nearest is the one that was meant.
    const tries = (f.or as Form[]).map((o) => {
      const s = new Set<string>();
      return { s, bad: misfits(shape, value, s, o, path) };
    });
    const best = tries.sort((a, b) => a.bad.length - b.bad.length)[0]!;
    for (const s of best.s) seen.add(s);
    return best.bad;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return no();
  const v = value as Record<string, unknown>;
  const fields = Object.entries(f as Record<string, Form>);
  const each = fields.length === 1 && /^(\*|#\d+\??)$/.test(fields[0]![0]) ? fields[0]! : null;
  if (each) {
    const words = lookUp(shape, each[0].replace('?', ''));
    return Object.entries(v).flatMap(([k, o]) => (words && !words.includes(k) ? [`${path}.${k}: unknown name`] : misfits(shape, o, seen, each[1], `${path}.*`)));
  }
  const names = new Set(fields.map(([k]) => k.replace('?', '')));
  return [
    ...Object.keys(v).filter((k) => !names.has(k)).map((k) => `${path}.${k}: not in the shape`),
    ...fields.flatMap(([k, o]) => {
      const name = k.replace('?', '');
      if (!(name in v)) return k.endsWith('?') ? [] : [`${path}.${name}: missing`];
      seen.add(`${path}.${name}`);
      return misfits(shape, v[name], seen, o, `${path}.${name}`);
    }),
  ];
}

/** Every field that a state can have, in the form that `misfits` notes them. */
export function fieldsOf(f: Form | Form[], path = 'state'): string[] {
  if (typeof f === 'string') return [];
  if (Array.isArray(f)) return f.flatMap((o) => fieldsOf(o, `${path}[]`));
  if ('or' in f) return (f.or as Form[]).flatMap((o) => fieldsOf(o, path));
  if ('tuple' in f) return (f.tuple as Form[]).flatMap((o, i) => fieldsOf(o, `${path}[${i}]`));
  return Object.entries(f).flatMap(([k, o]) => (/^(\*|#\d+\??)$/.test(k) ? fieldsOf(o, `${path}.*`) : [`${path}.${k.replace('?', '')}`, ...fieldsOf(o, `${path}.${k.replace('?', '')}`)]));
}

/** The shape with the words spelled out, so that two can be compared whatever the order of their lists. */
const spelled = (s: Shape, f: Form | Form[], known: Shape | null): unknown => {
  if (typeof f === 'string') {
    const words = lookUp(s, f);
    if (!words) return f;
    // New words are fine as long as none of the old ones has gone. They then count as the old list.
    const old = known?.words.filter((w) => w.every((o) => words.includes(o)) && w.length > 1 && words.length > 1).sort((a, b) => b.length - a.length)[0];
    return `one of ${(old ?? words).join(' ')}`;
  }
  if (Array.isArray(f)) return f.map((o) => spelled(s, o, known));
  const out = Object.entries(f).map(([k, o]) => [k.startsWith('#') ? `${spelled(s, k.replace('?', ''), known)}${k.endsWith('?') ? '?' : ''}` : k, spelled(s, o, known)]);
  return Object.fromEntries(out);
};

/** The places where the shape is no longer the stored one, or an empty list. New items, modes and the like do not count. */
export function changes(stored: Shape, now: Shape): string[] {
  const out: string[] = [];
  const walk = (a: unknown, b: unknown, path: string) => {
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    const plain = (o: unknown): o is Record<string, unknown> => typeof o === 'object' && o !== null;
    if (!plain(a) || !plain(b) || Array.isArray(a) !== Array.isArray(b) || 'or' in a || 'or' in b) return void out.push(`${path} was ${JSON.stringify(a)?.slice(0, 200)}, is ${JSON.stringify(b)?.slice(0, 200)}`);
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[k], b[k], `${path}.${k}`);
  };
  walk(spelled(stored, stored.state, null), spelled(now, now.state, stored), 'state');
  return out;
}
