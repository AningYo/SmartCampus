// Use the actual unchanged Sprint 1 router, never a rewritten rule approximation.
import { recognize } from '../../dist/intent.js';
let input = '';
for await (const chunk of process.stdin) input += chunk;
const cases = JSON.parse(input);
process.stdout.write(JSON.stringify(cases.map(({id,text}) => {
  const started=performance.now(),raw=recognize(text);
  return {id,raw,latency_ms:performance.now()-started};
})));
