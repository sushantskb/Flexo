const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const file='pages/watch/[movieId].tsx';
const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let callback;
function visit(node){if(ts.isVariableDeclaration(node)&&node.name.getText(source)==='saveProgress')callback=node.initializer.arguments[0].getText(source);ts.forEachChild(node,visit)}visit(source);
test('movie save callback ignores trailers and extras, retaining movie resume and watch time',async()=>{
 for(const activeSource of ['trailer','clip',null,'movie']){
  const posts=[],resumes=[];let consumed=0;
  const context={activeSource,playerRef:{current:{currentTime:45,duration:120}},movieId:'movie-id',data:{title:'Movie',thumbnailUrl:'poster'},profile:{id:'profile-id'},watchTime:{takePending(){consumed++;return 5},restorePending(){}},axios:{post:async(...args)=>posts.push(args)},setResume:value=>resumes.push(value)};
  const code=ts.transpileModule('const save = '+callback+';', {compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
  await vm.runInNewContext(code+'\nsave();',context);
  assert.equal(posts.length,activeSource==='movie'?1:0);assert.equal(resumes.length,posts.length);assert.equal(consumed,posts.length);
 }
});
