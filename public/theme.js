try {
  var saved = localStorage.getItem('dagens.theme.v1')
  var theme = saved === '"dark"' || saved === '"light"' ? JSON.parse(saved) : null
  if (!theme) theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
} catch (error) {
  /* Ignore: the CSS fallback still renders a readable page. */
}
