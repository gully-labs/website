/* Theme (A · Board, owner 2026-12-17: dark by default everywhere). Runs in <head> before the first paint, so there is no
   flash: a saved choice (localStorage gl-theme, shared with gullylabs.xyz and docs.gullylabs.xyz) or Dark. The header
   toggle [data-gl-theme-toggle] goes Dark -> Light -> System and remembers the choice. */
(function () {
    var r = document.documentElement;
    var t = 'dark';
    try { var s = localStorage.getItem('gl-theme'); if (s === 'light' || s === 'system') t = s; } catch (e) {}
    r.setAttribute('data-theme', t);
    var word = function (x) { return x === 'light' ? 'Light' : x === 'system' ? 'System' : 'Dark'; };
    var label = function () {
        var c = r.getAttribute('data-theme');
        var n = c === 'dark' ? 'light' : c === 'light' ? 'system' : 'dark';
        var bs = document.querySelectorAll('[data-gl-theme-toggle]');
        for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-label', 'Theme: ' + word(c) + '. Switch to ' + word(n));
    };
    document.addEventListener('click', function (e) {
        var b = e.target && e.target.closest && e.target.closest('[data-gl-theme-toggle]');
        if (!b) return;
        var c = r.getAttribute('data-theme');
        var n = c === 'dark' ? 'light' : c === 'light' ? 'system' : 'dark';
        r.setAttribute('data-theme', n);
        try { localStorage.setItem('gl-theme', n); } catch (x) {}
        label();
    });
    document.addEventListener('DOMContentLoaded', label);
})();
