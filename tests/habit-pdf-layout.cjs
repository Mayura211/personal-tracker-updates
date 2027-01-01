// Run the actual Habit exporter with the app's bundled jsPDF and synthetic records.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(x=>x[1]);
const lib=scripts.find(x=>x.includes('jsPDF - PDF Document creation from JavaScript'));
assert(lib);
const sandbox={console,atob,btoa,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,setTimeout,clearTimeout,navigator:{userAgent:'Node.js'}};
sandbox.self=sandbox; sandbox.window=sandbox;
vm.createContext(sandbox);vm.runInContext(lib,sandbox);
const RealPDF=sandbox.jspdf.jsPDF;
const fn=html.slice(html.indexOf('function exportHabitPDF(){'),html.indexOf('// ACHIEVEMENT ENGINE'));
const guide=html.slice(html.indexOf('function ptHabitGoodMonthKey('),html.indexOf('function ptHabitGoodPeriodName('));
let result;
function render(count,mode,good,zero=false,days=31){
 const habits=Array.from({length:count},(_,i)=>({name:'Habit '+(i+1)+' long name example',pct:zero?0:(i===count-1?0:Math.max(1,100-i*4))}));
 const before=JSON.stringify(habits);
 const texts=[];
 function PDF(opts){
  const doc=new RealPDF(opts);
  const originalText=doc.text.bind(doc);
  doc.text=(v,x,y,o={})=>{
   const width=doc.getTextWidth(String(v)),left=x-(o.align==='right'?width:o.align==='center'?width/2:0);
   assert(y>=0&&y<=210,'text vertical bounds: '+v);
   assert(left>=0&&left+width<=297.1,'text horizontal bounds: '+v);
   texts.push(String(v));
   return originalText(v,x,y,o);
  };
  return doc;
 }
 const context=vm.createContext({
  window:{jspdf:{jsPDF:PDF}},hYear:2026,hMonth:0,
  monthNames:['January'],ptCurrentUser:'test',getMonthHabits:()=>habits,
  monthDays:()=>days,today:()=> '2026-01-25',
  dateKey:(y,m,d)=>'2026-01-'+String(d).padStart(2,'0'),
  ptDoneOn:(y,m,d)=>zero?0:Math.min(count,d%7),
  scheduled:()=>true,ptHabitDaysPercent:h=>h.pct,
  sum:a=>a.reduce((x,y)=>x+y,0),ptChartPrefs:{habitStyle:mode,habitGoodPct:17},
  ptHabitGoodLevels:{baseline:17,monthly:{'2026-01':good},carry:{}},
  savePdf:(doc,name)=>{assert.equal(doc.getNumberOfPages(),1);const bytes=doc.output('arraybuffer');assert(bytes.byteLength>1000);result={name,texts,bytes};},
  alert:v=>{throw Error(v);}
 });
 vm.runInContext(guide+'\n'+fn+'\nexportHabitPDF();',context);
 assert.equal(JSON.stringify(habits),before);
 assert.equal(result.name,'habit-tracker-January-2026.pdf');
 assert(texts.includes('Page 1 of 1'));
 for(const h of habits)assert(texts.includes(h.pct+'%'),'missing Days % '+h.pct);
 if(count)assert(texts.includes('Good Level '+good+'%'));
 return result;
}
for(const mode of ['bar','line','both'])for(const good of [0,50,100])render(8,mode,good);
render(0,'both',50);render(8,'both',75,true);render(24,'both',80);
render(1,'both',100);render(10,'both',65,false,28);
console.log('PASS: actual bundled jsPDF, all chart styles, Good Level boundaries, empty/zero/24 habits, one-page A4 and text page bounds.');
