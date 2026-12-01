import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown, speakable } from '../src/lib/markdown.ts';

test('bold, italic and inline code parse', () => {
  const b = parseMarkdown('hi **bold** and *it* plus `x=1`');
  assert.equal(b[0].t, 'p');
  const flat = JSON.stringify(b[0]);
  assert.ok(flat.includes('"t":"bold"'), 'bold parsed');
  assert.ok(flat.includes('"t":"italic"'), 'italic parsed');
  assert.ok(flat.includes('"t":"code"'), 'code parsed');
});

test('links and bare urls become clickable nodes, unsafe schemes stay text', () => {
  const b = parseMarkdown('see [docs](https://ex.com/a) and https://ex.com/b and [bad](javascript:alert(1))');
  const flat = JSON.stringify(b);
  assert.ok(flat.includes('"href":"https://ex.com/a"'), 'md link parsed');
  assert.ok(flat.includes('"href":"https://ex.com/b"'), 'bare url parsed');
  assert.ok(!flat.includes('"t":"link","href":"javascript:'), 'unsafe scheme never becomes a link');
});

test('images only render from https or data-image sources', () => {
  const ok = JSON.stringify(parseMarkdown('![shot](https://ex.com/i.png)'));
  assert.ok(ok.includes('"t":"image"'), 'https image parsed');
  const bad = JSON.stringify(parseMarkdown('![x](file:///etc/passwd)'));
  assert.ok(!bad.includes('"t":"image"'), 'unsafe image stays text');
});

test('lists and headings and code fences', () => {
  const b = parseMarkdown('# Title\n- one\n- two\n\n1. first\n2. second\n\n```js\nlet a = 1;\n```');
  assert.deepEqual(b.map((x) => x.t), ['h', 'ul', 'ol', 'codeblock']);
  assert.equal((b[3] as { v: string }).v, 'let a = 1;');
});

test('speakable strips all markdown for the voice', () => {
  const said = speakable('**تنبيه مهم** راجع [اللينك](https://ex.com)\n- واحد\n- اتنين\n```\ncode\n```');
  assert.ok(!said.includes('*'), 'no asterisks spoken');
  assert.ok(!said.includes('https://'), 'no raw url spoken');
  assert.ok(said.includes('اللينك'), 'link label survives');
  assert.ok(said.includes('واحد'), 'list item survives');
  assert.ok(!said.includes('let'), 'code fence content not spoken');
});
