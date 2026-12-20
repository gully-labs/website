// Runs before the first paint: dark is the default, the member's choice is remembered, no flash on load.
(function () {
  var t = 'dark'
  try { t = localStorage.getItem('team-theme') || 'dark' } catch (e) {}
  if (t === 'system') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark'
})()
