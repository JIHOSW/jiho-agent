// Pure HTML-string rendering of a question (passage, optional table, choices). All text is escaped.
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderTable(t) {
  if (!t || !Array.isArray(t.header) || !Array.isArray(t.rows)) return '';
  return '<table class="q-table"><thead><tr>' + t.header.map(h => `<th>${esc(h)}</th>`).join('') +
    '</tr></thead><tbody>' + t.rows.map(r => '<tr>' + r.map(c => `<td>${esc(c)}</td>`).join('') + '</tr>').join('') +
    '</tbody></table>';
}

export function renderQuestion(q) {
  return `<p class="q-passage">${esc(q.passage)}</p>` + renderTable(q.table) +
    '<ol class="q-choices">' + q.choices.map((c, i) => `<li><button type="button" data-choice="${i}">${esc(c)}</button></li>`).join('') + '</ol>';
}
