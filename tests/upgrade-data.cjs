// Upgrade a synthetic, populated v1.1.9 profile on the same storage origin.
// No real user data is used and network access is not needed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const root = 'http://127.0.0.1:8765/';
const snapshotKey = 'pt_snapshot_upgrade_user';
const motivationKey = 'pt_checklist_motivations';
(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const context = await browser.newContext({viewport:{width:1440,height:1000}, timezoneId:'Asia/Colombo',acceptDownloads:true});
    await context.route('https://**/*', route => route.abort());
    const page = await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.clock.setFixedTime(new Date('2027-01-02T05:00:00Z'));
    const register = async (user, first=false) => {
      await page.locator('#authLogin a').click();
      await page.locator('#regUser').fill(user);
      await page.locator('#regPass').fill('TestPassword123');
      await page.locator('#regConfirm').fill('TestPassword123');
      await page.locator('#authRegister button.auth-submit').click();
      if(first) await page.locator('#trackerApp').waitFor({state:'visible'});
      else {await page.locator('#authLogin').waitFor({state:'visible'});await login(user);}
    };
    const login = async user => {
      await page.locator('#loginUser').fill(user);
      await page.locator('#loginPass').fill('TestPassword123');
      await page.locator('#authLogin button.auth-submit').click();
      await page.locator('#trackerApp').waitFor({state:'visible'});
    };
    const logout = async () => {await page.getByRole('button',{name:'Log out'}).click();await page.locator('#authGate').waitFor({state:'visible'});};
    const rawStorage = () => page.evaluate(()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.startsWith('pt_'))));
    const records = () => page.evaluate(()=>JSON.stringify([habitsMap,checks,studies,sleeps,achState]));
    const selectMonth = async (y,m) => {
      await page.locator('#hy').selectOption(String(y));
      await page.locator('#hm').selectOption(String(m));
    };
    await page.goto(root+'legacy-index.html');
    await register('upgrade_user',true);
    await page.evaluate(()=>{
      const habits=Array.from({length:7},(_,i)=>({id:String(i+1),name:'Old habit '+i,target:20,weekdays:[0,1,2,3,4,5,6]}));
      habits[0].mustDo=true; habits[0].mustDoStars=3;
      habitsMap={'2026-12':habits.map(h=>({...h})),'2027-01':habits.map(h=>({...h}))};
      setHabitChecked(2026,11,habitsMap['2026-12'][0],1,true);
      setHabitChecked(2027,0,habitsMap['2027-01'][0],1,true);
      ptWriteHabitNote(habitsMap['2026-12'][0],2026,11,1,'Old note must survive');
      studies=[{id:'study-one',date:'2026-12-01',start:'08:00',end:'09:00',subject:'Existing study',hours:1}];
      sleeps=[{id:'sleep-one',date:'2026-12-01',start:'23:00',end:'07:00',hours:8,level:'normal'}];
      saveAll();renderHabits();renderStudy();renderSleep();
      localStorage.setItem('pt_chart_preferences_upgrade_user',JSON.stringify({habitGoodPct:60,habitStyle:'both',studyGoal:2}));
    });
    page.once('dialog',d=>d.accept('Existing motivation'));
    await page.locator('.pt-motivation-add').click();
    await logout();
    await register('second_user');
    await page.evaluate(()=>{studies=[{id:'second-study',date:'2026-12-01',start:'10:00',end:'11:00',subject:'Another account',hours:1}];saveAll()});
    await logout();
    await login('upgrade_user');
    await page.reload();
    await page.locator('#trackerApp').waitFor({state:'visible'});
    const before = await rawStorage(), original = await records();
    assert.ok(before[snapshotKey]);
    assert.ok(before.pt_snapshot_second_user);
    assert.ok(before[motivationKey].includes('Existing motivation'));
    // The new program loads the existing browser profile without changing old storage.
    await page.goto(root+'index.html');
    await page.locator('#trackerApp').waitFor({state:'visible'});
    assert.deepEqual(await rawStorage(),before,'Opening new version changed old storage');
    assert.equal(await records(),original);
    assert.equal(await page.locator('#pt-motivation-options .pt-motivation-option-text').textContent(),'Existing motivation');
    assert.equal(await page.locator('#pt-motivation-lead').textContent(),'Skip the star, do 100 push-ups');
    const field=page.locator('#pt-habit-good-level'),scope=page.locator('#pt-habit-good-scope');
    const expect = async pct => {
      assert.equal(await field.inputValue(),String(pct));
      const line=await page.evaluate(()=>charts.habitLine.options.plugins.ptReferenceLines.lines[0]);
      assert.equal(line.label,'Good level ('+pct+'%)');
      assert.equal(line.value,7*pct/100);
    };
    const apply = async(pct,mode='month')=>{
      await field.fill(String(pct));await scope.selectOption(mode);
      await page.locator('.pt-habit-guide button').click();await expect(pct);
    };
    await selectMonth(2026,11);await expect(60);
    assert(await scope.locator('option[value="future"]').isDisabled());
    await selectMonth(2027,0);await expect(60);await apply(80);
    await selectMonth(2026,11);await expect(60);
    await selectMonth(2027,1);await expect(60);await apply(70,'future');
    await selectMonth(2027,2);await expect(70);await apply(45);
    await selectMonth(2027,3);await expect(70);
    await selectMonth(2027,0);await expect(80);
    // CRUD the first item and a new item, keeping legacy extras.
    page.once('dialog',d=>d.accept('Edited first rule'));
    await page.locator('#pt-motivation-lead-row .pt-motivation-edit').click();
    assert.equal(await page.locator('#pt-motivation-lead').textContent(),'Edited first rule');
    page.once('dialog',d=>d.accept('New rule'));
    await page.locator('.pt-motivation-add').click();
    assert.equal(await page.locator('#pt-motivation-options .pt-motivation-option-text').count(),2);
    page.once('dialog',d=>d.accept());
    await page.locator('#pt-motivation-options .pt-motivation-delete').last().click();
    assert.equal(await page.locator('#pt-motivation-options .pt-motivation-option-text').textContent(),'Existing motivation');
    const after = await rawStorage();
    const currentSnapshot = JSON.parse(after[snapshotKey]); delete currentSnapshot.pt_habit_good_levels;
    assert.deepEqual(currentSnapshot,JSON.parse(before[snapshotKey]),'Saved habit/study/sleep/achievement records changed');
    for(const [k,v] of Object.entries(before)) if(k!==snapshotKey && k!=='pt_checklist_motivation_selected') assert.equal(after[k],v,'Unrelated legacy key changed: '+k);
    assert.equal(await records(),original);
    await page.reload();await page.locator('#trackerApp').waitFor({state:'visible'});
    await expect(80);await selectMonth(2027,2);await expect(45);
    assert.equal(await page.locator('#pt-motivation-lead').textContent(),'Edited first rule');
    const saving=page.waitForEvent('download');await page.getByRole('button',{name:'Export Backup'}).click();
    const download=await saving, backup=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
    assert.equal(backup.habitGoodLevels.monthly['2027-01'],80);
    assert.equal(backup.habitGoodLevels.carry['2027-02'],70);
    const legacyBackup={...backup};delete legacyBackup.habitGoodLevels;
    const imported=page.waitForEvent('dialog');
    await page.locator('#importFile').setInputFiles({name:'legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacyBackup))});
    const dialog=await imported;assert.equal(dialog.message(),'Backup imported successfully.');await dialog.accept();
    await selectMonth(2027,0);await expect(80);assert.equal(await records(),original);
    await logout();await login('second_user');
    assert.equal(await field.inputValue(),'50');
    assert.equal(await page.evaluate(()=>studies[0].id),'second-study');
    await logout();await login('upgrade_user');
    await selectMonth(2027,0);await expect(80);
    assert.equal(await records(),original);
    assert.deepEqual(errors,[]);
    console.log('PASS: real v1.1.9 profile upgrade, all original tracker storage preserved on first open, unaffected historic records and other account, monthly settings and motivation CRUD, restart, legacy backup import.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
