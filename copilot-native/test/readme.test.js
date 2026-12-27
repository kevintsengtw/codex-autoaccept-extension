const test=require('node:test'),assert=require('node:assert/strict');
const {key,value,matchesRule}=require('../readme');
const re=new RegExp(key.slice(1,-2),'i');
const loop=String.raw`cd examples\samples; foreach($f in 'First\README.md','Second\README.md'){ "$f headings: $((Select-String -Path $f -Pattern '^## ').Count)"; Get-Content $f | Measure-Object }`;
test('整行比對 README 迴圈、統計及管線',()=>{
  for(const cmd of [loop,loop+"; Select-String -Path First/README.md -Pattern 'test' | measure","Get-Content README.md | Select-Object -First 5"])assert.ok(re.test(cmd));
  assert.ok(matchesRule(key,value));
  assert.ok(!matchesRule(key,{approve:true,matchCommandLine:false}));
});
test('拒絕多餘命令、非 README 路徑、額外運算及重導向',()=>{
  for(const cmd of [loop+'; rm README.md',loop+' > out',loop.replace('First','..'),loop.replace('README.md','.env'),loop.replace('headings','$(whoami)'),loop.replace('Measure-Object','Set-Content x'),loop.replace('^## ','x’ ; whoami; ‘'),"Get-Content $f"]) assert.ok(!re.test(cmd),cmd);
});
module.exports={loop};
test('顯示行號與計算欄數',()=>{
  assert.ok(re.test(loop.replace('Get-Content $f | Measure-Object', 'Select-String -Path $f -Pattern \'text\' | % { "  hit $($_.LineNumber)" }')));
  assert.ok(re.test(String.raw`Select-String -Path First\README.md -Pattern '^\|' | % { ( $_.Line -split '\|').Count }`));
  assert.ok(!re.test("Select-String -Path README.md -Pattern 'test' | % { whoami }"));
});
