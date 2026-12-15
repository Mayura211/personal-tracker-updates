const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const html = fs.readFileSync('index.html', 'utf8');

// Load the real helper functions from index.html.
const start = html.indexOf('function ptMustDoStars');
const end = html.indexOf('function openHabitEditor', start);
assert(start >= 0 && end > start, 'Priority star helpers not found');
const context = vm.createContext({});
vm.runInContext(html.slice(start, end), context);
assert.equal(typeof context.ptMissedStarClass, 'function', 'ptMissedStarClass missing');

const TODAY = '2026-12-15';
const dates = {
  'far past': '2026-11-30',
  'past (yesterday)': '2026-12-14',
  'current (today)': TODAY,
  'future (tomorrow)': '2026-12-16',
  'far future': '2027-01-05',
};
const habits = {
  'no priority (plain habit)': {id: 'a', name: 'Plain'},
  'priority switched off, stale stars': {id: 'b', name: 'Off', mustDo: false, mustDoStars: 3},
  'legacy Must Do (no stars saved)': {id: 'c', name: 'Legacy', mustDo: true},
  '1 star': {id: 'd', name: 'One', mustDo: true, mustDoStars: 1},
  '2 stars': {id: 'e', name: 'Two', mustDo: true, mustDoStars: 2},
  '3 stars': {id: 'f', name: 'Three', mustDo: true, mustDoStars: 3},
};
const starred = new Set(['legacy Must Do (no stars saved)', '1 star', '2 stars', '3 stars']);

let cases = 0, red = 0;
for (const [dateName, dateKey] of Object.entries(dates)) {
  for (const [habitName, habit] of Object.entries(habits)) {
    for (const checked of [false, true]) {
      const actual = context.ptMissedStarClass(habit, dateKey, TODAY, checked);
      const shouldBeRed = dateKey < TODAY && starred.has(habitName) && !checked;
      assert.equal(actual, shouldBeRed ? 'pt-missed-star' : '',
        `${dateName} | ${habitName} | ${checked ? 'checked' : 'unchecked'}`);
      cases++; if (actual) red++;
    }
  }
}
// 2 past dates x 4 starred habits x unchecked = 8 outlined cells, nothing else.
assert.equal(red, 8, 'Unexpected number of outlined combinations');

// Existing normalization (also used by the star marker) keeps corrupt star values at 1 star.
assert.equal(context.ptMissedStarClass({mustDo: true, mustDoStars: 9}, '2026-12-14', TODAY, false), 'pt-missed-star');
assert.equal(context.ptMissedStarClass(null, '2026-12-14', TODAY, false), '');
assert.equal(context.ptMissedStarClass(undefined, '2026-12-14', TODAY, false), '');

// CSS: outline (visible on unchecked boxes), never accent-color, scoped to the habit grid.
const rule = /\.cell input\.pt-missed-star\{([^}]*)\}/.exec(html);
assert(rule, 'pt-missed-star CSS rule missing');
assert(/outline:2px solid #dc2626/.test(rule[1]), 'Rule must use a red outline');
assert(!/accent-color/.test(rule[1]), 'accent-color does not paint unchecked boxes');
assert.equal((html.match(/\.pt-missed-star/g) || []).length, 1, 'Only one CSS rule may target the class');

// Markup: the class comes only from the tested helper, in exactly one place.
assert.equal((html.match(/ptMissedStarClass\(/g) || []).length, 2, 'Expected one definition and one call');
assert(html.includes('class="${ptMissedStarClass(h,dk,t,isHabitChecked(hYear,hMonth,h,d))}"'), 'Habit checkbox must use the helper');
assert.equal((html.match(/'pt-missed-star'/g) || []).length, 1, 'Class name must be produced in one place only');

// Release versions stay synchronized.
const fileVersion = fs.readFileSync('version.txt', 'utf8').trim();
const configVersion = /const PT_UPDATE_CONFIG = .*?version: '([^']+)'/.exec(html)[1];
assert.match(fileVersion, /^\d+\.\d+\.\d+$/);
assert.equal(configVersion, fileVersion, 'version.txt and PT_UPDATE_CONFIG.version must match');

console.log(`PASS: ${cases} date/priority/checked combinations (${red} outlined), CSS and markup rules, version sync ${fileVersion}.`);
