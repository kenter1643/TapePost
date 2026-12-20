const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const files = require('./files.json');
const {version} = require('../manifest.json');
const output = 'dist/TapePost-' + version + '-dev.zip';
fs.mkdirSync('dist', {recursive:true});
const archive = execFileSync('zip', ['-qX', '-', ...files], {maxBuffer: 32*1024*1024});
fs.writeFileSync(output, archive);
console.log(output);
