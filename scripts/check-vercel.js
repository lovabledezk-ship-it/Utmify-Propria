'use strict';
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
for(const name of ['server.js','lib/db.js','lib/meta.js','lib/metrics.js','lib/orders.js','lib/parsers.js','lib/demo.js','lib/x1.js','lib/whatsapp.js','lib/whatsapp-central.js','lib/chatgpt-mcp.js','lib/meta-login.js','lib/x1-payments.js','lib/pixels.js','lib/automation.js','lib/marca.js','public/app.js','public/utms.js','api/handler.js','scripts/build-vercel.js']){
  if(!fs.existsSync(path.join(root,name))) throw Error('Arquivo faltando: '+name);
  execFileSync(process.execPath,['--check',path.join(root,name)],{stdio:'inherit'});
}
if(require('../marca.json').nome!=='Trackfy') throw Error('Marca inválida');
console.log('Sintaxe e marca verificadas.');
