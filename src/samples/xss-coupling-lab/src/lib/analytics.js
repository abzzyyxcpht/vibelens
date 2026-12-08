export function broadcast(event) {
  window.parent.postMessage({ type: 'lab:analytics', event }, '*');
}

export function evaluateRule(expression) {
  return document.write(expression);
}
