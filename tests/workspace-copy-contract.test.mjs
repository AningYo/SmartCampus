import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hasCopy,catalogs} from '../dist/i18n.js';
const files=['workspace','resource-admin','assignment-admin','account-admin','academic-admin','assessment-admin','learning','assessment','unify','weekday'];
const source=file=>readFileSync(new URL('../dist/'+file+'.js',import.meta.url),'utf8');
const han=/[\u3400-\u9fff]/;
// Field-specific protocol exceptions. These values are consumed by the date or
// finite-rule parser, never rendered directly as final UI copy.
const exceptions={
  weekday:[/^const names=\[/],
  learning:[/^export const learningDate = .*\.replace\('周日','周天'\);$/,/^const weekdayNames=\[/,/^    const requested=mode==='assignment'\|\|plan\?\.action==='submit'/],
  unify:[/^export const isAssignmentRequest=text=>/,/^    recordFilter=\/预约\//,/^const materialTitleIds=\{'在读证明':'student\.administration\.enrolment_certificate','成绩单':'student\.administration\.transcript','学籍证明':'student\.administration\.student_status_certificate'\};$/]
};
test('live managed, learning and home system copy has no unbound Chinese literals',()=>{
  for(const file of files)for(const [index,line]of source(file).split(/\r?\n/).entries()){
    if(!han.test(line))continue;
    assert.ok((exceptions[file]||[]).some(rule=>rule.test(line)),file+':'+(index+1)+' has unbound system text');
    assert.doesNotMatch(line,/<(?:span|p|h[1-6]|button|label)[^>]*>[^<]*[\u3400-\u9fff]/,file+':'+(index+1)+' protocol exception must not contain rendered Chinese');
  }
});
test('literal semantic IDs used by owned live routes must exist in both catalogs',()=>{
  for(const file of files){
    const text=source(file);
    for(const m of text.matchAll(/\b(?:copy|t|copyBinding)\(\s*'([^']+)'/g)){
      if(m[1].endsWith('.')){assert.ok(Object.keys(catalogs.zh).some(id=>id.startsWith(m[1])),file+' namespace '+m[1]);continue;}
      assert.ok(hasCopy(m[1]),file+' unknown literal '+m[1]);
    }
    for(const m of text.matchAll(/\bcopyAttrs\(\s*'[^']+'\s*,\s*'([^']+)'/g))assert.ok(hasCopy(m[1])||(m[1].endsWith('.')&&Object.keys(catalogs.zh).some(id=>id.startsWith(m[1]))),file+' unknown attribute '+m[1]);
  }
});
function block(text,start){
  let depth=0,quote='',escape=false;
  for(let index=start;index<text.length;index++){
    const char=text[index];
    if(quote){if(escape)escape=false;else if(char==='\\')escape=true;else if(char===quote)quote='';continue;}
    if(char==='"'||char==="'"){quote=char;continue;}
    if(char==='{')depth++;else if(char==='}'&&--depth===0)return text.slice(start,index+1);
  }
  throw new Error('Unclosed locale object');
}
test('source catalogs reject duplicate semantic IDs including appended fragments',()=>{
  for(const file of ['common','work-learning','student','booking','app','errors']){
    const text=readFileSync(new URL('../dist/locales/'+file+'.js',import.meta.url),'utf8');
    for(const locale of ['zh','en']){
      const ids=new Set(),start=new RegExp('(?:export\\s+const\\s+'+locale+'\\s*=|Object\\.assign\\(\\s*'+locale+'\\s*,)\\s*\\{','g');
      for(const match of text.matchAll(start)){
        const body=block(text,match.index+match[0].lastIndexOf('{'));
        for(const key of body.matchAll(/["']((?:common|work|home|learning|assessment|student|booking|app|error)\.[a-z0-9_.-]+)["']\s*:/g)){assert.ok(!ids.has(key[1]),file+'.'+locale+' duplicate '+key[1]);ids.add(key[1]);}
      }
      assert.ok(ids.size,file+'.'+locale+' parsed catalog');
    }
  }
});
test('English system catalog does not fall back to Chinese and legacy compatibility is explicit',()=>{
  for(const [id,text]of Object.entries(catalogs.en))assert.equal(han.test(JSON.stringify(text)),false,id+' has Chinese system copy');
  const core=source('i18n');
  assert.doesNotMatch(core,/createTreeWalker|TreeWalker|NodeFilter/);
  assert.match(core,/\[data-copy-legacy\]/);
  assert.doesNotMatch(source('unify'),/plan\.messages|homePlan\.messages/);
  assert.doesNotMatch(source('assessment'),/homePlan\.messages/);
});
