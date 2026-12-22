const res=await fetch('http://127.0.0.1:'+process.env.PORT+'/api/health',{signal:AbortSignal.timeout(4000)});
if(!res.ok||!(await res.json()).ok)process.exitCode=1;
