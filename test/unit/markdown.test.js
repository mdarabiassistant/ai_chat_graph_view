import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { htmlToMarkdown } from '../../src/page/markdown.js';
import { MARKDOWN_SKIP } from '../../src/providers/gemini/selectors.js';

const md = html => {
  const { document } = parseHTML(`<!doctype html><html><body><div id="r">${html}</div></body></html>`);
  return htmlToMarkdown(document.getElementById('r'), MARKDOWN_SKIP);
};

test('paragraphs, emphasis, inline code, links', () => {
  assert.equal(md(`
    <p>Hello <b>bold</b> and <i>italic</i> with <code>x = 1</code>.</p>
    <p>See <a href="https://example.com">the docs</a>.</p>`),
  'Hello **bold** and *italic* with `x = 1`.\n\nSee [the docs](https://example.com).');
});

test('headings and nested lists', () => {
  assert.equal(md(`
    <h3>Plan</h3>
    <ul>
      <li><p><strong>Tokyo</strong>: 4 nights</p>
        <ul><li>Asakusa</li><li>Shibuya</li></ul></li>
      <li>Kyoto</li>
    </ul>
    <ol start="3"><li>three</li><li>four</li></ol>`),
  '### Plan\n\n- **Tokyo**: 4 nights\n  - Asakusa\n  - Shibuya\n- Kyoto\n\n3. three\n4. four');
});

test('code blocks keep whitespace and pick up the language label', () => {
  assert.equal(md(`
    <code-block><div class="code-block-decoration"><span>Python</span><button>Copy</button></div>
    <pre><code>def f():\n    return 1\n</code></pre></code-block>`),
  '```python\ndef f():\n    return 1\n```');
});

test('tables, quotes and skipped UI chrome', () => {
  assert.equal(md(`
    <span class="cdk-visually-hidden">Gemini said</span>
    <table><tr><th>City</th><th>Nights</th></tr><tr><td>Tokyo</td><td>4</td></tr></table>
    <blockquote><p>Book early.</p></blockquote>
    <button>Copy</button><mat-icon>share</mat-icon>`),
  '| City | Nights |\n| --- | --- |\n| Tokyo | 4 |\n\n> Book early.');
});
