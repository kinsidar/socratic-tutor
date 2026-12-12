/* PREVIEW ONLY: a stand-in for the desktop capability. ?desktop=browser offers an install,
   ?desktop=installed says the app exists, ?desktop=app behaves like the app's own window.
   Every call is recorded on window.__desk so a test can read what the page asked for. */
window.__mockDesktop = (function () {
  var mode = new URLSearchParams(location.search).get("desktop");
  var seen = window.__desk = { mode: mode, calls: [], icon: null, menu: null, badge: null, options: null, answer: "installed" };
  if (!mode) return null;
  var applied = {};
  var install = {
    state: function () { return Promise.resolve(mode === "browser" ? "available" : "installed"); },
    request: function () { seen.calls.push("install.request"); return Promise.resolve(seen.answer); },
    open: function () { seen.calls.push("install.open"); return Promise.resolve("opened"); }
  };
  if (mode !== "app") return Object.freeze({ install: install });
  return Object.freeze({
    install: install,
    window: {
      getOptions: function () { seen.calls.push("window.getOptions"); return Promise.resolve({ options: applied, applied: applied }); },
      setOptions: function (o) { seen.calls.push("window.setOptions"); seen.options = o; applied = o; return Promise.resolve({ applied: "now", reloading: false, options: o }); }
    },
    Menu: { setApplicationMenu: function (t) { seen.calls.push("Menu.setApplicationMenu"); seen.menu = t; return Promise.resolve(); } },
    app: { dock: {
      setIcon: function (png) { seen.calls.push("dock.setIcon"); seen.icon = png; return Promise.resolve({ written: true }); },
      setBadge: function (t) { seen.calls.push("dock.setBadge"); seen.badge = t; return Promise.resolve(true); }
    } }
  });
})();
