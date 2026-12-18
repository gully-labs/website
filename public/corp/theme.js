// Before first paint: Dark by default (owner 2026-12-17); a saved choice (gl-theme = dark | light | system) wins.
try { var t = localStorage.getItem('gl-theme'); document.documentElement.setAttribute('data-theme', t === 'light' || t === 'system' ? t : 'dark') } catch (e) { document.documentElement.setAttribute('data-theme', 'dark') }
