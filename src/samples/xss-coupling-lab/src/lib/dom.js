export function renderHtml(target, markup) {
  if (!target) return;
  target.innerHTML = markup;
}

export function appendBadge(markup) {
  document.body.insertAdjacentHTML('beforeend', markup);
}
