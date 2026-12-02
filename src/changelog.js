// The changelog (CHANGELOG.md, in English whatever the app's language) and
// which of it to show after an update.
//
//   ## 0.4.3
//   ### Fixed
//   - What was fixed.
'use strict';

// parse reads the Markdown into [{ version, sections: [{ title, items }] }],
// newest first as written.
function parse(text) {
  const out = [];
  let entry = null;
  let section = null;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    let m;
    if ((m = /^##\s+v?(\d+\.\d+\.\d+)\b/.exec(line))) {
      entry = { version: m[1], sections: [] };
      section = null;
      out.push(entry);
    } else if (entry && (m = /^###\s+(.+)$/.exec(line))) {
      section = { title: m[1].trim(), items: [] };
      entry.sections.push(section);
    } else if (entry && (m = /^[-*]\s+(.+)$/.exec(line))) {
      if (!section) { section = { title: '', items: [] }; entry.sections.push(section); }
      section.items.push(m[1].trim());
    } else if (section && section.items.length && line && !line.startsWith('#')) {
      // A list item carried on over more lines.
      section.items[section.items.length - 1] += ` ${line}`;
    }
  }
  return out;
}

// compare orders versions: negative when a < b.
function compare(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

// between is what came after `from` up to and including `to`; with no
// `from` (not known), just `to`'s own entry.
function between(entries, from, to) {
  return entries.filter(e => compare(e.version, to) <= 0 && (from ? compare(e.version, from) > 0 : compare(e.version, to) === 0));
}

module.exports = { parse, compare, between };
