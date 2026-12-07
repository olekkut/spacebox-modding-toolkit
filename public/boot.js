// Boot splash progress API. A classic script so it runs before the deferred app module starts loading;
// kept out of index.html because the Content-Security-Policy does not allow inline scripts.
window.__boot = {
  set: function (pct, msg) {
    var b = document.getElementById('boot-bar'), m = document.getElementById('boot-msg');
    if (b) b.style.width = pct + '%';
    if (m && msg) m.textContent = msg;
  },
  done: function () { var s = document.getElementById('boot-splash'); if (s) s.remove(); }
};
