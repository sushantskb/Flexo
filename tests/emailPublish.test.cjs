const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),ts=require('typescript');
function setup(options={}){
 const link={id:'hash',ownerId:'owner',draftId:'draft',generation:'generation',revision:1,expiresAt:new Date(Date.now()+60000),attempts:0,...options.link};
 const draft={id:'draft',ownerId:'owner',generation:'generation',revision:1,scope:'movie:new',data:{title:'Dune'},...options.draft};
 let publishes=0;
 const db={emailPublishLink:{findUnique:async()=>link,updateMany:async()=>({count:1}),update:async()=>({})},adminDraft:{findUnique:async()=>draft},user:{findUnique:async()=>({role:'admin',hashedPassword:'hash'})}};
 const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('pages/api/email/publish.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,Date,Error,process:{env:{}},require:id=>{
 if(id==='bcrypt')return {default:{compare:async()=>false}};
 if(id==='@/lib/prismadb')return {default:db};
 if(id==='@/lib/emailPublishLink')return {linkHash:()=> 'hash'};
 if(id==='@/lib/uploadPolicy')return {isNewTitleScope:()=>true};
 if(id.includes('@/pages/api/admin/'))return {default:async()=>{publishes++}};
 return {};
 }});
 return {async request(body){const res={code:200,setHeader(){},status(code){this.code=code;return this},json(body){this.body=body;return this},end(){}};await exports.default({method:'POST',body:{token:'a'.repeat(64),...body}},res);return res},count:()=>publishes};
}
test('expired, consumed and locked links never publish',async()=>{for(const link of [{expiresAt:new Date(0)},{usedAt:new Date()},{attempts:5}]){const s=setup({link});assert.equal((await s.request({password:'secret'})).code,410);assert.equal(s.count(),0)}});
test('changed revision is rejected and wrong password cannot publish',async()=>{const s=setup({draft:{revision:2}});assert.equal((await s.request({password:'secret'})).code,409);const wrong=setup();assert.equal((await wrong.request({password:'wrong'})).code,403);assert.equal(wrong.count(),0)});
test('inspect identifies only bound title without publishing',async()=>{const s=setup();const result=await s.request({action:'inspect'});assert.equal(result.body.title,'Dune');assert.equal(result.body.draftId,'draft');assert.equal(s.count(),0)});
