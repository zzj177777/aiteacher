// Run with Node 22. TypeScript strips the UI-only type imports from this module.
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const vm = require('node:vm');

const api = {};
const code = ts.transpileModule(fs.readFileSync('src/examStats.ts', 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}
}).outputText;
vm.runInNewContext(code, {exports: api});
const graphs = {g: {m: '矩阵', s: '消元'}};
function item(kind, score, approved=true) {
  return {graph: 'g', score, approved, analysis:{
    kind, chapter:kind==='计算'?'第一章':'第二章',
    main:'m', supporting:['s','m'], steps:[{point:'s'},{point:'s'}],
  }};
}
const papers = [
  {id:'A',year:'2021—2022',items:[item('计算',5),item('计算',5),item('证明',10,false)]},
  {id:'B',year:'2021-2022',items:[item('计算',null),{analysis:null,score:20}]},
  {id:'C',year:'2020-2021',items:[item('证明',14),item('计算',6)]},
];
const data=api.collect(papers,graphs,false);
assert.equal(data.years.join(','),'2020-2021,2021-2022');
assert.equal(data.score,40);
assert.equal(data.rows.length,6);
assert.equal(data.unknown,1);
assert.equal(data.repeated.length,1);
assert.equal(data.repeated[0].name,'计算');
assert.equal(data.repeated[0].coverage,3);
assert.equal(data.repeated[0].rows.length,4);
assert.equal(data.points.length,2);
assert.ok(data.points.every(g=>g.rows.length===6));
assert.equal(api.collect(papers,graphs,true).score,30);
assert.equal(api.collect([papers[0]],graphs,false).repeated.length,0);
assert.equal(api.collect([],graphs,false).rows.length,0);
assert.equal(api.percent(195,400),'48.75%');
const chart=api.flows(data.chapters,data.years,'score',260);
assert.equal(chart[0][0].group.name,'第二章');
assert.equal(chart[1][0].rank,chart[1][1].rank);
for (const col of chart) {
  assert.ok(Math.abs(col.at(-1).y+col.at(-1).size-260)<1e-9);
  assert.equal(col[0].total,20);
}
assert.equal(api.flows(data.chapters,data.years,'count',260)[1][0].value,3);
console.log('OK exam statistics, missing scores, repeated types, point deduplication, rank ties and flow geometry');
