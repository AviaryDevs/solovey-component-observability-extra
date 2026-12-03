import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
assert.equal(process.env.GOWORK,'off','qualification requires GOWORK=off')
assert.ok((process.env.GOFLAGS??'').split(/\s+/).every(flag=>!flag||flag==='-mod=readonly'),'source qualification rejects Go flag substitution')
const {version,references,registryProjectionSHA256}=JSON.parse(fs.readFileSync(path.join(root,'.github/solovey-sources.json')))
assert.equal(version,1)
assert.equal(createHash('sha256').update(JSON.stringify({version,references})).digest('hex'),registryProjectionSHA256)
const own=references['component-observability-extra.module'], host=references['host.module']
assert.match(own,/^github\.com\/[A-Za-z0-9-]+\/solovey-component-observability-extra$/)
assert.match(host,/^github\.com\/[A-Za-z0-9-]+\/solovey-host$/)
const mod=JSON.parse(execFileSync('go',['mod','edit','-json'],{cwd:root,encoding:'utf8'}))
assert.equal(mod.Module.Path,own)
assert.ok(!(mod.Replace??[]).length,'source module replacements are forbidden')
assert.deepEqual(Object.fromEntries((mod.Require??[]).map(item=>[item.Path,item.Version])),{[host]:'v0.12.10','github.com/robfig/cron/v3':'v3.0.1'},'unreviewed source module requirements')
const source=JSON.parse(fs.readFileSync(path.join(root,'SOURCE_PROVENANCE.json')))
assert.equal(source.component,'observability-extra')
assert.equal(source.originalCommit,'0bbdde2d4381453a966dd2f015ef0ac1c4773ccf')
assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root,'LICENSE'))).digest('hex'),source.licenseSHA256,'original license changed')
execFileSync('git',['merge-base','--is-ancestor',source.filteredHistoryCommit,'HEAD'],{cwd:root,stdio:'pipe'})
// The mapping hashes describe the original extraction, not current owner code.
const mappingCommit='46692c90a1465ccd5cd46380a797e5a34c64d685'
execFileSync('git',['merge-base','--is-ancestor',mappingCommit,'HEAD'],{cwd:root,stdio:'pipe'})
for(const record of source.files) {
 assert.ok(record.destination&&!record.destination.includes('..')&&!path.isAbsolute(record.destination))
 const original=execFileSync('git',['show',`${mappingCommit}:${record.destination}`],{cwd:root})
 assert.equal(createHash('sha256').update(original).digest('hex'),record.destinationSHA256,`original mapping drift: ${record.destination}`)
}
const output=execFileSync('go',['list','-deps','-test','-json','./...'],{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024})
const packages=(output.match(/^{[\s\S]*?^}/gm)??[]).map(JSON.parse)
assert.ok(packages.length>0)
const allowed=new Set([own,host,'github.com/robfig/cron/v3'])
for(const pkg of packages)if(pkg.Module){assert.ok(allowed.has(pkg.Module.Path),`unapproved source dependency ${pkg.ImportPath}`);assert.ok(!pkg.Module.Replace,'source module substitution')}
const walk=directory=>fs.readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.name==='node_modules'||entry.name.startsWith('.')?[]:entry.isDirectory()?walk(path.join(directory,entry.name)):[path.join(directory,entry.name)])
for(const filename of walk(root).filter(name=>/\.(go|ts|vue)$/.test(name))) {
 const text=fs.readFileSync(filename,'utf8')
 assert.ok(!/github\.com\/[^/]+\/solovey-ui\//i.test(text),`Panel dependency ${filename}`)
 assert.ok(!/from\s+['"]@\//.test(text),`private UI import ${filename}`)
 assert.ok(!/\b(?:M[026][A-C]?|R7|Wave|Phase|Goal)[-_]\w+/.test(text),`development-stage identifier ${filename}`)
}
console.log(JSON.stringify({status:'PASS',packages:packages.length,allowedModules:[...allowed],mappedSources:source.files.length,privatePanelImports:0,filteredHistoryPreserved:true}))
