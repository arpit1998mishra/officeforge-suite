// OfficeForge Suite - by Arpit Mishra (https://arpitmishra.online)
// Apply the saved theme before first paint so the page never flashes.
try {
  var s = JSON.parse(localStorage.getItem('officeforge.app') || '{}');
  var t = (s.state && s.state.theme) || 'system';
  var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  if (dark) document.documentElement.classList.add('dark');
} catch (e) {}
