// One whole-command rule. Never authorize a free-standing $f or a script block.
const raw=String.raw;
const file=raw`(?:[a-z0-9_-]+[\\/])*README\.md`;
const pathArg=raw`(?:${file}|'${file}'|"${file}")`;
const pattern=raw`'[^'\u2018\u2019\u201a\u201b\r\n]{1,160}'`;
const count=raw`(?:Measure(?:-Object)?|Select-Object +-First +[1-9][0-9]{0,2})`;
const fields=raw`(?:[a-z0-9_ .:：\u4e00-\u9fff-]|\$\(\$_\.(?:LineNumber|Line|Count)\))+`;
const format=raw`(?:%|ForEach-Object) *\{ *"${fields}" *\}`;
const split=raw`(?:%|ForEach-Object) *\{ *\( *\$_\.Line +-split +'\\\|' *\)\.Count *\}`;
function query(path) {
  return raw`(?:Select-String +-Path +${path} +-Pattern +${pattern}|Get-Content +(?:-Path +)?${path})(?: *\| *${count})?(?: *\| *(?:${format}|${split}))?`;
}
const inner=query(raw`\$f`);
const summary=raw`"(?:[a-z0-9_ .:：\u4e00-\u9fff-]|\$f\b|\$\(\(${inner}\)\.Count\))+"`;
const statement=raw`(?:${inner}|${summary}|\(${inner}\)\.Count)`;
const loop=raw`foreach *\( *\$f +in +${pathArg}(?: *, *${pathArg})* *\) *\{ *${statement}(?: *; *${statement})* *;? *\}`;
const item=raw`(?:${loop}|${query(pathArg)})`;
const start=raw`(?:(?:cd|Set-Location) +[a-z0-9_-]+(?:[\\/][a-z0-9_-]+)* *; *)?`;
const key=new RegExp(raw`^${start}${item}(?: *; *${item})* *$`,'i').toString();
const value={approve:true,matchCommandLine:true};
function matchesRule(k,v) {
  return k===key ? v?.approve===true && v.matchCommandLine===true && Object.keys(v).length===2 : v===true;
}
module.exports={key,value,matchesRule};
