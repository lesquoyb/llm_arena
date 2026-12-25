"use strict";
/* Two groups of benchmarks: creation form, live stages and results.
   Rendering helpers (e, btn, table, LiveDOM…) come from app.js and are only used after it has loaded. */
const GroupComparison = (() => {
  const VIEWS = ['groups', 'group', 'group-editor'];
  const STAGES = {fights:'Fights', chases:'How long to beat', finished:'Finished'};
  const FIGHTS = {evaluation:'Against the reference opponents', pool:'Against every strategy of both groups', duels:'Champion against champion'};
  const DEFAULTS = {name:'', paired:false, draw_margin:.05, groups:[{name:'',runs:[],through_round:null},{name:'',runs:[],through_round:null}],
    pool_count:20, duel_count:500, evaluation:{opponents:null,count:20},
    chase:{participant:null, max_conversations:10, win_score:.55, max_loss:.03, practice:null, held_out:null, practice_count:5,
      held_out_count:20, confirmation_count:500, budget:'inherit', max_total_usd:null, parallel_fights:2}};
  const side = (group, name) => group.groups.indexOf(name) ? 'second' : 'first';
  const points = value => `${value<0?'−':'+'}${fmt(Math.abs(value)*100,1)} points`;
  const minus = value => fmt(value).replace('-','−');
  const signed = (value, digits=0) => {const size=fmt(Math.abs(value),digits);return size==='0'?size:(value<0?'−':'+')+size;};
  const dollars = value => {value=Number(value);return value&&value<.01?money(value):'$'+(value?value.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):'0');};
  const active = job => ['running','stopping'].includes(job?.status);
  const conversations = count => countLabel(count,'conversation');
  const runLink = (run, label, extra={}) => run?`<a href="#${e(query({view:'run',run,...extra}))}">${label}</a>`:label;

  function tabs(view) {
    return `<nav class="tabs compare-tabs" aria-label="Kind of comparison">${[['compare','Benchmarks side by side'],['groups','Two groups of benchmarks']].map(([key,label])=>
      `<a class="tab ${view===key?'active':''}" ${view===key?'aria-current="page"':''} href="#view=${key}">${label}</a>`).join('')}</nav>`;
  }

  /* List */
  function listPage() {
    const rows = S.groupList;
    return head('Compare','Did one way of running benchmarks write better strategies than another?',btn('New comparison','group-new','',true))+tabs('groups')+
      (!rows?'<div class="empty" role="status">Loading comparisons…</div>':!rows.length?empty('Compare two groups of benchmarks',
        'For example, benchmarks with crossover against benchmarks without. Their best strategies fight each other, then the loser of each duel tries to catch up.',btn('Create a comparison','group-new','',true)):
      `<div class="group-list">${rows.map(row=>{
        if(row.error)return `<article class="group-row"><div><h2>${e(row.name)}</h2><p>${e(row.error)}</p></div>${status('failed')}</article>`;
        const difference=row.elo?.difference;
        return `<article class="group-row"><div><h2><a href="#${e(query({view:'group',id:row.id}))}">${e(row.name)}</a></h2>
          <p>${row.groups.map(group=>`${e(group.name)} (${fmt(group.competitions)})`).join(' against ')} · ${date(row.created_at)}</p></div>
          <div class="group-row-result">${difference==null?'':`<strong>${difference===0?'Same Elo':`${e(row.groups[difference>0?0:1].name)} ahead`}</strong><small>${difference===0?'':`${fmt(Math.abs(difference))} Elo on average`}</small>`}</div>
          <div class="group-row-state">${active(row.job)?status(row.job.status):row.stage==='finished'?status('completed'):badge(`Next: ${STAGES[row.stage].toLowerCase()}`,'orange')}</div></article>`;
      }).join('')}</div>`);
  }

  /* Creation form */
  const F = {options:null, values:null, touched:{}, replaces:null};
  const TYPES = {standard:'Standard improvement', crossover:'Crossover', 'crossover between models':'Crossover between models', 'one parent':'One parent, no crossover'};
  const competition = id => F.options.competitions.find(row=>row.id===id);
  const chosen = () => F.values.groups.flatMap(group=>group.runs);
  function unusable(row) {
    if(row.running)return 'Still running';
    if(!row.score_basis)return 'No scored strategy yet';
    const first=chosen().map(competition).find(item=>item&&item.id!==row.id);
    if(first&&first.scenario_sha256!==row.scenario_sha256)return 'Different game rules or team';
    if(first&&first.score_basis!==row.score_basis)return 'Its champion is chosen from different fights';
    return '';
  }
  function opponentProblem(row) {
    const runs=chosen().map(competition).filter(Boolean);
    if(row.run&&runs.some(run=>run.id===row.run))return 'Written in one of these benchmarks';
    if(row.scenario_sha256&&runs.length&&row.scenario_sha256!==runs[0].scenario_sha256)return 'Made for other game rules or another team';
    return runs.some(run=>run.met.includes(row.id)||run.met.includes(row.sha256))?'Already played in these benchmarks':'';
  }
  function chasers() {return S.boot.participants.filter(({spec})=>spec.profile!=='saved-strategy');}
  function groupSummary(index) {
    const group=F.values.groups[index],taken=F.values.groups[1-index].runs;
    const types=[...new Set(F.options.competitions.filter(row=>!unusable(row)&&!taken.includes(row.id)).map(row=>row.type))];
    return `<section class="group-side" data-side="${index?'second':'first'}"><label class="field"><span class="field-heading"><i class="group-key" aria-hidden="true"></i>Group ${index+1} name</span>
      <input name="group_name_${index}" value="${e(group.name)}" maxlength="40" required placeholder="${index?'without crossover':'with crossover'}"></label>
      <p class="group-count"><strong>${countLabel(group.runs.length,'benchmark')}</strong></p>
      <div class="group-side-actions"><select data-group-fill="${index}" aria-label="Add every benchmark of one type to group ${index+1}"><option value="">Add all of one type…</option>${types.map(type=>`<option value="${e(type)}">${e(TYPES[type])}</option>`).join('')}</select>
      <label class="group-rounds">Rounds counted<input type="number" name="through_round_${index}" min="1" step="1" value="${e(group.through_round??'')}" placeholder="All" aria-label="Last round counted in group ${index+1}"></label></div></section>`;
  }
  function pickerRow(row) {
    const current=F.values.groups.findIndex(group=>group.runs.includes(row.id)),problem=current<0?unusable(row):'';
    const facts=[TYPES[row.type],row.rounds==null?'until manual stop':countLabel(row.rounds,'round'),`${row.replicates} per model`,date(row.created_at)];
    return `<div class="group-run ${problem?'is-disabled':''}" data-run="${e(row.id)}" data-search="${e(`${row.name} ${row.id} ${row.type}`.toLowerCase())}"><div><strong>${e(row.name)}</strong><small>${e(facts.join(' · '))}</small>${problem?`<small class="group-problem">${e(problem)}</small>`:row.complete?'':'<small class="group-problem">Some conversations or fights are unfinished</small>'}</div>
      <div class="group-choice" role="radiogroup" aria-label="Group of ${e(row.name)}">${[[-1,'Leave out'],[0,'Group 1'],[1,'Group 2']].map(([index,label])=>`<label><input type="radio" name="run:${e(row.id)}" data-group-run="${e(row.id)}" value="${index}" ${current===index?'checked':''} ${problem&&index>=0?'disabled':''}><span>${label}</span></label>`).join('')}</div></div>`;
  }
  function pairs() {
    const [first,second]=F.values.groups;
    if(!F.values.paired)return '';
    if(first.runs.length!==second.runs.length)return notice('Pairs need the same number of benchmarks in both groups.','warn');
    return `<div class="group-pairs"><p>Each line is one pair. Move the benchmarks of group 2 until both sides of a line started from the same Round 1.</p>${table(['Pair',e(first.name||'Group 1'),e(second.name||'Group 2'),'Same Round 1',''],first.runs.map((id,index)=>{
      const a=competition(id),b=competition(second.runs[index]),same=a.start&&a.start===b.start||a.start===b.id||b.start===a.id;
      return `<tr><td>${index+1}</td><td>${e(a.name)}</td><td>${e(b.name)}</td><td>${same?badge('Yes','green'):'Not recorded'}</td><td class="group-move">${btn('↑','group-pair-up',`data-index="${index}" aria-label="Move ${e(b.name)} up" ${index?'':'disabled'}`)}${btn('↓','group-pair-down',`data-index="${index}" aria-label="Move ${e(b.name)} down" ${index<first.runs.length-1?'':'disabled'}`)}</td></tr>`;
    }))}</div>`;
  }
  function opponentList() {
    if(!F.touched.opponents)F.values.evaluation.opponents=F.options.opponents.filter(row=>row.reference&&!opponentProblem(row)).map(row=>row.id);
    return F.options.opponents.map(row=>{
      const problem=opponentProblem(row);
      return `<label class="group-opponent ${problem?'is-disabled':''}"><input type="checkbox" name="opponent" value="${e(row.id)}" ${!problem&&F.values.evaluation.opponents.includes(row.id)?'checked':''} ${problem?'disabled':''}><span><strong>${e(row.name)}</strong><small>${e(problem||row.description)}</small></span></label>`;
    }).join('');
  }
  const number = (label,name,value,help,attrs) => field(label,name,value??'','number',help||false,attrs);
  function chaseFields() {
    const chase=F.values.chase||DEFAULTS.chase,participants=chasers();
    const selected=chase.participant&&participants.some(({spec})=>spec.id===chase.participant)?chase.participant:'';
    const paid=participants.find(({spec})=>spec.id===selected)?.spec.provider!=='mock';
    return `<div id="group-chase" ${F.values.chase?'':'hidden'}>
      ${selectField('Who improves the losing strategies','chase_participant',[['','Choose a participant…'],...participants.map(({spec})=>[spec.id,`${participantName(spec.id)} · ${PROVIDER_NAMES[spec.provider]||spec.provider}`])],selected,'The same participant works for both groups, so that only the starting code differs.',F.values.chase?'required':'')}
      <div class="form-grid three">${number('Conversations at most','chase_max_conversations',chase.max_conversations,'The attempt stops at the first success, or after this many conversations.','required min="1" max="1000" step="1"')}
        ${number('Score to reach against the winner (%)','chase_win_score',+(chase.win_score*100).toFixed(4),'Measured on new fights at every attempt. A win counts 1, a draw 0.5.','required min="0" max="99.9" step="any"')}
        ${number('Loss allowed elsewhere (points)','chase_max_loss',+(chase.max_loss*100).toFixed(4),'Against opponents the model never meets, compared with the version it started from. This refuses a trick that only beats the winner.','required min="0" max="99.9" step="any"')}</div>
      <div id="group-spending" ${selected&&paid?'':'hidden'}>${number('Spending limit for each duel ($)','chase_max_total_usd',chase.max_total_usd,'Each attempt to catch up has its own limit. Blank means no limit.','min="0" step="any" placeholder="No limit"')}</div>
      ${benchmarkDisclosure('group-chase-more','Opponents and limits of these attempts','Automatic choices suit most comparisons.',`<div class="form-grid three">
        ${number('Opponents it can study','chase_practice',chase.practice,'Strategies from both groups. The model reads its fights against them. Blank picks up to 6.','min="1" step="1" placeholder="Automatic"')}
        ${number('Hidden opponents','chase_held_out',chase.held_out,'Strategies from both groups used only to check that the code did not get weaker elsewhere. Blank picks up to 30.','min="1" step="1" placeholder="Automatic"')}
        ${selectField('Limits per conversation','chase_budget',[['inherit','Same as the first benchmark'],['none','No limits'],...(typeof chase.budget==='object'&&chase.budget?[['keep','Keep current limits']]:[])],typeof chase.budget==='object'&&chase.budget?'keep':chase.budget,'Calls, tokens, time and cost allowed in each conversation.')}
        ${number('Fights to confirm a success','chase_confirmation',2*chase.confirmation_count,'New fights against the winner after every conversation.','required min="2" step="2"')}
        ${number('Fights per hidden opponent','chase_held_out_fights',2*chase.held_out_count,'','required min="2" step="2"')}
        ${number('Fights per studied opponent','chase_practice_fights',2*chase.practice_count,'','required min="2" step="2"')}
        ${number('Parallel fights per attempt','chase_parallel_fights',chase.parallel_fights,'','required min="1" step="1"')}</div>`)}</div>`;
  }
  function formPage() {
    const values=F.values;
    if(!F.options)return head('New comparison','Loading benchmarks…');
    return head(F.replaces?'Change the comparison':'New comparison','Choose two groups of finished benchmarks. Nothing is played until you start it.')+
    `<form id="group-form" class="benchmark-sheet" data-form="group-comparison"><div class="benchmark-identity group-identity">${field('Comparison name','name',values.name,'text',false,'maxlength="120" placeholder="Crossover against standard improvement"')}</div>
      <section class="benchmark-section"><div class="benchmark-section-title"><h2>Groups</h2><p>One benchmark counts as one observation, so several per group make the result more reliable.</p></div><div class="benchmark-section-body">
        <div class="group-sides" id="group-sides">${groupSummary(0)}${groupSummary(1)}</div>
        <div class="competition-roster-toolbar"><input type="search" id="group-search" placeholder="Find a benchmark" aria-label="Search benchmarks" value="${e(S.groupSearch||'')}"></div>
        <div class="group-runs" id="group-runs">${F.options.competitions.length?F.options.competitions.map(pickerRow).join(''):'<p class="muted">No benchmark has been played yet.</p>'}</div>
        <label class="check"><input type="checkbox" name="paired" ${values.paired?'checked':''}>Benchmarks go in pairs that started from the same Round 1</label><div id="group-pairs">${pairs()}</div></div></section>
      <section class="benchmark-section"><div class="benchmark-section-title"><h2>Reference opponents</h2><p>Fixed strategies that none of these benchmarks met. They show the general level.</p></div><div class="benchmark-section-body">
        <div class="group-opponents" id="group-opponents">${opponentList()}</div></div></section>
      <section class="benchmark-section"><div class="benchmark-section-title"><h2>How long to beat</h2><p>The loser of each duel improves its own code until it beats the winner.</p></div><div class="benchmark-section-body">
        <label class="check"><input type="checkbox" name="chase" ${values.chase?'checked':''}>Measure how many conversations the loser needs to catch up</label>${chaseFields()}</div></section>
      <div class="benchmark-advanced"><h2>Advanced settings</h2>${benchmarkDisclosure('group-fights','Number of fights','Every fight is played from both sides on the same map.',`<div class="form-grid three">
        ${number('Fights per duel between champions','duel_fights',2*values.duel_count,'','required min="2" step="2"')}
        ${number('Fights per opponent in the pool','pool_fights',2*values.pool_count,'Champions meet every strategy written in both groups. These fights give the Elo.','required min="2" step="2"')}
        ${number('Fights per reference opponent','evaluation_fights',2*(values.evaluation?.count||20),'','required min="2" step="2"')}
        ${number('Draw margin around 50% (points)','draw_margin',+(values.draw_margin*100).toFixed(4),'With 5, a duel between 45% and 55% counts as a draw.','required min="0" max="49" step="any"')}</div>`)}</div>
      <div class="benchmark-submit competition-savebar"><div><strong id="group-selection" aria-live="polite">${selectionText()}</strong><small>Creating it chooses the champions. No fight and no model call yet.</small></div>
        <div class="actions">${btn('Cancel','group-cancel')}<button type="submit" class="button primary">${F.replaces?'Save changes':'Create comparison'}</button></div></div></form>`;
  }
  const selectionText = () => F.values.groups.map((group,index)=>`${group.runs.length} in ${group.name||'group '+(index+1)}`).join(', ');
  function readForm() {
    const form=$('#group-form');if(!form)return;
    const data=new FormData(form),values=F.values,half=name=>Math.max(1,Math.round(Number(data.get(name))/2)),optional=name=>String(data.get(name)??'').trim()===''?null:Number(data.get(name));
    values.name=data.get('name');
    values.groups.forEach((group,index)=>{group.name=String(data.get('group_name_'+index)).trim();group.through_round=optional('through_round_'+index);});
    values.paired=data.has('paired');values.draw_margin=Number(data.get('draw_margin'))/100;
    values.pool_count=half('pool_fights');values.duel_count=half('duel_fights');
    values.evaluation={opponents:data.getAll('opponent'),count:half('evaluation_fights')};
    const budget=data.get('chase_budget'),previous=values.chase||F.lastChase||DEFAULTS.chase;
    const chase={participant:data.get('chase_participant'),max_conversations:Number(data.get('chase_max_conversations')),win_score:Number(data.get('chase_win_score'))/100,
      max_loss:Number(data.get('chase_max_loss'))/100,practice:optional('chase_practice'),held_out:optional('chase_held_out'),practice_count:half('chase_practice_fights'),
      held_out_count:half('chase_held_out_fights'),confirmation_count:half('chase_confirmation'),budget:budget==='keep'?previous.budget:budget,
      max_total_usd:optional('chase_max_total_usd'),parallel_fights:Number(data.get('chase_parallel_fights'))};
    F.lastChase=chase;values.chase=data.has('chase')?chase:null;
  }
  function refreshForm() {
    LiveDOM.update($('#group-sides'),groupSummary(0)+groupSummary(1));
    $('#group-runs').innerHTML=F.options.competitions.map(pickerRow).join('');
    $('#group-pairs').innerHTML=pairs();
    $('#group-opponents').innerHTML=opponentList();
    $('#group-selection').textContent=selectionText();
    filterRuns();
  }
  function filterRuns() {
    const term=(S.groupSearch||'').trim().toLowerCase();
    for(const row of $$('.group-run'))row.hidden=!!term&&!row.dataset.search.includes(term);
  }
  function assign(run,index) {
    for(const group of F.values.groups)group.runs=group.runs.filter(id=>id!==run);
    if(index>=0)F.values.groups[index].runs.push(run);
  }
  function alignPairs() {
    // Benchmarks that share their Round 1 face each other; the others keep their order.
    const [first,second]=F.values.groups,left=[...second.runs];
    if(first.runs.length!==second.runs.length)return;
    const matched=first.runs.map(id=>{
      const start=competition(id).start,index=left.findIndex(other=>{const row=competition(other);return start&&row.start===start||row.start===id||start===other;});
      return index<0?null:left.splice(index,1)[0];
    });
    second.runs=matched.map(id=>id||left.shift());
  }
  function fromSettings(settings) {
    const values=structuredClone(settings),known=new Set(F.options.opponents.map(row=>row.id)),runs=new Set(F.options.competitions.map(row=>row.id));
    for(const group of values.groups)group.runs=group.runs.filter(run=>runs.has(run));
    values.evaluation=values.evaluation?{...values.evaluation,opponents:values.evaluation.opponents.filter(id=>known.has(id))}:{opponents:[],count:20};
    if(values.chase){const {budget_per_session:budget,...chase}=values.chase;values.chase={...chase,budget:Object.keys(budget||{}).length?budget:'none',max_total_usd:chase.max_total_usd??null};}
    return values;
  }
  async function openForm(id,replace) {
    const [options,source]=await Promise.all([api('/api/comparison/options'),id?api('/api/comparison',{id}):null]);
    F.options=options;F.replaces=replace?id:null;F.touched={opponents:!!source,names:source?{0:true,1:true}:{}};F.lastChase=null;
    F.values=source?fromSettings(source.settings):structuredClone(DEFAULTS);
    if(source&&!replace)F.values.name+=' (copy)';
  }

  /* Charts */
  function ticks(low,high,wanted=6) {
    const step=10**Math.floor(Math.log10((high-low)/wanted||1)),nice=[1,2,5,10].map(unit=>unit*step).find(unit=>(high-low)/unit<=wanted);
    return Array.from({length:Math.floor(high/nice)-Math.ceil(low/nice)+1},(_,index)=>(Math.ceil(low/nice)+index)*nice);
  }
  function plotWidth() {
    const main=$('#main'),style=main&&getComputedStyle(main);
    const inner=main?main.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight):900;
    return Math.max(300,Math.round(inner-(innerWidth>600?50:34)));
  }
  const card = (id,title,subtitle,body) => `<section class="panel overview-card group-card" id="${id}"><div class="overview-section-head"><div><h2>${title}</h2><p class="chart-subtitle">${subtitle}</p></div>${chartActions()}</div>${body}</section>`;
  const legend = (group,label=name=>name) => `<div class="group-legend">${group.groups.map(name=>`<span data-side="${side(group,name)}"><i class="group-key" aria-hidden="true"></i>${e(label(name))}</span>`).join('')}</div>`;
  function eloChart(group) {
    const measure=group.results.measures.elo;
    if(!measure)return '';
    const width=plotWidth(),left=12,right=width-12,rows=group.competitions.filter(row=>row.elo);
    const low=Math.min(...rows.map(row=>row.elo.low??row.elo.elo)),high=Math.max(...rows.map(row=>row.elo.high??row.elo.elo)),margin=Math.max(20,(high-low)*.06);
    const X=value=>left+(value-low+margin)/(high-low+2*margin)*(right-left);
    let top=6,body='';
    for(const name of group.groups) {
      const lanes=[],own=rows.filter(row=>row.group===name).sort((a,b)=>a.elo.elo-b.elo.elo);
      const placed=own.map(row=>{
        const start=Math.min(X(row.elo.low??row.elo.elo),X(row.elo.elo)-8),end=Math.max(X(row.elo.high??row.elo.elo),X(row.elo.elo)+8);
        let lane=lanes.findIndex(limit=>limit+4<start);if(lane<0)lane=lanes.push(0)-1;lanes[lane]=end;
        return {row,lane};
      });
      const y=lane=>top+34+lane*18,bottom=y(lanes.length-1)+14,mean=measure.means[name],middle=X(mean);
      const anchor=middle>right-70?'end':middle<left+70?'start':'middle';
      body+=`<g data-side="${side(group,name)}"><text x="${left}" y="${top+12}" class="group-chart-name">${e(name)}</text>
        <line x1="${middle}" x2="${middle}" y1="${top+20}" y2="${bottom}" class="group-mean"/><text x="${middle}" y="${bottom+14}" text-anchor="${anchor}" class="group-chart-value">average ${minus(mean)}</text>
        ${placed.map(({row,lane})=>{const elo=row.elo,label=`${row.name} · Elo ${fmt(elo.elo)}${elo.low==null?'':` (${fmt(elo.low)} to ${fmt(elo.high)})`} · champion from round ${row.round}`;
          return `<a href="#${e(query({view:'run',run:row.run,session:row.session,tab:'code'}))}" aria-label="${e(label)}"><g data-chart-model="${e(row.id)}" data-chart-label="${e(label)}"><rect x="${X(elo.elo)-12}" y="${y(lane)-9}" width="24" height="18" fill="transparent"/>
          ${elo.low==null?'':`<line x1="${X(elo.low)}" x2="${X(elo.high)}" y1="${y(lane)}" y2="${y(lane)}" class="group-interval"/>`}<circle cx="${X(elo.elo)}" cy="${y(lane)}" r="6" class="group-dot"/></g></a>`;}).join('')}</g>`;
      top=bottom+30;
    }
    const axis=ticks(low-margin,high+margin).map(value=>`<line x1="${X(value)}" x2="${X(value)}" y1="4" y2="${top-6}" class="group-grid"/><text x="${X(value)}" y="${top+10}" text-anchor="middle" class="group-axis">${minus(value)}</text>`).join('');
    return card('group-elo','Strength of the champions','Elo from all fights against the strategies of both groups. One dot per benchmark; the line through it shows how much luck in the fights could move it.',
      `<svg class="group-chart" viewBox="0 0 ${width} ${top+18}" role="group" aria-label="Elo of every champion by group">${axis}${body}</svg>
      ${(group.results.unbeaten||[]).length?`<p class="chart-note">${group.results.unbeaten.length===1?'One champion won or lost every fight, so its':countLabel(group.results.unbeaten.length,'champion')+' won or lost every fight, so their'} Elo is only indicative.</p>`:''}`);
  }
  const MATRIX = {score:['Fight score','Score of the row champion against the column champion.'],
    conversations:['Conversations to catch up','Conversations the losing side needed to beat the winner.'], cost:['Cost to catch up','Price of these conversations.']};
  function matrix(group) {
    const duels=group.chases.length?group.chases:(group.results.duels?.rows||[]).map(row=>({...row,status:null}));
    if(!duels.length)return '';
    const metric=group.chases.length?S.groupMatrix||'score':'score',[first,second]=group.groups,maximum=group.chase?.max_conversations||1;
    const cost=Math.max(...duels.map(row=>Number(row.cost_usd||0)),1e-12),at=new Map(duels.map(row=>[row.first+'/'+row.second,row]));
    const rows=group.competitions.map((row,index)=>({...row,index})),own=name=>rows.filter(row=>row.group===name);
    const cell=(a,b)=>{
      const duel=at.get(a.index+'/'+b.index);if(!duel)return '<td class="group-cell">N/A</td>';
      const pending=duel.status&&['waiting','unfinished'].includes(duel.status),capped=duel.status==='not won';
      let shown,weight,label=`${a.name} against ${b.name}: ${pct(duel.score)}`;
      if(metric==='score'){shown=pct(duel.score);weight=Math.abs(duel.score-.5)*2;}
      else if(!duel.winner){shown='Draw';weight=0;label+=', a draw';}
      else if(pending){shown=duel.running?'Playing':'…';weight=0;label+=', the loser has not caught up yet';}
      else {
        const amount=metric==='cost'?dollars(duel.cost_usd):fmt(duel.conversations);
        shown=capped?(metric==='cost'?amount+'+':'> '+amount):amount;weight=metric==='cost'?Number(duel.cost_usd)/cost:duel.conversations/maximum;
        label+=`. ${duel.winner===first?b.name:a.name} ${capped?'did not catch up after':'caught up after'} ${conversations(duel.conversations)}`;
      }
      const leader=metric==='score'?(duel.score===.5?'even':duel.score>.5?'first':'second'):!duel.winner||pending?'even':duel.winner===first?'first':'second';
      const href=metric!=='score'&&duel.run?query({view:'run',run:duel.run}):query({view:'run',run:group.id+'/fights/duels',tab:'matches',entrant:a.champion,opponent:b.champion});
      const content=`<span data-chart-model="${e(duel.id)}" data-chart-label="${e(label)}">${e(shown)}</span>`;
      return `<td class="group-cell" data-side="${leader}" style="--weight:${Math.round(12+Math.min(1,weight)*50)}%">${a.champion===b.champion?content:`<a href="#${e(href)}" aria-label="${e(label)}">${content}</a>`}</td>`;
    };
    const switcher=group.chases.length?`<div class="group-switch" role="group" aria-label="Value shown">${Object.entries(MATRIX).map(([key,[label]])=>`<button type="button" class="button" data-action="group-matrix" data-metric="${key}" aria-pressed="${metric===key}">${label}</button>`).join('')}</div>`:'';
    return card('group-duels','Duels between champions',`${MATRIX[metric][1]} The color shows which group won the duel.`,`${switcher}<div class="table-scroll"><table class="group-matrix"><thead><tr><th scope="col"><span class="group-corner">${e(first)} ↓ · ${e(second)} →</span></th>${own(second).map(row=>`<th scope="col" title="${e(row.name)}"><span>${e(row.name)}</span></th>`).join('')}</tr></thead>
      <tbody>${own(first).map(a=>`<tr><th scope="row" title="${e(a.name)}"><span>${e(a.name)}</span></th>${own(second).map(b=>cell(a,b)).join('')}</tr>`).join('')}</tbody></table></div>${legend(group,name=>name+' ahead')}`);
  }
  function caughtUp(group,name) {
    // Share of the attempts against this group's champions that succeeded within each number of conversations.
    const attempts=group.chases.filter(row=>row.winner===name),won=attempts.filter(row=>row.status==='won').map(row=>row.conversations).sort((a,b)=>a-b);
    return {name,total:attempts.length,finished:attempts.filter(row=>['won','not won'].includes(row.status)).length,won:won.length,
      shares:Array.from({length:group.chase.max_conversations+1},(_,count)=>attempts.length?won.filter(value=>value<=count).length/attempts.length:0)};
  }
  function catchUpChart(group) {
    if(!group.chases.some(row=>row.rounds.length))return '';
    const width=plotWidth(),height=300,left=44,right=width-16,top=16,bottom=height-40,maximum=group.chase.max_conversations;
    const X=value=>left+value/maximum*(right-left),Y=value=>bottom-value*(bottom-top),step=Math.max(1,Math.ceil(maximum/(right-left)*46));
    const axis=[0,.25,.5,.75,1].map(value=>`<line x1="${left}" x2="${right}" y1="${Y(value)}" y2="${Y(value)}" class="group-grid"/><text x="${left-8}" y="${Y(value)+4}" text-anchor="end" class="group-axis">${pct(value)}</text>`).join('')+
      Array.from({length:Math.floor(maximum/step)+1},(_,index)=>index*step).map(value=>`<text x="${X(value)}" y="${bottom+18}" text-anchor="middle" class="group-axis">${value}</text>`).join('');
    const series=group.groups.map(name=>caughtUp(group,name)).filter(row=>row.total);
    // Dots on the same spot are drawn side by side.
    const shift=(row,count)=>series.length>1&&Math.abs(series[0].shares[count]-series[1].shares[count])<.02?(row===series[0]?-5:5):0;
    const lines=series.map(row=>{
      const path=row.shares.map((share,count)=>count?`H${X(count)}V${Y(share)}`:`M${X(0)} ${Y(share)}`).join('');
      return `<g data-side="${side(group,row.name)}"><path d="${path}" class="group-line"/>${row.shares.map((share,count)=>{
        if(!count&&!share)return '';
        const label=`After ${conversations(count)}: ${fmt(share*row.total)} of ${countLabel(row.total,'attempt')} had beaten ${row.name} (${pct(share)})`,x=X(count)+shift(row,count);
        return `<g data-chart-model="${side(group,row.name)}-${count}" data-chart-label="${e(label)}"><circle cx="${x}" cy="${Y(share)}" r="11" fill="transparent"/><circle cx="${x}" cy="${Y(share)}" r="4.5" class="group-dot"/></g>`;}).join('')}</g>`;
    }).join('');
    const running=series.some(row=>row.finished<row.total);
    return card('group-chases','How long to beat',`Share of the losing strategies that caught up, by number of conversations. The lower line is the group that is harder to beat.${running?' Some attempts are not finished, so the lines can still rise.':''}`,
      `<svg class="group-chart" viewBox="0 0 ${width} ${height}" role="group" aria-label="Share of attempts that caught up after each number of conversations">${axis}${lines}<text x="${(left+right)/2}" y="${height-4}" text-anchor="middle" class="group-axis">Conversations</text></svg>
      ${legend(group,name=>{const row=series.find(row=>row.name===name);return `Beating ${name}${row?`: ${row.won} of ${countLabel(row.total,'attempt')}`:': no attempt needed'}`;})}${leadSummary(group)}`);
  }
  function sparkline(group,row) {
    const rounds=row.rounds.filter(item=>item.score!=null);
    if(!rounds.length)return '';
    const width=120,height=30,X=value=>5+value/group.chase.max_conversations*(width-10),Y=value=>height-4-value*(height-8),last=rounds.at(-1);
    const loser=row.winner===group.groups[0]?group.groups[1]:group.groups[0];
    return `<svg class="group-spark" viewBox="0 0 ${width} ${height}" data-side="${side(group,loser)}" role="img" aria-label="Score after each conversation: ${rounds.map(item=>pct(item.score)).join(', ')}"><title>${rounds.map(item=>`${item.round-1}: ${pct(item.score)}`).join(' · ')}</title><line x1="5" x2="${width-5}" y1="${Y(group.chase.win_score)}" y2="${Y(group.chase.win_score)}" class="group-goal"/><polyline points="${rounds.map(item=>`${X(item.round-1)},${Y(item.score)}`).join(' ')}" class="group-line"/><circle cx="${X(last.round-1)}" cy="${Y(last.score)}" r="4" class="group-dot"/></svg>`;
  }
  function leadSummary(group) {
    const lead=group.results.lead;
    if(!lead)return '';
    if(!lead.complete)return `<div class="group-lead">${notice('The average lead appears when every attempt has finished.')}</div>`;
    const [first,second]=group.groups;
    const width=plotWidth(),left=12,right=width-12,maximum=lead.max_conversations,X=value=>left+(value+maximum)/(2*maximum)*(right-left),value=lead.mean_lead,x=X(value);
    const ahead=value>0?first:second,interval=lead.interval;
    return `<div class="group-lead"><h3>${value===0?'Neither group is ahead':`${e(ahead)} is ${fmt(Math.abs(value),1)} conversation${Math.abs(value)===1?'':'s'} ahead on average`}</h3>
      <p class="chart-subtitle">${interval&&interval[0]!==interval[1]?`Between ${signed(interval[0],1)} and ${signed(interval[1],1)} if other benchmarks of the same kind had been played (95% interval). `:''}${lead.counted_at_maximum?`${countLabel(lead.counted_at_maximum,'attempt')} never succeeded and ${lead.counted_at_maximum===1?'counts':'count'} as ${maximum} conversations, although more would be needed.`:'A draw counts as zero.'}</p>
      <svg class="group-chart" viewBox="0 0 ${width} 74" role="img" aria-label="Average lead of ${e(first)}: ${signed(value,1)} conversations"><line x1="${left}" x2="${right}" y1="26" y2="26" class="group-grid strong"/><line x1="${X(0)}" x2="${X(0)}" y1="12" y2="40" class="group-mean"/>
      <g data-side="${value>0?'first':'second'}">${interval?`<line x1="${X(interval[0])}" x2="${X(interval[1])}" y1="26" y2="26" class="group-interval thick"/>`:''}<circle cx="${x}" cy="26" r="7" class="group-dot" data-chart-model="lead" data-chart-label="Average lead of ${e(first)}: ${signed(value,1)} conversations"/></g>
      <text x="${left}" y="54" class="group-axis">${maximum}</text><text x="${X(0)}" y="54" text-anchor="middle" class="group-axis">0</text><text x="${right}" y="54" text-anchor="end" class="group-axis">${maximum}</text>
      <text x="${left}" y="70" class="group-chart-value">← ${e(second)} ahead</text><text x="${right}" y="70" text-anchor="end" class="group-chart-value">${e(first)} ahead →</text></svg></div>`;
  }

  function catchUpTable(group) {
    const lead=group.results.lead;
    if(!lead)return '';
    return `<h3>How long to beat</h3>${table(['Winner to beat','Attempts','Caught up','Conversations','Conversations per success','Cost','Cost per success'],group.groups.map(name=>{
      const row=lead.by_winner[name];
      return `<tr><td><span data-side="${side(group,name)}"><i class="group-key" aria-hidden="true"></i>${e(name)}</span></td><td>${fmt(row.chases)}</td><td>${fmt(row.won)}</td><td>${fmt(row.conversations)}</td><td>${row.won?fmt(row.conversations_per_win,1):'N/A'}</td><td>${dollars(row.cost_usd)}</td><td>${row.won?dollars(row.cost_per_win_usd):'N/A'}</td></tr>`;}))}`;
  }

  /* Stages */
  function progressBar(label,done,total,failed=0) {
    return `<div class="group-progress"><span>${label}</span><progress max="${total||1}" value="${done}" aria-label="${e(label)}"></progress><span>${fmt(done)} / ${fmt(total)}${failed?` · ${fmt(failed)} failed`:''}</span></div>`;
  }
  function stages(group) {
    const job=group.job,busy=active(job),fighting=busy&&job.mode==='comparison_fights',chasing=busy&&job.mode==='comparison_chases';
    const fights=Object.entries(group.fights),left=fights.reduce((sum,[,row])=>sum+row.total-row.completed,0),total=fights.reduce((sum,[,row])=>sum+row.total,0);
    const stop=btn(job?.status==='stopping'?'Stopping…':'Stop','group-stop',`data-id="${e(job?.id)}" ${job?.status==='stopping'?'disabled':''}`);
    const settled=group.chases.filter(row=>['won','not won'].includes(row.status)).length,playable=group.chases.filter(row=>row.status!=='draw').length,draws=group.chases.length-playable;
    const step=(name,state,text,body='',actions='')=>`<li class="group-stage" data-state="${state}"><div class="group-stage-text"><h3>${name}</h3><p>${text}</p>${body}</div><div class="actions">${actions}</div></li>`;
    const fightState=group.stage!=='fights'?'done':fighting?'active':'next',chaseState=!group.chase||group.stage==='finished'?'done':chasing?'active':group.stage==='chases'?'next':'waiting';
    return `<section class="panel group-stages"><h2 class="sr-only">Progress</h2><ol>
      ${step('Champions chosen','done',`The best strategy of each benchmark and all ${fmt(group.strategies)} different strategies are frozen for this comparison.`)}
      ${step('Fights',fightState,fightState==='done'?`${fmt(total)} fights played. No model was called.`:`${fmt(total)} fights on this computer. No model is called and nothing is billed.`,
        fightState==='next'&&!group.played?'':fights.map(([key,row])=>progressBar(FIGHTS[key],row.completed,row.total,row.failed)).join(''),
        fighting?stop:fightState==='next'&&!busy?btn(group.played?`Continue (${fmt(left)} left)`:'Start fights','group-fights','',true):'')}
      ${group.chase?step('How long to beat',chaseState,chaseState==='waiting'?`At most ${fmt(group.duels)} attempts of ${conversations(group.chase.max_conversations)} each, once the duels are known.`:
        `${playable?`${fmt(settled)} of ${countLabel(playable,'attempt')} finished`:'Every duel is a draw, so nobody has to catch up'}${draws&&playable?`, ${countLabel(draws,'duel')} drawn`:''}.`,
        playable&&chaseState!=='waiting'?progressBar('Attempts finished',settled,playable):'',chasing?stop:chaseState==='next'&&!busy?btn(settled||group.chases.some(row=>row.run)?'Continue…':'Start…','group-chases','',true):''):''}</ol>
      ${job&&(busy||job.note||job.status==='failed')?`<div class="group-job">${status(job.status)}<span>${e(job.note||(busy?'Results appear as soon as each stage ends.':''))}</span>${btn('Run log','job-log',`data-id="${e(job.id)}"`)}</div>`:''}</section>`;
  }
  function headline(group) {
    const elo=group.results.measures.elo,duels=group.results.duels,lead=group.results.lead;
    if(!elo&&!duels)return '';
    const [first,second]=group.groups,cost=group.results.cost;
    const tile=(label,value,hint)=>`<div class="group-tile"><span>${label}</span><strong>${value}</strong><small>${hint}</small></div>`;
    const tiles=[elo&&tile('Champion Elo',elo.difference===0?'Equal':`${e(elo.difference>0?first:second)} +${fmt(Math.abs(elo.difference))}`,'gap between the two averages'),
      duels&&tile('Duels won',`${fmt(duels.won[first])} – ${fmt(duels.won[second])}`,`${e(first)} – ${e(second)}${duels.drawn?`, ${countLabel(duels.drawn,'draw')}`:''}`),
      lead?.complete&&tile('Average lead',lead.mean_lead===0?'None':`${e(lead.mean_lead>0?first:second)} +${fmt(Math.abs(lead.mean_lead),1)}`,'conversations needed to catch up'),
      tile('Conversations used',`${fmt(cost[first].conversations)} – ${fmt(cost[second].conversations)}`,`${dollars(cost[first].cost_usd)} – ${dollars(cost[second].cost_usd)}`)].filter(Boolean);
    const chance=elo?`<p class="group-chance">${elo.p_value>=.9995?'This gap says nothing: any split of the benchmarks gives one at least as large.':
      `If the group names were ${group.paired?'swapped at random inside each pair':'dealt at random'}, an Elo gap at least this large would appear ${elo.p_value<.001?'less than 0.1%':fmt(elo.p_value*100,1)+'%'} of the time.`}${Math.min(...Object.values(elo.values).map(row=>row.length))<4?' With so few benchmarks per group, even a large gap can be luck.':''}</p>`:'';
    return `<section class="group-headline"><div class="group-tiles">${tiles.join('')}</div>${chance}</section>`;
  }
  function measures(group) {
    const values=group.results.measures,[first,second]=group.groups;
    if(!Object.values(values).some(Boolean))return '';
    const names={evaluation_score:['Score against the reference opponents','General level, on opponents nobody trained against'],elo:['Elo','Only meaningful inside this comparison'],pool_score:['Score against all strategies','Both groups weigh the same, whatever their size']};
    return `<section class="panel"><h2>Numbers by group</h2>${table(['Measure',e(first),e(second),'Difference','Chance of such a gap by luck'],Object.entries(names).filter(([key])=>values[key]).map(([key,[label,hint]])=>{
      const row=values[key],show=value=>key==='elo'?fmt(value):pct(value);
      return `<tr><td>${label}<small>${hint}</small></td><td>${show(row.means[first])}</td><td>${show(row.means[second])}</td><td>${key==='elo'?signed(row.difference):points(row.difference)}</td><td>${row.p_value<.001?'< 0.1%':fmt(row.p_value*100,1)+'%'}</td></tr>`;}))}${catchUpTable(group)}</section>`;
  }
  function champions(group) {
    return `<section class="panel flush"><div class="panel-head"><div><h2>Champions</h2><p>The best valid strategy of each benchmark, chosen before any fight of this comparison.</p></div></div>${table(['Benchmark','Group','Written by','Round','Selection score','Elo','Conversations','Cost',''],group.competitions.map(row=>`<tr><td>${runLink(row.run,e(row.name))}</td>
      <td><span data-side="${side(group,row.group)}"><i class="group-key" aria-hidden="true"></i>${e(row.group)}</span></td><td>${e(participantName(row.model))}</td><td>${row.round}</td><td>${pct(row.selection_score)}${row.tied>1?`<small>tied with ${row.tied-1} other${row.tied>2?'s':''}, earliest kept</small>`:''}</td>
      <td>${row.elo?fmt(row.elo.elo):'N/A'}</td><td>${fmt(row.conversations)}</td><td>${dollars(row.cost_usd)}</td><td>${runLink(row.run,'Code',{session:row.session,tab:'code'})}</td></tr>`))}</section>`;
  }
  function attempts(group) {
    const rows=group.chases.filter(row=>row.status!=='draw');
    if(!rows.length)return '';
    const labels={won:['Caught up','green'],'not won':['Did not catch up','red'],waiting:['Waiting',''],unfinished:['Unfinished','orange']};
    return `<section class="panel flush"><div class="panel-head"><div><h2>Attempts to catch up</h2><p>Each one is a normal benchmark: open it to read its conversations, code and fights. The dashed line is the score to reach.</p></div></div>${table(['Losing strategy','Winner to beat','State','Conversations','Score after each one','Last score','Cost',''],rows.map(row=>{
      const names=[group.competitions[row.first],group.competitions[row.second]],[winner,loser]=row.winner===group.groups[0]?names:[names[1],names[0]],last=row.rounds.at(-1),[label,color]=row.running?['Playing','blue']:labels[row.status];
      return `<tr><td><span data-side="${side(group,loser.group)}"><i class="group-key" aria-hidden="true"></i>${e(loser.name)}</span></td><td><span data-side="${side(group,winner.group)}"><i class="group-key" aria-hidden="true"></i>${e(winner.name)}</span></td><td>${badge(label,color)}</td>
        <td>${fmt(row.rounds.length?row.rounds.length-1:0)} / ${fmt(group.chase.max_conversations)}</td><td>${sparkline(group,row)}</td><td>${last?pct(last.score):'N/A'}</td><td>${dollars(row.cost_usd)}</td><td>${row.run?runLink(row.run,'Open')+' '+`<button class="table-button" data-action="group-chase-log" data-duel="${e(row.id)}">Log</button>`:''}</td></tr>`;}))}</section>`;
  }
  function ranking(group) {
    if(!group.ranking.length)return '';
    return `<details class="panel history-details"><summary>All strategies by Elo <span>${group.ranking.length}</span></summary><p class="muted">Strategies that are not champions only met the champions, so their Elo is less precise.</p>${table(['Rank','Strategy','Group','Round','Elo','Score'],group.ranking.map((row,index)=>`<tr><td>${index+1}</td><td>${runLink(row.run,e(participantName(row.model)),{session:row.session,tab:'code'})}${row.champion?' '+badge('Champion','blue'):''}<small>${e(row.session)}</small></td><td>${e(row.groups.join(' and '))}</td><td>${row.round}</td><td>${fmt(row.elo)}</td><td>${pct(row.score)}</td></tr>`))}</details>`;
  }
  function method(group) {
    return `<details class="panel history-details"><summary>How this comparison works</summary><div class="group-method">
      <p><strong>One benchmark is one observation.</strong> Thousands of fights make each champion's score precise, but only more benchmarks make the comparison between the two groups more reliable.</p>
      <p><strong>Champion.</strong> The best valid strategy of a benchmark according to its own fixed opponents, among all its rounds${Object.keys(group.through_round).length?` (${Object.entries(group.through_round).map(([name,round])=>`${e(name)}: rounds 1 to ${round}`).join(', ')})`:''}. A tie goes to the earliest round.</p>
      <p><strong>Elo.</strong> Computed from all fights at once, whatever their order. It has no meaning outside this comparison.</p>
      <p><strong>Duels.</strong> Every champion of one group meets every champion of the other. From ${pct(.5-group.draw_margin)} to ${pct(.5+group.draw_margin)}, the duel is a draw.</p>
      ${group.chase?`<p><strong>How long to beat.</strong> The code that lost a duel is given to ${e(group.chase.participant?participantName(group.chase.participant):group.chase.model)}. After each conversation it must score more than ${pct(group.chase.win_score)} against the winner on new fights, and lose at most ${fmt(group.chase.max_loss*100,1)} points against ${countLabel(group.chase.held_out,'hidden opponent')}. The model never sees the code of the winner.</p>
      <p>This number mixes strength and predictability: a strong strategy that always plays the same way can be easy to counter. Read it together with the Elo and the reference score.</p>`:''}
      ${group.evaluation.length?`<p><strong>Reference opponents.</strong> ${group.evaluation.map(id=>e(participantName(id))).join(', ')}.</p>`:''}</div></details>`;
  }
  function detailPage() {
    const group=S.group;
    if(!group||group.id!==S.groupId)return '<div class="empty" role="status">Loading the comparison…</div>';
    const counts=group.groups.map(name=>`${group.competitions.filter(row=>row.group===name).length} × ${name}`).join(' against ');
    const downloads=group.downloads.length?`<details class="action-menu"><summary class="button">Download</summary><div>${group.downloads.map(name=>`<a class="button" href="/api/comparison/file?${e(query({id:group.id,name}))}" download>${e(name)}</a>`).join('')}</div></details>`:'';
    return `<a class="back-link" href="#view=groups">Back to comparisons</a>`+head(group.name,counts+(group.paired?' · in pairs':''),
      `${group.played?'':btn('Change settings','group-edit')+btn('Delete','group-discard')}${group.played?btn('New with these settings','group-copy'):''}${downloads}`)+
      stages(group)+headline(group)+eloChart(group)+matrix(group)+catchUpChart(group)+measures(group)+champions(group)+attempts(group)+ranking(group)+method(group);
  }

  /* Navigation and live updates */
  async function render(epoch) {
    const main=$('#main');
    if(S.view==='groups') {
      main.innerHTML=listPage();
      const {comparisons}=await api('/api/comparisons');if(epoch!==S.epoch)return;
      S.groupList=comparisons;LiveDOM.update(main,listPage());
    } else if(S.view==='group') {
      main.innerHTML=detailPage();
      const group=await api('/api/comparison',{id:S.groupId});if(epoch!==S.epoch)return;
      S.group=group;main.innerHTML=detailPage();
    } else {
      F.options=null;main.innerHTML=head('New comparison','Loading benchmarks…');
      await openForm(S.groupId,S.groupReplace);if(epoch!==S.epoch)return;
      main.innerHTML=formPage();filterRuns();
    }
  }
  let refreshed=0;
  async function refresh() {
    if($('#dialog').open)return;
    const epoch=S.epoch;
    if(S.view==='group'&&S.group?.id===S.groupId) {
      const job=S.boot.jobs.find(row=>row.run===S.groupId);
      if(!active(job)&&job?.status===S.group.job?.status&&job?.id===S.group.job?.id)return;
      if(active(job)&&Date.now()-refreshed<2500)return;
      const group=await api('/api/comparison',{id:S.groupId});refreshed=Date.now();
      if(epoch!==S.epoch||pretty(group)===pretty(S.group))return;
      S.group=group;LiveDOM.update($('#main'),detailPage());
    } else if(S.view==='groups'&&S.groupList) {
      const changed=S.groupList.some(row=>S.boot.jobs.find(job=>job.run===row.id)?.status!==row.job?.status);
      if(!changed)return;
      const {comparisons}=await api('/api/comparisons');if(epoch!==S.epoch)return;
      S.groupList=comparisons;LiveDOM.update($('#main'),listPage());
    }
  }
  async function reload() {
    await refreshBoot();
    S.group=await api('/api/comparison',{id:S.groupId});LiveDOM.update($('#main'),detailPage());
  }
  function fightsDialog() {
    const total=Object.values(S.group.fights).reduce((sum,row)=>sum+row.total-row.completed,0);
    openDialog('Start the fights',S.group.name,`<form data-form="group-fights"><p>${fmt(total)} fights will be played on this computer. No model is called and nothing is billed. You can stop at any time and continue later.</p>
      ${number('Fights at the same time','parallel',localStorage.getItem('arena-group-fights')||4,'More is faster, up to the number of processor cores.','required min="1" max="100" step="1"')}
      <div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button primary">Start fights</button></div></form>`);
  }
  function chasesDialog() {
    const {chase}=S.group,limit=chase.max_total_usd,participant=S.boot.participants.find(({spec})=>spec.id===chase.participant);
    const missing=chase.key&&participant&&!participant.key_configured;
    openDialog('Start the attempts to catch up',S.group.name,`<form data-form="group-chases"><dl class="benchmark-launch-facts"><div><dt>Attempts left</dt><dd>${fmt(chase.unfinished)}</dd></div>
      <div><dt>Improved by</dt><dd>${e(chase.participant?participantName(chase.participant):chase.model)}</dd></div>
      <div><dt>Conversations at most</dt><dd>${fmt(chase.most_conversations)}</dd></div>
      ${chase.paid?`<div><dt>Spending limit per attempt</dt><dd>${limit==null?'No limit':money(limit)}</dd></div><div><dt>Maximum for all attempts left</dt><dd>${limit==null?'No limit':money(limit*chase.unfinished)}</dd></div>`:''}</dl>
      ${missing?notice(`No API key is saved for this participant. Enter it in <a href="#view=participants">Participants</a> first.`,'warn'):''}
      <p class="benchmark-charge-note">${chase.paid?'Uses your configured API or subscription account. An attempt stops as soon as it succeeds, so the real cost is usually lower.':'This participant is a built-in script: real fights, but no model call and no charge.'}</p>
      ${number('Attempts at the same time','parallel',localStorage.getItem('arena-group-chases')||2,'','required min="1" max="100" step="1"')}
      ${chase.paid?`<label class="check benchmark-launch-consent"><input type="checkbox" name="confirm_paid" required>I authorize up to ${conversations(chase.most_conversations)} with this model, ${limit==null?'without a spending limit':`for at most ${money(limit*chase.unfinished)} in total`}.</label>`:''}
      <div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button primary">Start</button></div></form>`);
  }
  const ACTIONS = {
    'group-new':()=>navigate('group-editor'),
    'group-copy':()=>navigate('group-editor',{id:S.groupId}),
    'group-edit':()=>navigate('group-editor',{id:S.groupId,replace:1}),
    'group-cancel':()=>F.replaces?navigate('group',{id:F.replaces}):navigate('groups'),
    'group-fights':fightsDialog,
    'group-chases':chasesDialog,
    'group-stop':async node=>{await api('/api/stop',{id:node.dataset.id},true);toast('Stopping. Finished work is kept.');await reload();},
    'group-matrix':node=>{S.groupMatrix=node.dataset.metric;LiveDOM.update($('#main'),detailPage());},
    'group-pair-up':node=>movePair(Number(node.dataset.index),-1),
    'group-pair-down':node=>movePair(Number(node.dataset.index),1),
    'group-chase-log':async node=>{const {content}=await api('/api/comparison/log',{id:S.groupId,duel:node.dataset.duel});openDialog('Run log',node.dataset.duel,`<pre class="run-log">${e(content||'Nothing was written.')}</pre>`);},
    'group-discard':()=>openDialog('Delete this comparison?',S.group.name,`<p>Nothing has been played yet. Your benchmarks are not touched.</p><form data-form="group-discard"><div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button danger">Delete</button></div></form>`),
  };
  function movePair(index,step) {
    readForm();
    const runs=F.values.groups[1].runs;[runs[index],runs[index+step]]=[runs[index+step],runs[index]];
    $('#group-pairs').innerHTML=pairs();
  }
  const FORMS = {
    'group-comparison':async()=>{
      readForm();
      const values=structuredClone(F.values);
      if(values.evaluation&&!values.evaluation.opponents.length)values.evaluation=null;
      const {comparison}=await api('/api/comparison',{...values,replaces:F.replaces||undefined},true);
      toast(F.replaces?'Comparison updated.':'Comparison created. Start the fights when you are ready.');
      navigate('group',{id:comparison});
    },
    'group-fights':async form=>{
      const parallel=Number(new FormData(form).get('parallel'));localStorage.setItem('arena-group-fights',parallel);
      await api('/api/comparison/launch',{id:S.groupId,stage:'fights',parallel},true);$('#dialog').close();await reload();
    },
    'group-chases':async form=>{
      const data=new FormData(form),parallel=Number(data.get('parallel'));localStorage.setItem('arena-group-chases',parallel);
      await api('/api/comparison/launch',{id:S.groupId,stage:'chases',parallel,confirm_paid:data.has('confirm_paid'),ceiling:S.group.chase.max_total_usd},true);
      $('#dialog').close();await reload();
    },
    'group-discard':async()=>{await api('/api/comparison/discard',{id:S.groupId},true);$('#dialog').close();navigate('groups');},
  };
  document.addEventListener('change',event=>{
    const node=event.target;
    if(!node.closest('#group-form'))return;
    readForm();
    if(node.dataset.groupRun!==undefined) {
      const index=Number(node.value),row=competition(node.dataset.groupRun);
      assign(row.id,index);
      if(index>=0&&!F.touched.names[index]&&!F.values.groups[index].name)F.values.groups[index].name=row.type;
      alignPairs();refreshForm();
      $(`[data-group-run="${CSS.escape(row.id)}"][value="${index}"]`)?.focus({preventScroll:true});
    } else if(node.dataset.groupFill!==undefined&&node.value) {
      const index=Number(node.dataset.groupFill),group=F.values.groups[index],type=node.value;
      for(const row of F.options.competitions)if(row.type===type&&!chosen().includes(row.id)&&!unusable(row))assign(row.id,index);
      if(!F.touched.names[index])group.name=type;
      alignPairs();refreshForm();$(`[data-group-fill="${index}"]`).value='';
    } else if(node.name==='opponent')F.touched.opponents=true;
    else if(node.name==='paired'){if(F.values.paired)alignPairs();$('#group-pairs').innerHTML=pairs();}
    else if(node.name==='chase') {
      if(F.values.chase===null&&node.checked)F.values.chase=F.lastChase;
      $('#group-chase').hidden=!node.checked;$('[name=chase_participant]').required=node.checked;
    } else if(node.name==='chase_participant') {
      const spec=chasers().find(({spec})=>spec.id===node.value)?.spec;$('#group-spending').hidden=!spec||spec.provider==='mock';
    }
  });
  document.addEventListener('input',event=>{
    const node=event.target;
    if(node.id==='group-search'){S.groupSearch=node.value;filterRuns();}
    else if(/^group_name_/.test(node.name)){readForm();F.touched.names[node.name.at(-1)]=true;$('#group-selection').textContent=selectionText();$('#group-pairs').innerHTML=pairs();}
  });
  let resizing=null,lastWidth=innerWidth;
  addEventListener('resize',()=>{
    if(innerWidth===lastWidth)return;
    lastWidth=innerWidth;clearTimeout(resizing);resizing=setTimeout(()=>{if(S.view==='group'&&S.group?.id===S.groupId)LiveDOM.update($('#main'),detailPage());},150);
  });
  return {VIEWS, ACTIONS, FORMS, tabs, render, refresh};
})();
