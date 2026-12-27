import { newGame } from './sim/newGame.ts';

const sim = newGame({ seed: 1 });
document.getElementById('app')!.innerHTML = `<h1>Still Transmitting</h1><p>${sim.area.nodes.length} things to find.</p>`;
