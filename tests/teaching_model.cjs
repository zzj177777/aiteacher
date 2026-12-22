const assert=require('node:assert/strict');
const path=require('node:path');
const load=require('./load_ts.cjs');
const {buildScalar}=load(path.join(__dirname,'../src/drawingExpression.ts'));
const {prepareModel,makeViewport,curvePath,formatNumber}=load(path.join(__dirname,'../src/teachingModel.ts'));
const vars=new Set(['a','x','t']);
assert.equal(buildScalar('a*(x-1)^2+t',vars)({a:2,t:.5},3),8.5);
assert.equal(buildScalar('log(8,2)',vars)({}),3);
assert.equal(buildScalar('-x^2',vars)({},-3),-9);
assert.equal(buildScalar('2^-2',vars)({}),.25);
assert.equal(formatNumber(buildScalar('1/0',vars)({})),'未定义');
assert.equal(formatNumber(buildScalar('sqrt(-1)',vars)({})),'未定义');
for(const expr of ['a=1','a(2)','x.constructor','x!','2x','sin(1,2)','a;2','[1,2]','sin','b','import(1)','sqrt("1")','__proto__'])
  assert.throws(()=>buildScalar(expr,vars),expr);
const geo={objects:[{kind:'point',coords:['1','2']}]};
const view=makeViewport(prepareModel(geo),304);
assert.ok(Math.abs((view.x(1)-view.x(0))-(view.y(0)-view.y(1)))<1e-10,'axes preserve geometry');
for(const objects of [
  [],Array(21).fill(geo.objects[0]),Array(5).fill({kind:'curve',coords:['x']}),
  [{kind:'point',coords:['a','1']}],[{kind:'point',coords:['t','1']}],[{kind:'point',coords:['x','1']}],
  [{kind:'circle',coords:['1','1']}],[{kind:'circle',coords:['1','1','1'],color:'url(bad)'}],
  [{kind:'polygon',coords:['1','2','3','4','5']}],
])assert.throws(()=>prepareModel({objects}));
assert.throws(()=>prepareModel({...geo,x_min:2,x_max:1}));
assert.throws(()=>prepareModel({...geo,duration:0}));
assert.throws(()=>prepareModel({...geo,readouts:[{label:'外部',expression:'constructor()'}]}));
const f=buildScalar('1/x',vars);
const d=curvePath(f,{},view);
assert.equal((d.match(/M/g)||[]).length,2,'branches of 1/x must stay separate');
assert.ok(!d.includes('NaN'));
console.log('Lab expressions, geometry, limits and discontinuity handling passed.');
