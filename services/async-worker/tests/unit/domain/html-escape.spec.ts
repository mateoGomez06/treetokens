import { escapeHtml } from '../../../src/domain/html-escape';

describe('escapeHtml', () => {
  it('neutralizes every character with meaning in HTML', () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });

  it('leaves accents and symbols untouched', () => {
    expect(escapeHtml('José Ñúñez CO₂')).toBe('José Ñúñez CO₂');
  });
});
