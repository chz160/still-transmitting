import { expect, it } from 'vitest';
import { CODE_LENGTH, isCode, makeCode, readCode, showCode } from '../../src/platform/backupCode.ts';

const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const codes = Array.from({ length: 200 }, () => makeCode());

it('makes codes with at least 100 bits, without look-alikes, all different', () => {
  // One of the characters only checks the others.
  expect((CODE_LENGTH - 1) * Math.log2(LETTERS.length)).toBeGreaterThan(100);
  expect(new Set(codes).size).toBe(codes.length);
  for (const c of codes) expect(c).toMatch(new RegExp(`^[${LETTERS}]{${CODE_LENGTH}}$`));
  expect(LETTERS).not.toMatch(/[01OIL]/);
});

it('gives every letter the same chance, whatever the bytes are', () => {
  // Each byte value once, over and over. Those left over by the division must not count.
  let next = 0;
  const counts = new Map<string, number>();
  for (let i = 0; i < 248 * 23 * 10; i += 23) {
    const code = makeCode((into) => into.map(() => next++ % 256));
    for (const c of code.slice(0, -1)) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  expect(counts.size).toBe(LETTERS.length);
  const all = [...counts.values()];
  expect(Math.max(...all) - Math.min(...all)).toBeLessThan(Math.max(...all) * 0.05);
});

it('reads a code back however it is typed', () => {
  const code = codes[0]!;
  expect(showCode(code)).toMatch(/^(\w{4}-){5}\w{4}$/);
  const shown = showCode(code);
  for (const typed of [code, shown, shown.toLowerCase(), shown.replaceAll('-', ' '), ` ${shown}\n`, shown.replaceAll('-', ' – '), `\u200b${shown.replaceAll('-', '\u00a0')}`]) {
    expect(readCode(typed)).toEqual({ code });
  }
});

it('notices every wrong character and every two that changed places', () => {
  for (const code of codes.slice(0, 5)) {
    for (let i = 0; i < CODE_LENGTH; i++) {
      for (const c of LETTERS) if (c !== code[i]) expect(isCode(code.slice(0, i) + c + code.slice(i + 1))).toBe(false);
      for (let j = i + 1; j < CODE_LENGTH; j++) {
        const swapped = [...code];
        [swapped[i], swapped[j]] = [swapped[j]!, swapped[i]!];
        expect(isCode(swapped.join(''))).toBe(code[i] === code[j]);
      }
    }
  }
});

it('says what is wrong with one that was mistyped', () => {
  const code = codes[1]!;
  expect(readCode(code.slice(1))).toEqual({ problem: 'length', has: CODE_LENGTH - 1 });
  expect(readCode('')).toEqual({ problem: 'length', has: 0 });
  expect(readCode(`O${code.slice(1)}`)).toEqual({ problem: 'letters' });
  expect(readCode((code[0] === '2' ? '3' : '2') + code.slice(1))).toEqual({ problem: 'typo' });
});
