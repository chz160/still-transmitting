import { TALKS, type TalkId } from '../data/vale.ts';

/** What Vale says, one of its pages. The world stands still behind it. "Leave" is on every page, in the same place. */
export function talkPage(id: TalkId, nth: number): string {
  const said = TALKS[id];
  const last = nth === said.length - 1;
  return `
  <section class="page veil reading talk">
    <article class="paper voice"><div class="scroll"><p>${said[nth]!}</p></div></article>
    <aside><h2>Vale</h2><p class="dim">${nth + 1} of ${said.length}</p>${last ? '<button class="go" data-act="leave">Leave</button>' : '<button class="go" data-act="on">Go on</button><button class="go quiet" data-act="leave">Leave</button>'}</aside>
  </section>`;
}
