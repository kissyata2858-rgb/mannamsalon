const fs=require('fs'),acorn=require('acorn'),es=require('eslint-scope');
const src=fs.readFileSync(process.argv[2],'utf8');
const ast=acorn.parse(src,{ecmaVersion:2022,sourceType:'script',ranges:true});
const sm=es.analyze(ast,{ecmaVersion:2022,sourceType:'script'});
const g=sm.globalScope; const free=new Set(); g.through.forEach(r=>free.add(r.identifier.name));
const known=new Set('Object Array String Number Boolean Math Date JSON Map Set WeakMap Promise RegExp Error Intl isNaN parseInt parseFloat Infinity NaN undefined encodeURIComponent decodeURIComponent Symbol structuredClone BigInt TextEncoder TextDecoder atob btoa makeCore makeMunto'.split(' '));
console.log([...free].filter(n=>!known.has(n)).join(' '));
