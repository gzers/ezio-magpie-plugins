'use strict';
(() => {
  const entries = KcsCatalog.entries;
  const escapeLabel = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const text = KcsCatalog.text;
  function mount(root) {
    for (const button of root.querySelectorAll('[data-help-key]:not([aria-controls])')) {
      const entry = entries[button.dataset.helpKey];
      button.setAttribute('aria-label', text('common.help', { field: entry.label }));
      mountHelpTip(button, helpContent(entry));
    }
    for (const el of root.querySelectorAll('[data-copy-key]')) el.textContent = text(el.dataset.copyKey);
    for (const el of root.querySelectorAll('[data-tip-key]')) el.title = text(el.dataset.tipKey);
  }
  const trigger = (key) =>
    `<button type="button" data-help-key="${key}" ${key === 'template.version' ? 'data-help-version' : ''}></button>`;
  const caption = (key, label = escapeLabel(entries[key].label)) =>
    `<span class="help-caption">${label}${trigger(key)}</span>`;
  window.KcsCopy = { text, trigger, caption, mount, entry: (key) => entries[key] };
  mount(document);
  // Template conditions, dialogs and data tables are replaced after each refresh.
  new MutationObserver((records) => {
    const roots = new Set();
    for (const record of records)
      for (const child of record.addedNodes) {
        if (child.nodeType !== 1 || !child.isConnected) continue;
        const keys = '[data-help-key],[data-tip-key],[data-copy-key]';
        if (child.matches(keys)) roots.add(child.parentElement);
        else if (child.querySelector(keys)) roots.add(child);
      }
    for (const root of roots) mount(root);
  }).observe(document.body, { childList: true, subtree: true });
})();
