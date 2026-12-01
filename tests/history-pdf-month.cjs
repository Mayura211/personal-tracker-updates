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
 constructor(){this.strings=[];}
 setFont(){} setFontSize(){} setDrawColor(){} line(){} addPage(){}
 text(value){this.strings.push(String(value));}
}
const sum=a=>a.reduce((x,y)=>x+y,0);
const fields={studyHistoryGroup:{value:'yearly'},sleepHistoryGroup:{value:'weekly'}};
const context=vm.createContext({
 window:{jspdf:{jsPDF:PDF}},studies,sleeps,ptCurrentUser:'Test',
 $:id=>fields[id],sum,average:a=>a.length?sum(a)/a.length:0,
 hoursText:h=>String(h)+'h',today:()=> '2026-12-02',
 ptGroups:(rs,mode)=>{const out=new Map();for(const r of rs){const k=r.date.slice(0,mode==='yearly'?4:7);if(!out.has(k))out.set(k,[]);out.get(k).push(r);}return [...out];},
 ptGroupLabel:(k,m)=>k,
 savePdf:(doc,name)=>{output={name,text:doc.strings.join('\n')};},
 alert:message=>{throw new Error(message);}
});
vm.runInContext(source,context);
const run=(type,month)=>{
 output=null;context.exportHistoryPDF(type,month);assert(output);return output;
};
let r=run('study','2026-11');
assert.equal(r.name,'study-history-2026-11.pdf');
assert.match(r.text,/Selected month \(2026-11\) total: 3.5h \| 2 sessions/);
assert.match(r.text,/November only/);assert.match(r.text,/Last day/);
assert.doesNotMatch(r.text,/Wrong year|Previous month|Next month|2025-11|2026-10|2026-12-01/);
r=run('sleep','2026-11');
assert.equal(r.name,'sleep-history-2026-11.pdf');
assert.match(r.text,/Selected month \(2026-11\) total: 16.5h \| 2 nights/);
assert.match(r.text,/2026-11-01/);assert.match(r.text,/2026-11-30/);
assert.doesNotMatch(r.text,/2025-11-01|2026-12-01/);
r=run('study','2026-02');
assert.match(r.text,/No records for 2026-02/);
assert.match(r.text,/total: 0h \| 0 sessions/);
r=run('study',null);
assert.match(r.text,/Wrong year/);assert.match(r.text,/Previous month/);assert.match(r.text,/Next month/);
assert.equal(r.name,'study-history-yearly-2026-12-02.pdf');
assert.equal(context.ptHistoryPdfMonthKey('2026','2'),'2026-02');
assert.equal(context.ptHistoryPdfMonthKey('2026','13'),null);
assert.equal(JSON.stringify({studies,sleeps}),before);
assert.equal(fields.studyHistoryGroup.value,'yearly');
assert.equal(fields.sleepHistoryGroup.value,'weekly');
console.log('PASS: selected Study/Sleep month, year boundaries, monthly totals, empty month, all records, data unchanged.');
