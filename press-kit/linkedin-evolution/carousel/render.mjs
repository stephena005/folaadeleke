import { createRequire } from 'module'; import path from 'path'; import { fileURLToPath } from 'url';
const require = createRequire('/Users/jide/Developer/folaadeleke/'); const puppeteer = require('puppeteer');
const d = path.dirname(fileURLToPath(import.meta.url));
const b = await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:'new'});
const p = await b.newPage(); await p.setViewport({width:1080,height:1350});
await p.goto('file://'+d+'/carousel.html',{waitUntil:'networkidle0'});
const n = await p.$$eval('section',s=>s.length);
for(let i=0;i<n;i++){ const el=(await p.$$('section'))[i]; await el.screenshot({path:`${d}/slide-${String(i+1).padStart(2,'0')}.png`}); }
await p.pdf({path:d+'/foladeleke-home-page-evolution.pdf',width:'1080px',height:'1350px',printBackground:true});
await b.close(); console.log(n,'slides');
