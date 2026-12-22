// Single-process change signals. No names, team information or contact data are sent.
// The browser repeats the normal, authorized request for any data it needs.
export function makeEvents(auth,clock=()=>performance.now()) {
  // Spread session checks over 12 seconds rather than checking every socket in one burst.
  const groups=Array.from({length:12},()=>new Map());
  let next=0,current=0,last=clock();
  function subscribe(req,res,u) {
    res.writeHead(200,{
      'Content-Type':'text/event-stream',
      'X-Accel-Buffering':'no',
      'Cache-Control':'private, no-store, no-transform'
    });
    res.write(': connected\n\n');
    const connections=groups[next++%groups.length];
    connections.set(res,{req,id:u.judge_id});
    res.on('close',()=>connections.delete(res));
  }
  function notify(ids) {
    for(const connections of groups)for (const [res,entry] of connections)
      if (ids.includes(entry.id)) res.write('data: changed\n\n');
  }
  function heartbeat() {
    // Scheduled timers can run late during a traffic spike. Catch up on elapsed
    // wall time, at most once per connection, instead of waiting for 12 callbacks.
    const now=clock(),elapsed=Math.max(0,Math.floor((now-last)/1000));
    last+=elapsed*1000;
    for(let i=0;i<Math.min(groups.length,elapsed);i++){
      const connections=groups[current++%groups.length];
      for(const [res,{req,id}] of connections){
        if(res.destroyed||res.writableEnded){connections.delete(res);continue}
        if(auth.session(req)?.judge_id!==id){
          connections.delete(res);
          res.end('data: expired\n\n');
        }else if(!res.writableNeedDrain)res.write(': keep-alive\n\n');
      }
    }
  }
  return {subscribe,notify,heartbeat};
}
