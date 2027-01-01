const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const source=html.slice(html.indexOf('function ptHabitGoodMonthKey('),html.indexOf('function ptHabitGoodPeriodName('));
const ctx=vm.createContext({ptHabitGoodLevels:null,ptChartPrefs:{habitGoodPct:60}});
vm.runInContext(source,ctx);
const {ptHabitGoodConfig:config,ptSetHabitGoodConfig:set,ptHabitGoodResolution:resolve,ptValidateHabitGoodLevels:validate}=ctx;
const val=(y,m,c)=>resolve(y,m,c).value;
let c=config();
assert.equal(val(2026,11,c),60);assert.equal(val(2027,0,c),60);
c=set(c,2027,0,80,false);
assert.equal(val(2026,11,c),60);assert.equal(val(2027,0,c),80);assert.equal(val(2027,1,c),60);
c=set(c,2027,1,70,true);
assert.equal(val(2026,11,c),60);assert.equal(val(2027,0,c),80);
assert.equal(val(2027,1,c),70);assert.equal(val(2027,2,c),70);assert.equal(val(2028,0,c),70);
c=set(c,2027,2,0,false);assert.equal(val(2027,2,c),0);assert.equal(val(2027,3,c),70);
c=set(c,2027,3,100,true);assert.equal(val(2027,2,c),0);assert.equal(val(2027,3,c),100);assert.equal(val(2028,0,c),100);
c=set(c,2027,1,75,true);assert.equal(val(2027,2,c),0);assert.equal(val(2027,3,c),100);
assert.equal(val(2027,1,validate(JSON.parse(JSON.stringify(c)))),75);
for(const v of [-1,101,1.5,'60',NaN])assert.throws(()=>set(c,2027,0,v,false));
for(const bad of [null,{baseline:60,monthly:{'2027-13':55},carry:{}},{baseline:60,monthly:{},carry:{'2027-01':'60'}},{baseline:120,monthly:{},carry:{}},{baseline:50,monthly:[],carry:{}}])assert.throws(()=>validate(bad));
assert.equal(ctx.ptChartPrefs.habitGoodPct,60);
assert.equal(ctx.ptHabitGoodLevels,null);
console.log('PASS: legacy fallback, independent monthly values, carry-forward, explicit overrides, year rollover, 0/100 boundaries, persistence round-trip and malformed settings.');

// Exercise the real Apply handler, snapshot writer, and backup validator using a small DOM/storage fixture.
const grab=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const elements={
 'pt-habit-good-level':{value:'80',setCustomValidity(v){this.validation=v},reportValidity(){}},
 'pt-habit-good-scope':{value:'month',querySelector:()=>({disabled:false})},
 'pt-habit-good-status':{dataset:{},textContent:''}
};
const saved=new Map();
const app=vm.createContext({
 ptCurrentUser:'first',ptHabitGoodControlPeriod:'',ptHabitGoodLevels:null,ptChartPrefs:{habitGoodPct:60},
 hYear:2027,hMonth:0,monthNames:['January','February','March','April','May','June','July','August','September','October','November','December'],
 $:id=>elements[id],today:()=> '2027-01-01',
 habitsMap:{'2026-12':[{id:'1',name:'Read',target:20}]},checks:{'2026-12-1-01':true},studies:[],sleeps:[],achState:{},
 localStorage:{setItem:(k,v)=>saved.set(k,v)},renderHabits(){},
 pad2:v=>String(v).padStart(2,'0'),
 parseISO:x=>new Date(x+'T12:00:00'),addDays:(x,n)=>{const d=new Date(x+'T12:00:00');d.setDate(d.getDate()+n);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
});
vm.runInContext(grab('function ptHabitGoodMonthKey(','function ptChartKey(')+grab('function ptApplyHabitGoodLevel(){','function ptApplyStudyGoal(){')+grab('function ptPersist(data=','async function registerUser()')+grab('function validateBackup(data){',"\$('importFile').onchange"),app);
app.ptApplyHabitGoodLevel();
let snapshot=JSON.parse(saved.get('pt_snapshot_first'));
assert.equal(snapshot.pt_habit_good_levels.monthly['2027-01'],80);
assert.deepEqual(snapshot.pt_habits_map,app.habitsMap);assert.deepEqual(snapshot.pt_checks,app.checks);
assert.match(elements['pt-habit-good-status'].textContent,/Other months are unchanged/);
app.hMonth=1;app.ptSyncHabitGoodLevel();assert.equal(elements['pt-habit-good-level'].value,60);
elements['pt-habit-good-level'].value='75';elements['pt-habit-good-scope'].value='future';app.ptApplyHabitGoodLevel();
assert.equal(app.ptHabitGoodLevel(2027,2),75);assert.equal(app.ptHabitGoodLevel(2026,11),60);
app.hYear=2026;app.hMonth=11;app.ptSyncHabitGoodLevel();elements['pt-habit-good-level'].value='35';elements['pt-habit-good-scope'].value='future';app.ptApplyHabitGoodLevel();
assert.equal(app.ptHabitGoodLevel(2026,11),35);assert.equal(app.ptHabitGoodLevel(2027,0),80);assert.equal(app.ptHabitGoodLevel(2027,2),75);
const backup={habitsMap:app.habitsMap,checks:app.checks,studies:[],sleeps:[],habitGoodLevels:app.ptHabitGoodLevels};
assert.equal(app.validateBackup(backup).pt_habit_good_levels.carry['2027-02'],75);
assert.throws(()=>app.validateBackup({...backup,habitGoodLevels:{baseline:200,monthly:{},carry:{}}}));
const old={...backup};delete old.habitGoodLevels;assert.equal(app.validateBackup(old).pt_habit_good_levels,undefined);
const oldValue=app.ptHabitGoodLevel(2026,11);app.localStorage.setItem=()=>{throw Error('disk full')};
elements['pt-habit-good-level'].value='90';app.ptApplyHabitGoodLevel();assert.equal(app.ptHabitGoodLevel(2026,11),oldValue);assert.equal(elements['pt-habit-good-status'].dataset.error,'true');
console.log('PASS: actual Apply handler, historical carry guard, month selection, snapshot persistence, legacy/updated backup validation, save-failure rollback.');
