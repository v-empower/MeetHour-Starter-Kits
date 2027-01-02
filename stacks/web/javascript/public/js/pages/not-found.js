// The 404 page (pages/404.html): its text is plain HTML; this fills in the header and footer.
import { config } from '../kit.js';
import { frame } from '../layout.js';

export async function start() {
  frame(await config());
}
