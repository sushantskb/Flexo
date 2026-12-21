const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');const ts=require('typescript');
const source=ts.createSourceFile('bulk.tsx',fs.readFileSync('components/BulkUploadTab.tsx','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let restore,reconcile;
function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(source)==='useServerDraft')restore=node.arguments[2].getText(source);if(ts.isCallExpression(node)&&node.expression.getText(source)==='useEffect'&&node.arguments[0].getText(source).includes('const exists = existingSeasons.some'))reconcile=node.arguments[0].getText(source);ts.forEachChild(node,visit)}visit(source);
function run(fn,context){return vm.runInNewContext(ts.transpileModule('const callback = '+fn+';', {compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText+'\ncallback;',context)}
test('saved uploads restart status monitoring without needing local files or reuploading',()=>{
 let files;const restoreDraft=run(restore,{setMetadataText(){},setSeasonSelection(){},setFiles(value){files=value}});
 restoreDraft({files:[{videoId:'pending',safeToClose:true,status:'done'},{videoId:'ready',safeToClose:true,status:'done',transferState:'ready'},{status:'uploading',safeToClose:false}]});
 assert.equal(files[0].status,'idle');assert.equal(files[0].videoId,'pending');assert.equal(files[0].file,null);assert.equal(files[1].status,'done');assert.equal(files[2].status,'error');
});
test('stale season selection resets to new; valid existing seasons remain selected',()=>{
 for(const [selection,seasons,expected] of [['existing_num_1',[],'new'],['existing_num_1',[{number:1}],null],['existing_id_old',[{id:'other',number:1}],'new'],['new',[],null]]){
 let updated=null;run(reconcile,{draft:{ready:true},seasonSelection:selection,existingSeasons:seasons,setSeasonSelection(value){updated=value}})();assert.equal(updated,expected);
 }
});
