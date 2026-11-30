// Auto-growing textarea that sends on Enter (Shift+Enter for a new line).

import * as A from './actions.js';

export function wireComposer(input, button, target) {
  const go = () => {
    const n = target();
    const v = input.value;
    if (!n || !v.trim() || input.disabled) return;
    input.value = '';
    input.style.height = '';
    A.sendPrompt(n, v);
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); }
  });
  input.addEventListener('input', () => {
    input.style.height = '';
    input.style.height = Math.min(180, input.scrollHeight) + 'px';
  });
  button.onclick = go;
}
