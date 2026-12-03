'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),dest=path.join(root,'dist');
fs.mkdirSync(dest,{recursive:true});
const {indexHtml}=require('../server');
for(const file of ['app.js','app.css','utms.js','site-tracker.js']) fs.copyFileSync(path.join(root,'public',file),path.join(dest,file));
fs.writeFileSync(path.join(dest,'index.html'),indexHtml());
console.log('Trackfy: arquivos estáticos prontos.');
