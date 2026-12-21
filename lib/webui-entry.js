export function launchPage(location) {
  const target = JSON.stringify(location).replace(/</g, '\\u003c');
  const href = location.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
    + `<meta http-equiv="refresh" content="0;url=${href}">`
    + '<title>正在打开 DeepSuki 控制台</title>'
    + `<body style="font:16px system-ui,sans-serif;padding:24px"><p><a href="${href}">进入 DeepSuki 控制台</a></p>`
    + `<script>location.replace(${target})</script></body></html>`;
}
