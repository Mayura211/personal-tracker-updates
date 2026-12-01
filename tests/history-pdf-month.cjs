// Regression test: run the actual exporter with a recording PDF stub.
// No real user records are read or written.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const start=html.indexOf('function ptHistoryPdfRecords(');
const end=html.indexOf('\nconst active=',start);
assert(start>=0&&end>start);
const source=html.slice(start,end);
const studies=[
 {date:'2026-11-02',subject:'November only',start:'10:00',end:'11:30',hours:1.5},
 {date:'2025-11-02',subject:'Wrong year',hours:9},
 {date:'2026-10-31',subject:'Previous month',hours:8},
 {date:'2026-11-30',subject:'Last day',start:'10:00',end:'12:00',hours:2},
 {date:'2026-12-01',subject:'Next month',hours:6}
];
const sleeps=[
 {date:'2026-11-01',start:'22:00',end:'06:00',hours:8,level:'normal'},
 {date:'2026-11-30',start:'23:00',end:'07:30',hours:8.5,level:'good'},
 {date:'2025-11-01',hours:5,level:'low'},
 {date:'2026-12-01',hours:6,level:'normal'}
];
const before=JSON.stringify({studies,sleeps});
let output;
class PDF {
 constructor(options){this.strings=[];this.pages=1;this.options=options;}
 setFont(){} setFontSize(){} setDrawColor(){} setFillColor(){} setTextColor(){} setLineWidth(){} line(){} rect(){} roundedRect(){} addPage(){this.pages++;}
 getTextWidth(v){return String(v).length*1.4;}
 text(value,x,y){if(this.options.orientation==='portrait'){assert(y>=0&&y<=297);assert(x>=0&&x<=210);}this.strings.push(String(value));}
}
const sum=a=>a.reduce((x,y)=>x+y,0);
const fields={studyHistoryGroup:{value:'yearly'},sleepHistoryGroup:{value:'weekly'}};
const context=vm.createContext({
 window:{jspdf:{jsPDF:PDF}},studies,sleeps,ptCurrentUser:'Test',
 $:id=>fields[id],sum,average:a=>a.length?sum(a)/a.length:0,
 hoursText:h=>String(h)+'h',today:()=> '2026-12-02',
 ptGroups:(rs,mode)=>{const out=new Map();for(const r of rs){const k=r.date.slice(0,mode==='yearly'?4:7);if(!out.has(k))out.set(k,[]);out.get(k).push(r);}return [...out];},
 ptGroupLabel:(k,m)=>k,
 savePdf:(doc,name)=>{output={name,text:doc.strings.join('\n'),pages:doc.pages,options:doc.options};},
 alert:message=>{throw new Error(message);}
});
vm.runInContext(source,context);
const run=(type,month)=>{
 output=null;context.exportHistoryPDF(type,month);assert(output);return output;
};
let r=run('study','2026-11');
assert.equal(r.name,'study-history-2026-11.pdf');
assert.match(r.text,/3.5h/);assert.equal(r.pages,1);assert.equal(r.options.format,'a4');
assert.match(r.text,/November only/);assert.match(r.text,/Last day/);
assert.doesNotMatch(r.text,/Wrong year|Previous month|Next month|2025-11|2026-10|2026-12-01/);
r=run('sleep','2026-11');
assert.equal(r.name,'sleep-history-2026-11.pdf');
assert.match(r.text,/16.5h/);assert.equal(r.pages,1);
assert.match(r.text,/2026-11-01/);assert.match(r.text,/2026-11-30/);
assert.doesNotMatch(r.text,/2025-11-01|2026-12-01/);
r=run('study','2026-02');
assert.match(r.text,/No records for 2026-02/);
assert.match(r.text,/0h/);assert.equal(r.pages,1);
r=run('study',null);
assert.match(r.text,/Wrong year/);assert.match(r.text,/Previous month/);assert.match(r.text,/Next month/);
assert.equal(r.name,'study-history-yearly-2026-12-02.pdf');
assert.equal(context.ptHistoryPdfMonthKey('2026','2'),'2026-02');
assert.equal(context.ptHistoryPdfMonthKey('2026','13'),null);
assert.equal(JSON.stringify({studies,sleeps}),before);
assert.equal(fields.studyHistoryGroup.value,'yearly');
assert.equal(fields.sleepHistoryGroup.value,'weekly');
// Stress test: 31 dates, 10 study sessions per date, and one sleep record per date.
for(let day=1;day<=31;day++){
 const date='2026-01-'+String(day).padStart(2,'0');
 for(let j=0;j<10;j++)studies.push({date,subject:'Very long subject name '+j+' repeated many times',start:'10:00',end:'11:00',hours:1});
 sleeps.push({date,start:'22:00',end:'06:00',hours:8,level:'normal'});
}
const stressBefore=JSON.stringify({studies,sleeps});
r=run('study','2026-01');
assert.equal(r.pages,1);assert.match(r.text,/310h/);assert.match(r.text,/Multiple/);
for(let day=1;day<=31;day++)assert.match(r.text,new RegExp('2026-01-'+String(day).padStart(2,'0')));
r=run('sleep','2026-01');
assert.equal(r.pages,1);assert.match(r.text,/248h/);
for(let day=1;day<=31;day++)assert.match(r.text,new RegExp('2026-01-'+String(day).padStart(2,'0')));
assert.equal(JSON.stringify({studies,sleeps}),stressBefore);
console.log('PASS: one-page selected-month Study/Sleep reports, 31 days and 310 study sessions, totals, empty month, all records, unchanged records.');
