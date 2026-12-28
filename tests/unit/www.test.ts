import { expect, it } from 'vitest';
import www from '../../worker/www.ts';

const ask = (url: string) => www.fetch(new Request(url));

it('leads to the address without www, always over https, and keeps path and query', () => {
  for (const [from, to] of [
    ['https://www.stilltransmitting.com/', 'https://stilltransmitting.com/'],
    ['http://www.stilltransmitting.com/', 'https://stilltransmitting.com/'],
    ['http://www.stilltransmitting.com:8080/a/b?c=d&e=%20', 'https://stilltransmitting.com/a/b?c=d&e=%20'],
    ['https://www.stilltransmitting.com//elsewhere.example/', 'https://stilltransmitting.com//elsewhere.example/'],
  ] as const) {
    const answer = ask(from);
    expect(answer.status).toBe(301);
    expect(answer.headers.get('location')).toBe(to);
  }
});
