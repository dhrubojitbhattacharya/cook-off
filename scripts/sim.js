// Headless AI-vs-AI simulator.
// Usage: node scripts/sim.js [games=40] [numAIs=2] [logSeed]
// Exits with code 1 if any game throws or fails to finish, so CI can use it as a smoke test.
const CO = require('../src/engine.js');
function play(seed, nAI){
  const G = CO.newGame({seed, players: Array.from({length:nAI},(_,i)=>({name:'AI'+i,ai:true}))});
  let guard=0;
  while(!G.over && guard++<20000){
    const p=CO.cur(G); let n=0;
    while(!G.over && n++<40 && CO.aiStep(G,p)){}
    if(!G.over) CO.endTurn(G);
  }
  return G;
}
const N=+process.argv[2]||40, nAI=+process.argv[3]||2;
let stats={reasons:{},shifts:[],scores:[],deliv:[],sig:0,wins:Array(nAI).fill(0),unpaid:0,spoiled:0,rounds:0,money:[]};
let failed=0;
for(let s=1;s<=N;s++){
  let G;
  try { G=play(s,nAI); } catch(e){ console.log('seed',s,'threw:',e.stack||e); failed++; continue; }
  if(!G.over){console.log('seed',s,'did not finish');failed++;continue;}
  stats.reasons[G.result.reason]=(stats.reasons[G.result.reason]||0)+1;
  stats.shifts.push(G.shift);
  const top=G.result.rows[0]; stats.wins[top.p.id]++;
  G.result.rows.forEach(r=>{stats.scores.push(r.s.total);stats.deliv.push(r.p.delivered);stats.unpaid+=r.p.unpaid;stats.spoiled+=r.p.spoiled;stats.money.push(r.p.money)});
}
const avg=a=>(a.reduce((x,y)=>x+y,0)/a.length).toFixed(1);
console.log(JSON.stringify({games:N,ais:nAI,finished:N-failed,reasons:stats.reasons,avgShifts:avg(stats.shifts),avgScore:avg(stats.scores),avgDeliveries:avg(stats.deliv),avgMoney:avg(stats.money),unpaidPerGame:(stats.unpaid/N).toFixed(2),spoilPerGame:(stats.spoiled/N).toFixed(1),wins:stats.wins}));
if(process.argv[4]){const G=play(+process.argv[4],nAI);console.log(G.log.slice(-60).map(l=>l.msg).join('\n'));console.log(JSON.stringify(G.result.rows.map(r=>[r.p.name,r.s])));}
if(failed){console.error(`FAIL: ${failed}/${N} game(s) did not finish cleanly`);process.exit(1);}
// Sanity floor: a broken rule can leave games that "finish" with nobody able to act.
const avgDel=stats.deliv.reduce((x,y)=>x+y,0)/Math.max(1,stats.deliv.length);
if(avgDel<3){console.error(`FAIL: only ${avgDel.toFixed(1)} dishes served per chef on average (expected well above 3)`);process.exit(1);}
