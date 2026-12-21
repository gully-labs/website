// Runs before the first paint, ahead of gully-v2/theme-boot.js: a theme chosen before the v2 reskin (saved as
// "team-theme") moves over to the v2 key "gl-theme", and the icon-only rail choice is set, so nothing flashes on load.
(function () {
  try {
    var t = localStorage.getItem('team-theme')
    if (t) {
      localStorage.setItem('gl-theme', t === 'light' || t === 'system' ? t : 'dark')
      localStorage.removeItem('team-theme')
    }
    if (localStorage.getItem('team-rail') === 'mini') document.documentElement.dataset.rail = 'mini'
  } catch (e) {}
})()
