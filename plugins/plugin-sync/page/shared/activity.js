const buttonActivityLabels = new WeakMap();

// Keep both labels in the same grid cell so either can determine the size.
function reserveButtonActivity(button, label) {
  let busyLabel = buttonActivityLabels.get(button);
  if (!busyLabel) {
    const idle = button.ownerDocument.createElement('span');
    idle.className = 'activity-idle';
    idle.append(...button.childNodes);
    busyLabel = button.ownerDocument.createElement('span');
    busyLabel.className = 'activity-label';
    button.append(idle, busyLabel);
    button.classList.add('button-activity');
    buttonActivityLabels.set(button, busyLabel);
  }
  busyLabel.textContent = label;
}

// Keep the initiating control focusable and preserve disabled states computed by the view.
function beginButtonActivity(button, label, root) {
  reserveButtonActivity(button, label);
  const locked = [...root.querySelectorAll('button,input,select,textarea,summary,a')]
    .filter(el => el !== button && !el.inert);
  for (const el of locked) el.inert = true;
  button.setAttribute('aria-busy', 'true');
  button.setAttribute('aria-disabled', 'true');
  const timer = setTimeout(() => button.setAttribute('data-waiting', ''), 450);
  return () => {
    clearTimeout(timer);
    for (const el of locked) el.inert = false;
    button.removeAttribute('data-waiting');
    button.removeAttribute('aria-busy');
    button.removeAttribute('aria-disabled');
  };
}
