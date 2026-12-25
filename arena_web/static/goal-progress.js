"use strict";
/* A benchmark with a goal: one strategy improves its code until it beats a frozen winner. */
const GoalProgress = (() => {
  const signedPoints = value => `${value<0?'−':'+'}${fmt(Math.abs(value)*100,1)} points`;
  function plot({values,maximum,low,high,limit,limitLabel,format,label,name}) {
    const width=560,height=210,left=50,right=width-14,top=14,bottom=height-38;
    const X=value=>left+value/maximum*(right-left),Y=value=>bottom-(Math.min(high,Math.max(low,value))-low)/(high-low)*(bottom-top);
    const step=Math.max(1,Math.ceil(maximum/12)),grid=Array.from({length:5},(_,index)=>low+(high-low)*index/4);
    return `<svg class="group-chart goal-plot" viewBox="0 0 ${width} ${height}" role="img" aria-label="${e(label)}">
      ${grid.map(value=>`<line x1="${left}" x2="${right}" y1="${Y(value)}" y2="${Y(value)}" class="group-grid"/><text x="${left-8}" y="${Y(value)+4}" text-anchor="end" class="group-axis">${format(value)}</text>`).join('')}
      ${Array.from({length:Math.floor(maximum/step)+1},(_,index)=>index*step).map(value=>`<text x="${X(value)}" y="${bottom+17}" text-anchor="middle" class="group-axis">${value}</text>`).join('')}
      <line x1="${left}" x2="${right}" y1="${Y(limit)}" y2="${Y(limit)}" class="group-goal"/><text x="${right}" y="${Y(limit)+(limit<0?15:-6)}" text-anchor="end" class="group-chart-value">${limitLabel}</text>
      <g data-side="first">${values.length>1?`<polyline points="${values.map(row=>`${X(row.x)},${Y(row.y)}`).join(' ')}" class="group-line"/>`:''}${values.map(row=>`<g data-chart-model="${name}-${row.x}" data-chart-label="${e(row.label)}"><circle cx="${X(row.x)}" cy="${Y(row.y)}" r="12" fill="transparent"/><circle cx="${X(row.x)}" cy="${Y(row.y)}" r="5" class="group-dot"/></g>`).join('')}</g>
      <text x="${(left+right)/2}" y="${height-4}" text-anchor="middle" class="group-axis">Conversations</text></svg>`;
  }
  function card(detail) {
    const goal=detail.metadata.config?.goal,state=detail.goal;
    if(!goal)return '';
    const maximum=detail.metadata.config.generations-1,rounds=(state?.rounds||[]).filter(row=>row.target.score!=null),last=rounds.at(-1);
    const measured=rounds.filter(row=>row.held_out.change!=null),spread=Math.ceil(Math.max(.1,goal.max_loss*1.5,...measured.map(row=>Math.abs(row.held_out.change)))*10-1e-9)/10;
    const title=!last?'Waiting for the first measurement':state.reached?(state.conversations?`Caught up after ${countLabel(state.conversations,'conversation')}`:'The starting code already meets the goal')
      :state.finished?`Did not catch up in ${countLabel(state.conversations,'conversation')}`:`Not there yet: ${countLabel(maximum-state.conversations,'conversation')} left`;
    const version=row=>row.generation?`After ${countLabel(row.conversations,'conversation')}`:'Starting code';
    return `<section class="panel overview-card" id="goal-progress"><div class="overview-section-head"><div><h2>${title} ${last?badge(state.reached?'Goal reached':state.finished?'Goal not reached':'In progress',state.reached?'green':state.finished?'red':'blue'):''}</h2>
      <p class="chart-subtitle">Goal: score more than ${pct(goal.win_score)} against the frozen winner, and lose at most ${fmt(goal.max_loss*100,1)} points against ${countLabel(goal.held_out.length,'opponent')} the model never meets.${detail.comparison?` <a href="#${e(query({view:'group',id:detail.comparison}))}">Open the comparison</a>`:''}</p></div>${last?chartActions():''}</div>
      ${last?`<div class="goal-plots"><div><h3>Score against the winner</h3>${plot({name:'goal-score',label:'Score against the winner after each conversation',maximum,low:0,high:1,limit:goal.win_score,limitLabel:`goal ${pct(goal.win_score)}`,format:pct,
        values:rounds.map(row=>({x:row.conversations,y:row.target.score,label:`${version(row)}: ${pct(row.target.score)} on ${countLabel(row.target.completed,'new fight')}`}))})}</div>
      <div><h3>Change against hidden opponents</h3>${plot({name:'goal-loss',label:'Change of the score against hidden opponents since the starting code',maximum,low:-spread,high:spread,limit:-goal.max_loss,limitLabel:`limit ${signedPoints(-goal.max_loss)}`,format:value=>`${value<-1e-9?'−':value>1e-9?'+':''}${fmt(Math.abs(value)*100)}`,
        values:measured.map(row=>({x:row.conversations,y:row.held_out.change,label:`${version(row)}: ${signedPoints(row.held_out.change)} (score ${pct(row.held_out.score)})`}))})}</div></div>
      <details class="chart-method"><summary>Exact values</summary><div>${table(['Version','Against the winner','Fights','Against hidden opponents','Change','Total cost','Goal'],rounds.map(row=>`<tr><td>${version(row)}</td><td>${pct(row.target.score)}</td><td>${fmt(row.target.completed)}</td><td>${pct(row.held_out.score)}</td><td>${row.held_out.change==null?'N/A':signedPoints(row.held_out.change)}</td><td>${money(row.cost_usd)}</td><td>${row.reached?badge('Reached','green'):'No'}</td></tr>`))}</div></details>`:'<p class="muted">The starting code plays the winner first. This chart then follows every conversation.</p>'}</section>`;
  }
  return {card};
})();
