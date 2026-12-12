// Build a self-contained local catalog. Never install into a host from this script.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {name} = require('./plugin.json');

if (!process.argv[2]) throw Error('Supply a new catalog directory.');
const root = path.resolve(process.argv[2]);
fs.mkdirSync(path.dirname(root), {recursive:true});
fs.mkdirSync(root);
const plugin = path.join(root, 'plugins', name);
fs.mkdirSync(path.dirname(plugin));
execFileSync(process.execPath, [path.join(__dirname, 'package.cjs'), plugin]);
execFileSync('npm', ['ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund'], {
  cwd:path.join(plugin,'tools/research-mcp'),stdio:'inherit'
});
const manifest = path.join(root, '.agents/plugins/marketplace.json');
fs.mkdirSync(path.dirname(manifest), {recursive:true});
fs.writeFileSync(manifest, JSON.stringify({
  name:'finadvisor-local', interface:{displayName:'FinAdvisor Research'},
  plugins:[{name, source:{source:'local',path:'./plugins/'+name},
    policy:{installation:'AVAILABLE',authentication:'ON_INSTALL'},category:'Productivity'}]
},null,2)+'\n');
console.log(manifest);
