const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(x=>x[1]);
scripts.forEach((s,i)=>new vm.Script(s,{filename:'inline-'+i+'.js'}));
const code=html.slice(html.indexOf('const PT_CHECKLIST_MOTIVATION_DEFAULT='),html.indexOf('const today=()=>'));
const legacy='pt_checklist_motivations', key='pt_checklist_motivations_v2', selection='pt_checklist_motivation_selected';
const storage=new Map([[legacy,JSON.stringify(['Old extra','old EXTRA','  Another rule  '])],['pt_snapshot_test','{"unchanged":true}']]);
let input=null,confirm=true,alerts=[],fail=false,prompts=[];
function boot(){
 const ids=['pt-checklist-motivation','pt-motivation-summary','pt-motivation-lead','pt-motivation-options','pt-motivation-lead-row','pt-motivation-empty'];
 const el=Object.fromEntries(ids.map(id=>[id,{dataset:{},textContent:'',innerHTML:'',hidden:false,removeAttribute(){}}]));
 const ctx=vm.createContext({
  $:id=>el[id],esc:s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),
  localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>{if(fail&&k===key)throw Error('full');storage.set(k,v)},removeItem:k=>storage.delete(k)},
  window:{prompt:(msg,old)=>{prompts.push([msg,old]);return input},confirm:()=>confirm,alert:s=>alerts.push(s)}
 });
 vm.runInContext(code,ctx);return {ctx,el};
}
let {ctx,el}=boot();
const items=()=>JSON.parse(JSON.stringify(ctx.ptChecklistMotivations()));
const check=(arr)=>{
 assert.deepEqual(items(),arr);assert.equal(el['pt-motivation-summary'].textContent,'Checklist motivation · '+arr.length+' item'+(arr.length===1?'':'s'));
 assert.equal(el['pt-motivation-lead-row'].hidden,!arr.length);
 assert.equal(el['pt-motivation-empty'].hidden,!!arr.length);
 assert.equal(el['pt-motivation-lead'].textContent,arr[0]||'');
};
check(['Skip the star, do 100 push-ups','Old extra','Another rule']);
input='New motivation';ctx.ptAddChecklistMotivation();check(['Skip the star, do 100 push-ups','Old extra','Another rule','New motivation']);
assert.equal(storage.get(legacy),JSON.stringify(['Old extra','old EXTRA','  Another rule  ']));
input='new MOTIVATION';ctx.ptAddChecklistMotivation();assert.equal(items().length,4);
input='My new first line';ctx.ptEditChecklistMotivation(0);assert.equal(prompts.at(-1)[1],'Skip the star, do 100 push-ups');
assert.equal(ctx.ptChecklistMotivationState().managedLead,true);check(['My new first line','Old extra','Another rule','New motivation']);
input='Edited extra';ctx.ptEditChecklistMotivation(1);check(['My new first line','Edited extra','Another rule','New motivation']);
input='edited EXTRA';ctx.ptEditChecklistMotivation(2);assert.match(alerts.at(-1),/already exists/);
input=null;ctx.ptEditChecklistMotivation(0);assert.equal(items()[0],'My new first line');
input=' ';ctx.ptEditChecklistMotivation(0);assert.match(alerts.at(-1),/enter a motivation/);
input='x'.repeat(161);ctx.ptEditChecklistMotivation(0);assert.match(alerts.at(-1),/160/);
input='<img src=x onerror=alert(1)>';ctx.ptAddChecklistMotivation();assert.match(el['pt-motivation-options'].innerHTML,/&lt;img/);assert(!el['pt-motivation-options'].innerHTML.includes('<img'));
confirm=false;ctx.ptDeleteChecklistMotivation(0);assert.equal(items().length,5);
confirm=true;ctx.ptDeleteChecklistMotivation(0);check(['Edited extra','Another rule','New motivation','<img src=x onerror=alert(1)>']);
while(items().length)ctx.ptDeleteChecklistMotivation(0);
check([]);assert.equal(storage.has(selection),false);
({ctx,el}=boot());check([]);input='Start again';ctx.ptAddChecklistMotivation();check(['Start again']);
({ctx,el}=boot());check(['Start again']);
fail=true;input='Should not save';ctx.ptEditChecklistMotivation(0);check(['Start again']);assert.match(alerts.at(-1),/could not be saved/);fail=false;
assert.equal(storage.get('pt_snapshot_test'),'{"unchanged":true}');
assert.match(html,/class="pt-motivation-edit" aria-label="Edit first motivation"/);
assert.match(html,/class="pt-motivation-delete" aria-label="Delete first motivation"/);
assert.match(html,/class="pt-motivation-add" aria-label="Add a motivation"/);
console.log('PASS: inline syntax, legacy data migration, add/edit/delete first and extra rows, confirm/cancel, duplicate and blank validation, all-items deletion, re-add, reload persistence, escaped content, storage failure and unrelated record isolation.');
