import {test} from 'node:test';
import {EventEmitter} from 'node:events';
import assert from 'node:assert/strict';
import {makeEvents} from '../backend/events.js';

test('Heartbeat catches up after scheduler delays, expires revoked requests and removes closed streams',()=>{
  let now=0;
  const events=makeEvents({session:req=>req.user},()=>now);
  const clients=Array.from({length:1000},(_,id)=>{
    const req={user:{judge_id:id}},res=new EventEmitter();
    const output=[];
    res.writeHead=()=>{};res.write=x=>output.push(x);res.end=res.write;
    events.subscribe(req,res,req.user);
    return {req,res,output};
  });
  clients[7].req.user=null;
  clients[8].res.emit('close');
  clients[9].res.writableNeedDrain=true;
  now=41000;events.heartbeat();
  clients.forEach(({output},i)=>{
    assert.equal(output.length,[8,9].includes(i)?1:2);
    if(i===7)assert.match(output[1],/expired/);
    else if(i!==8&&i!==9)assert.match(output[1],/keep-alive/);
  });
  events.heartbeat();assert.equal(clients[0].output.length,2);
  clients[9].res.writableNeedDrain=false;
  now+=12000;events.heartbeat();
  assert.equal(clients[9].output.length,2);assert.equal(clients[7].output.length,2);
  assert.equal(clients[8].output.length,1);assert.equal(clients[999].output.length,3);
});
