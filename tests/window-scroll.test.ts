// One scrolling body for every window. Content that cannot be reached does not exist, so this is
// structural: the same rules on every window body, and the same component rendering it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const css = read('styles/hud.css');
const ruleFor = (selector: string): string => {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
};

test('every window body scrolls and is allowed to shrink', () => {
  const shared = ruleFor('.scroll-body, .dest-win-body, .cv-win-body, .planet-drill-body');
  assert.ok(shared, 'one shared rule covers every window body');
  assert.match(shared, /overflow-y:\s*auto/, 'the body scrolls');
  assert.match(shared, /min-height:\s*0/, 'a flex child without min-height:0 grows past the window and gets clipped');
  for (const sel of ['.dest-win-body', '.cv-win-body', '.planet-drill-body']) {
    const own = ruleFor(sel);
    assert.doesNotMatch(own, /overflow:\s*hidden/, `${sel} must never hide its content`);
    assert.doesNotMatch(own, /[^-]height:\s*\d{2,3}px/, `${sel} has no fixed height that cuts content`);
  }
});

test('the windows render the one shared body, not their own div', () => {
  for (const file of ['components/PlanetDrill.tsx', 'components/DestinationDrawer.tsx']) {
    const src = read(file);
    assert.match(src, /import \{ ScrollBody \} from '\.\/ScrollBody'/, `${file} imports the shared body`);
    assert.match(src, /<ScrollBody/, `${file} uses it`);
  }
  assert.match(read('components/ScrollBody.tsx'), /scroll-body/, 'the component carries the class the stylesheet targets');
});
