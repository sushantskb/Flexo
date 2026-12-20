const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const exportsObject={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/partyChat.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:exportsObject});
const {partyChatPayload,partyMessageLimit,normalizePartyChatMessage}=exportsObject;
test('messages without IDs support tagged quoted replies through text-only servers',()=>{
 const original={userId:'admin',name:'Admin',text:'Hello there'};
 const payload=partyChatPayload('Hello back!',original);
 assert.equal(payload.replyToId,undefined);assert.match(payload.text,/^↪ @Admin:/);
 const received=normalizePartyChatMessage({userId:'friend',name:'Friend',text:payload.text},[{id:'admin',name:'Admin'}]);
 assert.equal(received.text,'Hello back!');assert.equal(received.replyTo.name,'Admin');assert.equal(received.replyTo.text,'Hello there');assert.equal(received.replyTo.userId,'admin');
});
test('modern replies use server references without injecting client author metadata',()=>{
 const payload=partyChatPayload('Hello!',{id:'message-id',userId:'admin',name:'Admin',text:'Original'});
 assert.equal(payload.text,'Hello!');assert.equal(payload.replyToId,'message-id');assert.equal(payload.replyTo,undefined);assert.equal(partyMessageLimit({id:'message-id',name:'Admin',text:'Original'}),500);
});
test('legacy quote budget preserves the full typed reply within the 500-character limit',()=>{
 const original={name:'A'.repeat(100),text:'long original '.repeat(200)};
 const limit=partyMessageLimit(original),body='x'.repeat(limit),payload=partyChatPayload(body,original);
 assert.equal(payload.text.length,500);
 assert.equal(normalizePartyChatMessage({name:'Friend',text:payload.text}).text,body);
 assert.equal(partyMessageLimit(null),500);
});
test('ambiguous names do not tag the wrong account and existing server tags stay intact',()=>{
 const payload=partyChatPayload('Hi',{name:'Admin',text:'Original'});
 const received=normalizePartyChatMessage({name:'Friend',text:payload.text},[{id:'one',name:'Admin'},{id:'two',name:'Admin'}]);
 assert.equal(received.replyTo.userId,undefined);
 const modern={id:'reply',name:'Friend',text:'Hi',replyTo:{id:'original',userId:'one',name:'Admin',text:'Original'}};
 assert.equal(normalizePartyChatMessage(modern),modern);
});
