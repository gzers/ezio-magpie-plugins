// Keep the initiating control focusable. Other controls can be unlocked without
// altering disabled states that the completed operation computed for the view.
function beginButtonActivity(button, label, root) {
  const locked = [...root.querySelectorAll('button,input,select,textarea,summary,a')]
    .filter(el => el !== button && !el.inert);
  const children = [...button.childNodes];
  for (const el of locked) el.inert = true;
  button.setAttribute('aria-busy', 'true');
  button.setAttribute('aria-disabled', 'true');
  button.textContent = label;
  const timer = setTimeout(() => button.setAttribute('data-waiting', ''), 450);
  return () => {
    clearTimeout(timer);
    for (const el of locked) el.inert = false;
    button.removeAttribute('data-waiting');
    button.removeAttribute('aria-busy');
    button.removeAttribute('aria-disabled');
    button.replaceChildren(...children);
  };
}
