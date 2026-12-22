import { createHash, randomBytes } from 'node:crypto';
export const token = () => randomBytes(32).toString('hex');
export const hash = value => createHash('sha256').update(value).digest('hex');
export function ensure(ok, status, message) {
  if (!ok) throw Object.assign(new Error(message), {status});
}
export function send(res, data, status=200) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(data));
}
export async function bodyOf(req) {
  ensure(req.headers['content-type']?.split(';')[0] === 'application/json' && req.headers['x-portal']==='1',403,'Use the portal to submit this form.');
  const buffers = [];
  let n=0;
  for await (const b of req) {
    n+=b.length;
    ensure(n<=196608,413,'Request too large.');
    buffers.push(b);
  }
  let value;
  try { value=JSON.parse(Buffer.concat(buffers).toString()); } catch {}
  ensure(value && typeof value==='object' && !Array.isArray(value),400,'Invalid request.');
  return value;
}
