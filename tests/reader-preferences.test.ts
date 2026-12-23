import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { discoveryInput, replyReadInput, recommendationTopic } from "../src/lib/reader-preferences";

test("explicit discovery choices reject arbitrary topics, account overrides and ambiguous operations",()=>{
  const id=randomUUID();
  assert.deepEqual(discoveryInput({action:"dismiss",id}),{action:"dismiss",id,topic:null});
  assert.deepEqual(discoveryInput({action:"mute",topic:"club:kernel"}),{action:"mute",id:null,topic:"club:kernel"});
  assert.equal(recommendationTopic({club:"kernel",room:{slug:"dev-room"}}),"club:kernel");
  for(const input of [{action:"reset",owner:id},{action:"mute",topic:"private:email"},{action:"dismiss",id:"*"}, {action:"restore",id,topic:"club:kernel"}]) assert.throws(()=>discoveryInput(input));
});
test("reply acknowledgement requires bounded, exact ids and distinguishes a deliberate whole-thread action",()=>{
  const id=randomUUID();
  assert.deepEqual(replyReadInput({all:false,replies:[id,id]}),{all:false,replies:[id]});
  assert.deepEqual(replyReadInput({all:true,replies:[]}),{all:true,replies:[]});
  for(const input of [{all:true,replies:[id]},{all:false,replies:[id],owner:id},{all:false,replies:["*"]},{all:false,replies:Array.from({length:51},()=>randomUUID())}]) assert.throws(()=>replyReadInput(input));
});
