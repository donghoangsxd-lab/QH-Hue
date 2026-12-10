import fs from 'fs';

function resolve(path) {
  let s = fs.readFileSync(path, 'utf8');
  s = s.replace(/<<<<<<< HEAD\r?\n([\s\S]*?)\r?\n=======\r?\n([\s\S]*?)\r?\n>>>>>>> [^\r\n]+/g, (_, a, b) => {
    if (b.includes('20261210x')) return b;
    if (a.includes('20261210x')) return a;
    return b;
  });
  s = s.replace(/20261210v2/g, '20261210x');
  // Drop leftover markers if any
  s = s.replace(/<<<<<<< HEAD\r?\n/g, '');
  s = s.replace(/=======\r?\n/g, '');
  s = s.replace(/>>>>>>> [^\r\n]+\r?\n/g, '');
  // Deduplicate SHELL_V lines
  s = s.replace(/(export const SHELL_V = '20261210x';\r?\n)(?:\s*export const SHELL_V = '20261210x';\r?\n)+/g, '$1');
  s = s.replace(/(const SHELL_V = '20261210x';\r?\n)(?:\s*const SHELL_V = '20261210x';\r?\n)+/g, '$1');
  // Deduplicate style/script lines in index
  s = s.replace(/(<link rel="stylesheet" href="css\/style\.css\?v=20261210x"><\/head><body class="right-collapsed bottom-collapsed">[^\n]*\n)(?:\s*<link rel="stylesheet" href="css\/style\.css\?v=20261210x"><\/head><body class="right-collapsed bottom-collapsed">[^\n]*\n)+/g, '$1');
  s = s.replace(/(var purge = '20261210x';)(?:\s*var purge = '20261210x';)+/g, '$1');
  s = s.replace(/(<script type="module" src="\.\/js\/app\.js\?v=20261210x"><\/script><\/body><\/html>\r?\n)(?:\s*<script type="module" src="\.\/js\/app\.js\?v=20261210x"><\/script><\/body><\/html>\r?\n)+/g, '$1');
  fs.writeFileSync(path, s);
  const left = (s.match(/<<<<<<|======|>>>>>>/g) || []).length;
  console.log(path, 'markers', left, 'x', s.includes('20261210x'), 'v2', s.includes('20261210v2'));
}

resolve('public/js/gbaVersion.js');
resolve('public/sw.js');
resolve('public/index.html');
