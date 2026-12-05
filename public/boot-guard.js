// If the app never boots, say so instead of showing an empty screen.
// Loaded before the bundle, as its own file so CSP (script-src 'self') allows it and so it still runs
// when the bundle itself is the thing that failed.
(function () {
  var problems = [];
  function note(what) { if (problems.length < 6) problems.push(String(what).slice(0, 160)); }
  function card() {
    var root = document.getElementById('root');
    if (!root || root.children.length || document.getElementById('boot-guard')) return;
    var box = document.createElement('div');
    box.id = 'boot-guard';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;background:#07050f;color:#cbd5e1;font:12px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace';
    var head = document.createElement('div');
    head.textContent = 'J.A.R.V.I.S. DID NOT START';
    head.style.cssText = 'letter-spacing:.2em;color:#22d3ee';
    var why = document.createElement('div');
    why.textContent = problems.length ? problems.join('  |  ') : 'No error was reported. The page may be an old copy: reload to get the current build.';
    why.style.cssText = 'max-width:min(680px,90vw);color:#93a4bd';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'RELOAD';
    btn.style.cssText = 'border:1px solid #22d3ee;color:#22d3ee;background:none;padding:8px 18px;letter-spacing:.18em;cursor:pointer';
    btn.onclick = function () { window.location.reload(); };
    box.appendChild(head); box.appendChild(why); box.appendChild(btn);
    (document.body || document.documentElement).appendChild(box);
    try { window.sessionStorage.setItem('jarvisBootProblem', why.textContent || ''); } catch (err) { /* storage may be off */ }
  }
  window.addEventListener('error', function (e) {
    if (e && e.target && e.target !== window && e.target.tagName === 'SCRIPT') note('script failed to load: ' + (e.target.src || 'inline'));
    else note('error: ' + ((e && e.message) || 'unknown'));
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    note('promise: ' + ((e && e.reason && (e.reason.message || e.reason)) || 'unknown'));
  });
  window.__jarvisBoot = { problems: problems, card: card };
  setTimeout(card, 6000);
  // A deploy can replace the files while a document is open: an old document then asks for chunks that are
  // gone. The moment the user comes back to the tab, show what happened instead of a dead black screen.
  document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(card, 400); });
})();
