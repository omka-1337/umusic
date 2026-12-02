'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parse, compare, between } = require('../src/changelog');

const MD = `# Changelog

## 0.5.0
### Added
- One thing,
  over two lines.
- Another.
### Fixed
- A bug.

## 0.4.3
- No section.

## v0.4.2
### Changed
- Old news.
`;

test('parses versions, sections and items', () => {
  const e = parse(MD);
  assert.deepStrictEqual(e.map(x => x.version), ['0.5.0', '0.4.3', '0.4.2']);
  assert.deepStrictEqual(e[0].sections, [
    { title: 'Added', items: ['One thing, over two lines.', 'Another.'] },
    { title: 'Fixed', items: ['A bug.'] },
  ]);
  assert.deepStrictEqual(e[1].sections, [{ title: '', items: ['No section.'] }]);
});

test('picks what came after the version seen', () => {
  const e = parse(MD);
  assert.ok(compare('0.10.0', '0.9.9') > 0);
  assert.strictEqual(compare('0.4.3', '0.4.3'), 0);
  assert.deepStrictEqual(between(e, '0.4.2', '0.5.0').map(x => x.version), ['0.5.0', '0.4.3']);
  assert.deepStrictEqual(between(e, '0.4.3', '0.4.3'), []);
  assert.deepStrictEqual(between(e, null, '0.4.3').map(x => x.version), ['0.4.3']);
  assert.deepStrictEqual(between(e, '0.4.2', '0.4.3').map(x => x.version), ['0.4.3']);
});

test('the project changelog parses', () => {
  const e = parse(fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8'));
  assert.ok(e.length > 0);
  for (const entry of e) assert.ok(entry.sections.some(s => s.items.length), entry.version);
});
