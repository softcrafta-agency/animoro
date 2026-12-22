export function hasLiveRecords(records) {
  return Array.isArray(records) && records.some(record => record != null);
}

export function setLiveDataContainerVisibility(container, records) {
  if (!container) return false;
  const visible = hasLiveRecords(records);
  container.hidden = !visible;
  const section = container.closest('.live-section, .live-feature');
  if (section) section.hidden = !visible;
  if (!visible) container.replaceChildren();
  return visible;
}
