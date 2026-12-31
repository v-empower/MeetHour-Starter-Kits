// The app's front end: the window (src/app.ts) on the kit's web backend, through the Rust core (src/native.ts).
import { boot } from './app';

// Anything the Content Security Policy blocks is logged (and kept for the window tests), never silently lost.
const blocked: { uri: string; directive: string; source: string }[] = [];
(window as unknown as { __kitCspViolations: typeof blocked }).__kitCspViolations = blocked;
document.addEventListener('securitypolicyviolation', (e) => {
  blocked.push({ uri: e.blockedURI, directive: e.violatedDirective, source: `${e.sourceFile}:${e.lineNumber}:${e.columnNumber}${e.sample ? ` ${e.sample}` : ''}` });
  console.warn(`Content Security Policy blocked ${e.blockedURI || 'an inline resource'} (${e.violatedDirective})`);
});

void boot(document.getElementById('app') as HTMLElement);
