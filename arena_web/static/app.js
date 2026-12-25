"use strict";
const $ = (q, root = document) => root.querySelector(q);
const $$ = (q, root = document) => [...root.querySelectorAll(q)];
const e = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const pretty = (value) => JSON.stringify(value, null, 2);
const fmt = (v, digits = 0) =>
  v == null
    ? "N/A"
    : Number(v).toLocaleString("en-US", { maximumFractionDigits: digits });
const pct = (v) => (v == null ? "N/A" : fmt(v * 100, 1) + "%");
const money = (v) => (v == null ? "Unknown" : "$" + fmt(v, 6));
let chartPriceDigits=(()=>{const value=localStorage.getItem('arena-chart-price-decimals');return value!==null&&/^[0-8]$/.test(value)?Number(value):null;})();
function chartMoney(value) {
  if(value==null)return 'Unknown';
  if(chartPriceDigits===null) {
    const size=Math.abs(Number(value));
    return size>0&&size<1e-12?'$'+Number(value).toExponential(2):'$'+fmt(value,Math.min(12,Math.max(6,1-Math.floor(Math.log10(size||1)))));
  }
  const unit=10**-chartPriceDigits;
  if(value>0&&value<unit/2)return '<$'+fmt(unit,chartPriceDigits);
  return '$'+fmt(value,chartPriceDigits);
}
function chartPriceControl() {
  return `<label class="field">Price decimals<select data-chart-price-decimals aria-label="Price decimals"><option value="auto" ${chartPriceDigits===null?'selected':''}>Automatic</option>${Array.from({length:9},(_,n)=>`<option value="${n}" ${chartPriceDigits===n?'selected':''}>${n}</option>`).join('')}</select></label>`;
}
function niceChartScale(maximum,count=4,{integer=false,minStep=0}={}) {
  maximum=Number.isFinite(maximum)&&maximum>0?maximum:1;
  const raw=maximum/count,power=10**Math.floor(Math.log10(raw));
  let step=[1,2,5,10].map(n=>n*power).find(n=>n>=raw*(1-1e-12))||10*power;
  step=Math.max(step,minStep,integer&&maximum>=1?1:0);
  const intervals=Math.ceil(maximum/step-1e-12),digits=Math.min(12,Math.max(0,-Math.floor(Math.log10(step))));
  const clean=value=>Number(value.toPrecision(14));
  return {max:clean(intervals*step),step,digits,ticks:Array.from({length:intervals+1},(_,i)=>clean(i*step))};
}
const date = (v) =>
  v
    ? new Date(v * 1000).toLocaleString("en-US", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "N/A";
const COLORS = [
  "#5278e5",
  "#c18a4f",
  "#8f75c8",
  "#3e9b87",
  "#cb718b",
  "#7e91ad",
];
// More series than the original six-color palette, with no cyclic reuse.
const SERIES_COLORS=['#3568c0','#b3482c','#16826a','#9255ac','#b27b0a','#c13e79','#397d94','#647824','#783f93','#99613d','#277947','#7759d4','#bd5915','#a43240','#477aaf','#736b36','#3d6973','#ad6889','#6b52a0','#43855b'];
function seriesColor(index) {return SERIES_COLORS[index]||`hsl(${(index*137.508)%360} 58% ${index%2?38:48}%)`;}
let chartHover=null,chartTooltip=null;
function clearChartHover() {
  if(chartHover)for(const item of chartHover.querySelectorAll('[data-chart-model]'))item.classList.remove('chart-dimmed','chart-selected');
  chartHover=null;if(chartTooltip)chartTooltip.hidden=true;
}
function showChartHover(target,event) {
  target.removeAttribute('title');for(const title of target.querySelectorAll('title,[title]')){if(title.tagName.toLowerCase()==='title')title.remove();else title.removeAttribute('title');}
  const scope=target.closest('.resource-chart,.overview-card,.comparison-chart,.panel');
  if(!scope)return;
  if(chartHover!==scope)clearChartHover();chartHover=scope;
  for(const item of scope.querySelectorAll('[data-chart-model]')) {
    const selected=item.dataset.chartModel===target.dataset.chartModel;
    item.classList.toggle('chart-dimmed',!selected);item.classList.toggle('chart-selected',selected);
  }
  if(!chartTooltip) {chartTooltip=document.createElement('div');chartTooltip.id='chart-tooltip';chartTooltip.setAttribute('role','tooltip');document.body.append(chartTooltip);}
  const tooltipHost=document.fullscreenElement||document.body;if(chartTooltip.parentNode!==tooltipHost)tooltipHost.append(chartTooltip);
  chartTooltip.textContent=target.dataset.chartLabel||target.dataset.chartModel;chartTooltip.hidden=false;
  const rect=target.getBoundingClientRect(),left=event?.clientX??rect.left,top=event?.clientY??rect.bottom;
  chartTooltip.style.left=`${Math.max(8,Math.min(left+12,innerWidth-chartTooltip.offsetWidth-8))}px`;
  chartTooltip.style.top=`${Math.max(8,Math.min(top+16,innerHeight-chartTooltip.offsetHeight-8))}px`;
}
for(const name of ['pointerover','focusin'])document.addEventListener(name,event=>{
  const target=event.target.closest?.('[data-chart-model]');if(target)showChartHover(target,event.type==='focusin'?null:event);
});
document.addEventListener('click',event=>{
  const mark=event.target.closest?.('svg [data-chart-label]');
  if(mark && !mark.closest('a'))showChartHover(mark);
});
for(const name of ['pointerout','focusout'])document.addEventListener(name,event=>{
  const target=event.target.closest?.('[data-chart-model]');if(target&&!target.contains(event.relatedTarget))clearChartHover();
});
const hiddenChartModels=new Map();
function chartMethod(content, label='How to read this chart') {
  return `<details class="chart-method"><summary>${e(label)}</summary><div>${content}</div></details>`;
}
function chartPlotWidth(node, minimum=320) {
  const style=node?.clientWidth?getComputedStyle(node):null;
  const available=node?.clientWidth-(parseFloat(style?.paddingLeft)||0)-(parseFloat(style?.paddingRight)||0);
  const maximum=node?.closest(':fullscreen,.chart-expanded')?Math.max(innerWidth,available||0):1400;
  return Math.max(minimum,Math.min(maximum,Math.round(available||Math.min(960,innerWidth-(innerWidth>780?300:64)))));
}
function fitVisibleChartPlots() {
  for(const matrix of $$('.overview-matrix-wrap')) {
    const hint=matrix.nextElementSibling;
    if(hint?.matches('.chart-scroll-hint'))hint.hidden=matrix.scrollWidth<=matrix.clientWidth+1;
  }
  const evolution=$('#overview-evolution-chart');
  if(evolution?.checkVisibility() && S.detail) {
    const svg=$('svg[data-plot-width]',evolution);
    if(svg && Number(svg.dataset.plotWidth)!==chartPlotWidth(evolution))
      LiveDOM.update(evolution,overviewEvolutionLines(progressionChartData(S.detail)));
  }
  for(const node of $$('[id$="-resource-chart"]')) {
    const svg=$('svg[data-plot-width]',node);
    if(svg && node.checkVisibility() && Number(svg.dataset.plotWidth)!==chartPlotWidth(node,340))
      LiveDOM.update(node,renderResourceChart(node.id.replace('-resource-chart','')));
  }
  const lengths=$('#fight-lengths');
  const histogram=lengths && $('svg[data-plot-width]',lengths);
  if(histogram && lengths.checkVisibility() && Number(histogram.dataset.plotWidth)!==chartPlotWidth(lengths,480))
    LiveDOM.replace(lengths,fightLengthCard());
  const complexity=$('#complexity-plot'),scatter=complexity && $('svg[data-plot-width]',complexity);
  if(scatter && complexity.checkVisibility() && S.detail && Number(scatter.dataset.plotWidth)!==chartPlotWidth(complexity,340))
    LiveDOM.update(complexity,complexityScatter(overviewData(S.detail),S.complexityMetric||'operations_per_turn',chartPlotWidth(complexity,340)));
  const complexityScroll=complexity && $('.evolution-scroll',complexity),complexityHint=complexity && $('.chart-scroll-hint',complexity);
  if(complexityHint)complexityHint.hidden=complexityScroll.scrollWidth<=complexityScroll.clientWidth+1;
  const lineage=$('#strategy-lineages'),lineageSvg=lineage&&$('svg[data-plot-width]',lineage);
  if(lineageSvg&&lineage.checkVisibility()&&S.detail&&Number(lineageSvg.dataset.plotWidth)!==chartPlotWidth(lineage,640))
    LiveDOM.replace(lineage,lineageChart(S.detail,overviewData(S.detail)));
}
function groupedBarSlot(band, count, index) {
  if(count===1)return {width:band-6,offset:3};
  const width=Math.floor((band-4)/2);
  return {width,offset:1+index*(width+2)};
}
function compactGroupedBars(scope, {forExport=false}={}) {
  let exportWidth=0;
  for(const svg of scope.querySelectorAll('svg[data-bar-layout="grouped"]')) {
    const set=(node,name,value)=>{value=String(value);if(node.getAttribute(name)!==value)node.setAttribute(name,value);};
    const labels=[...svg.querySelectorAll('[data-bar-round-label]')];
    const visible=[...svg.querySelectorAll('rect[data-bar-round]')].filter(bar=>!bar.classList.contains('chart-hidden'));
    const models=new Set(),rounds=new Map();
    for(const bar of visible) {
      const {chartModel,barRound}=bar.dataset;
      models.add(chartModel);
      if(!rounds.has(barRound))rounds.set(barRound,new Map());
      const groups=rounds.get(barRound);
      if(!groups.has(chartModel))groups.set(chartModel,[]);
      groups.get(chartModel).push(bar);
    }
    const L=Number(svg.dataset.barLeft),R=Number(svg.dataset.barRight),gap=24;
    const available=forExport?0:chartPlotWidth(svg.parentElement);
    const band=forExport?24:Math.max(12,Math.min(22,Math.floor((available-L-R-labels.length*gap)/(Math.max(1,labels.length)*Math.max(1,models.size)))));
    const modelCount=forExport?Math.max(0,...[...rounds.values()].map(groups=>groups.size)):models.size;
    const W=Math.max(forExport?220:available,L+R+labels.length*(Math.max(60,modelCount*band)+gap));
    const step=(W-L-R)/Math.max(1,labels.length);
    const viewBox=svg.getAttribute('viewBox').split(/\s+/);viewBox[2]=String(W);
    set(svg,'viewBox',viewBox.join(' '));if(svg.style.minWidth!==W+'px')svg.style.minWidth=W+'px';
    if(forExport) {
      Object.assign(svg.style,{display:'block',width:W+'px',height:'auto',minHeight:'0',maxHeight:'none',margin:'0 auto'});
      exportWidth=Math.max(exportWidth,W);
    } else {
      svg.style.setProperty('--grouped-bar-width',W+'px');
    }
    for(const line of svg.querySelectorAll('[data-bar-grid]'))set(line,'x2',W-R);
    for(const [index,label] of labels.entries()) {
      const groups=rounds.get(label.dataset.barRoundLabel)||new Map();
      const start=L+index*step+(step-groups.size*band)/2;
      set(label,'x',L+(index+.5)*step);
      for(const [slot,bars] of [...groups.values()].entries()) {
        for(const [barIndex,bar] of bars.entries()) {
          const {width,offset}=groupedBarSlot(band,bars.length,barIndex);
          set(bar,'x',start+slot*band+offset);
          set(bar,'width',width);
        }
      }
    }
  }
  return exportWidth;
}
function applyChartVisibility() {
  fitVisibleChartPlots();
  for(const button of $$('[data-action="export-chart"]')) {
    const chart=button.closest('.resource-chart,.overview-card,.comparison-chart,.workspace-chart');
    if(chart&&!chartHasExportData(chart))button.disabled=true;
  }
  for(const scope of document.querySelectorAll('[data-chart-key]')) {
    const hidden=hiddenChartModels.get(scope.dataset.chartKey)||new Set();
    for(const item of scope.querySelectorAll('[data-chart-model]')) {
      item.removeAttribute('title');
      for(const title of item.querySelectorAll('title,[title]')){if(title.tagName.toLowerCase()==='title')title.remove();else title.removeAttribute('title');}
      const legend=!!item.closest('.chart-legend,.overview-legend');
      const off=hidden.has(item.dataset.chartModel);
      item.classList.toggle('chart-hidden',off&&!legend);
      item.classList.toggle('chart-legend-hidden',off&&legend);
      if(legend) {item.setAttribute('role','button');item.setAttribute('tabindex','0');item.setAttribute('aria-pressed',String(!off));item.setAttribute('aria-label',`${off?'Show':'Hide'} ${item.dataset.chartModel}`);}
    }
    compactGroupedBars(scope);
  }
}
window.addEventListener('resize',()=>requestAnimationFrame(applyChartVisibility));
function toggleChartModel(event) {
  const item=event.target.closest?.('.chart-legend [data-chart-model],.overview-legend [data-chart-model]');
  const scope=item?.closest('[data-chart-key]');if(!scope)return;
  event.preventDefault();
  const key=scope.dataset.chartKey,hidden=hiddenChartModels.get(key)||new Set();
  if(hidden.has(item.dataset.chartModel))hidden.delete(item.dataset.chartModel);else hidden.add(item.dataset.chartModel);
  hiddenChartModels.set(key,hidden);clearChartHover();applyChartVisibility();
}
document.addEventListener('click',toggleChartModel);
document.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' ')toggleChartModel(event);});
let chartVisibilityFrame=null;
new MutationObserver(()=>{if(chartVisibilityFrame===null)chartVisibilityFrame=requestAnimationFrame(()=>{chartVisibilityFrame=null;applyChartVisibility();});}).observe(document.documentElement,{childList:true,subtree:true});
const LABELS = {
  submitted: "Submitted",
  running: "Running",
  stopping: "Stopping",
  stopped: "Stopped",
  completed: "Completed",
  failed: "Failed",
  incomplete: "Incomplete",
  interrupted: "Interrupted",
  needs_reconciliation: "Billing reconciliation needed",
  blocked: "Waiting for recovery",
  budget_exhausted: "Budget exhausted",
  no_submission: "No submission",
  generation_failed: "Generation failed",
  provider_unavailable: "API unavailable",
  valid: "Valid",
  invalid: "Invalid",
  script_errors: "Script error events",
  initial: "Initial version",
  control: "Without feedback",
  feedback: "With feedback",
  all: "All reference opponents",
  g0: "Round 1 submissions as opponents",
  controls: "Built-in scripts as opponents",
  timeout: "Timeout",
  engine_error: "Engine error",
};
const generationLabel = (value) =>
  Number(value || 0) === 0
    ? "Round 1: initial strategy"
    : `Round ${Number(value) + 1}: strategy version`;
const text = (v) => LABELS[v] || v || "N/A";
const badge = (label, color = "") =>
  `<span class="badge ${color}">${e(label)}</span>`;
const status = (v) =>
  badge(
    text(v),
    ["submitted", "completed", "valid"].includes(v)
      ? "green"
      : ["running", "stopping"].includes(v)
        ? "blue"
        : [
              "failed",
              "invalid",
              "needs_reconciliation",
              "engine_error",
            ].includes(v)
          ? "red"
          : "orange",
  );
const raw = (value, title = "Full data") =>
  `<details><summary>${e(title)}</summary><pre>${e(pretty(value))}</pre></details>`;
const btn = (label, action, extra = "", primary = false) =>
  `<button class="button ${primary ? "primary" : ""}" data-action="${action}" ${extra}>${label}</button>`;
const head = (title, description, actions = "") =>
  `<div class="page-head"><div><h1>${e(title)}</h1><p>${e(description)}</p></div><div class="actions">${actions}</div></div>`;
const metric = (label, value, hint = "") =>
  `<div class="metric"><span class="label">${e(label)}</span><strong class="value">${e(value)}</strong><span class="hint">${e(hint)}</span></div>`;
const notice = (content, kind = "") =>
  `<div class="notice ${kind}">${content}</div>`;
const empty = (title, description, action = "") =>
  `<div class="empty"><h2>${e(title)}</h2><p>${e(description)}</p>${action}</div>`;
const table = (headers, rows) =>
  `<div class="table-scroll"><table><thead><tr>${headers.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
const FIELD_HELP = {
  name: "Name shown in competition lists and exported reports.",
  id: "Local participant identifier. Previous competitions keep their saved participant configuration.",
  provider:
    "Protocol used to call the model. Mock runs a recorded scripted fixture without API calls.",
  replicates:
    "Independent conversations per participant. Each starts with a fresh history; this measures variation between attempts.",
  generations:
    "Total strategy rounds, including the initial round. Later rounds continue separate feedback and no-feedback tracks after all scheduled fights finish.",
  team_mode:
    "Shared mode fixes every member and item. Participant mode lets each AI choose its members, scripts and equipment under the same rules.",
  max_turns:
    "Maximum match rounds. This limits the game, not how long the model can prepare its strategy.",
  stall_turns:
    "Stalemate rule: the fight ends as a draw when no leek loses or recovers life for this many consecutive turns. Participants are told. Leave empty to always play until the turn limit.",
  input_price:
    "USD per one million input tokens. Used to calculate cost from returned usage; this is a price, not a spending limit.",
  output_price:
    "USD per one million output tokens, including billable reasoning tokens where reported. This is a price, not a spending limit.",
  pricing_date:
    "Date of the prices you entered. The arena does not fetch prices automatically.",
  entity_level:
    "Level shared by all members. Participant-selected equipment cannot require a higher level.",
  entity_life: "Starting health points per member.",
  entity_strength:
    "Strength stat, which affects strength-based effects such as ordinary weapon damage.",
  entity_agility:
    "Critical-hit probability: agility / 1000 (100 agility gives 10%).",
  entity_frequency: "Determines play order: higher frequency acts earlier.",
  entity_wisdom: "Wisdom stat used by healing-related effects.",
  entity_resistance: "Resistance stat used by shield-related effects.",
  entity_science:
    "Increases characteristic buffs such as Protein. A science value of 100 doubles the base strength bonus.",
  entity_magic:
    "Increases poison damage and magic-based debuffs. A magic value of 100 doubles base poison damage.",
  entity_tp:
    "Action points available per member per turn. Weapon and chip costs consume AP.",
  entity_mp:
    "How many movement points this leek receives each turn. Ordinary movement spends one point per traversed cell.",
  entity_cores:
    "Per-turn operation limit is cores × 1,000,000, capped at 2,147,483,647.",
  entity_ram:
    "Also sets the maximum number of equipped chips (one chip per RAM point) in realistic mode. Memory available to each leek script for arrays and objects during a fight, not LLM context. Each RAM stat point permits 8,000,000 tracked 64-bit units (about 64 MB); the generator caps this at 50 points. The Java process has a separate heap limit.",
  team_max_weapons:
    "Additional competition cap. Realistic mode also permits 2 weapons below level 100, 3 below 200, then 4. Zero forbids weapons.",
  team_max_chips:
    "Additional competition cap. In realistic mode each member is also limited to one chip per RAM point. Zero forbids chips.",
};
let helpSequence = 0,
  activeHelp = null,
  helpHideTimer;
const fieldHeading = (label, help) => {
  const id = `field-help-${++helpSequence}`;
  return `<span class="field-heading">${e(label)}${help ? `<span class="help-tip" tabindex="0" role="button" aria-label="Field information" aria-describedby="${id}">?<span id="${id}" class="help-bubble" popover="manual" role="tooltip">${e(help)}</span></span>` : ""}</span>`;
};
function hideHelp() {
  clearTimeout(helpHideTimer);
  if (activeHelp) activeHelp.bubble.hidePopover();
  activeHelp = null;
}
function positionHelp() {
  if (!activeHelp) return;
  const { anchor, bubble } = activeHelp;
  if (!anchor.isConnected) return hideHelp();
  const rect = anchor.getBoundingClientRect();
  const container = anchor.closest("dialog")?.getBoundingClientRect();
  if (
    rect.bottom < 0 ||
    rect.top > innerHeight ||
    (container && (rect.bottom < container.top || rect.top > container.bottom))
  )
    return hideHelp();
  const gap = 8,
    margin = 8,
    size = bubble.getBoundingClientRect();
  const above = rect.top - gap - size.height;
  const top =
    above >= margin
      ? above
      : Math.min(rect.bottom + gap, innerHeight - size.height - margin);
  bubble.style.left = `${Math.max(margin, Math.min(rect.left, innerWidth - size.width - margin))}px`;
  bubble.style.top = `${Math.max(margin, top)}px`;
}
function showHelp(anchor) {
  clearTimeout(helpHideTimer);
  if (activeHelp?.anchor === anchor) return positionHelp();
  hideHelp();
  const bubble = $(".help-bubble", anchor);
  activeHelp = { anchor, bubble };
  bubble.showPopover();
  positionHelp();
}
function scheduleHideHelp() {
  clearTimeout(helpHideTimer);
  helpHideTimer = setTimeout(hideHelp, 180);
}
document.addEventListener("pointerover", (event) => {
  const anchor = event.target.closest(".help-tip");
  if (anchor) showHelp(anchor);
});
document.addEventListener("pointerout", (event) => {
  const anchor = event.target.closest(".help-tip");
  if (anchor && !anchor.contains(event.relatedTarget)) scheduleHideHelp();
});
document.addEventListener("focusin", (event) => {
  const anchor = event.target.closest(".help-tip");
  if (anchor) showHelp(anchor);
});
document.addEventListener("focusout", (event) => {
  if (event.target.closest(".help-tip")) scheduleHideHelp();
});
document.addEventListener("click", (event) => {
  const anchor = event.target.closest(".help-tip");
  if (anchor) {
    event.preventDefault();
    showHelp(anchor);
  }
});
document.addEventListener(
  "keydown",
  (event) => {
    if (event.key === "Escape" && activeHelp) {
      event.preventDefault();
      event.stopImmediatePropagation();
      hideHelp();
    } else if (
      (event.key === "Enter" || event.key === " ") &&
      event.target.matches(".help-tip")
    ) {
      event.preventDefault();
      showHelp(event.target);
    }
  },
  true,
);
window.addEventListener("resize", positionHelp);
document.addEventListener("scroll", positionHelp, true);
const field = (
  label,
  name,
  value = "",
  type = "text",
  help = "",
  attrs = "",
) => {
  help = help === false ? "" : help || FIELD_HELP[name] || "";
  return `<label class="field">${fieldHeading(label, help)}<input type="${type}" name="${name}" value="${e(value)}" ${attrs}></label>`;
};
const selectField = (label, name, values, current, help = "", attrs = "") => {
  help = help === false ? "" : help || FIELD_HELP[name] || "";
  return `<label class="field">${fieldHeading(label, help)}<select name="${name}" aria-label="${e(label)}" ${attrs}>${values.map(([v, l]) => `<option value="${e(v)}" ${v === current ? "selected" : ""}>${e(l)}</option>`).join("")}</select></label>`;
};
const query = (args) =>
  new URLSearchParams(
    Object.entries(args).filter(([, v]) => v !== undefined && v !== null),
  ).toString();
let S = {
  boot: null,
  workspace: localStorage.getItem('arena-workspace') || '',
  view: "dashboard",
  run: null,
  tab: "summary",
  session: null,
  offset: 0,
  version: null,
  file: null,
  previous: null,
  matchPath: null,
  comparison: null,
  epoch: 0,
};
let toastTimer, replayTimer, R;
let pageRequests = new AbortController();
const runReadCache=new Map();
async function runResource(path,args) {
  const immutable=path==='/api/match',key=JSON.stringify([path,args]),revision=immutable?'immutable':S.detail?.revision;
  let entry=runReadCache.get(key);
  if(entry?.pending)return 'value' in entry?entry.value:entry.pending;
  // A changed revision always revalidates: the stale value is returned now and the
  // tab re-renders when the new one arrives. Serving it unchecked for a few seconds
  // after a change left live pages stale until the next, possibly distant, change.
  if(entry&&(immutable||(entry.revision===revision&&Date.now()-entry.checkedAt<15000)))return entry.value;
  const hadValue=entry&&'value' in entry;
  if(!entry){entry={path,args};runReadCache.set(key,entry);}
  entry.checkedAt=Date.now();entry.error=null;
  const pending=api(path,args,false,{persistent:true}).then(value=>{
    entry.value=value;entry.revision=revision;entry.pending=null;entry.checkedAt=Date.now();
    if(path==='/api/fight-lengths'&&S.view==='run'&&args.run===S.run&&S.tab==='summary') {
      const chart=$('#fight-lengths');
      if(chart)LiveDOM.replace(chart,fightLengthCard());
    }
    if(hadValue&&S.view==='run'&&args.run===S.run) {
      if(path==='/api/faults') {S.overviewFaults=value;S.overviewFaultTime=Date.now();}
      const tabs={'/api/matches':['summary','matches'],'/api/files':['files'],'/api/versions':['code'],'/api/faults':['faults','summary']};
      if(tabs[path]?.includes(S.tab)){const epoch=S.epoch;requestAnimationFrame(()=>{if(epoch===S.epoch)renderRun(epoch,true).catch(error=>{if(error.name!=='AbortError')toast(error.message,true);});});}
    }
    return value;
  }).catch(error=>{entry.pending=null;entry.error=error.message;if(!hadValue){runReadCache.delete(key);throw error;}return entry.value;});
  entry.pending=pending;
  const replays=[...runReadCache].filter(([,row])=>row.path==='/api/match');
  for(const [old] of replays.slice(0,Math.max(0,replays.length-2)))runReadCache.delete(old);
  while(runReadCache.size>24)runReadCache.delete(runReadCache.keys().next().value);
  return hadValue?entry.value:pending;
}
let sessionTokenRefresh=null;
async function refreshSessionToken() {
  if(!sessionTokenRefresh)sessionTokenRefresh=(async()=>{
    const response=await fetch('/api/bootstrap');
    const value=await response.json();
    if(!response.ok||typeof value.token!=='string'||!value.token)throw new Error(value.error||'Unable to refresh the application session');
    // Keep draft inputs and the current page intact across a backend restart.
    S.boot.token=value.token;
  })().finally(()=>{sessionTokenRefresh=null;});
  return sessionTokenRefresh;
}
const loadTimings=[];
async function api(path,args={},post=false,options={}) {
  const start=performance.now();
  try{return await requestApi(path,args,post,options);}
  finally{loadTimings.unshift({route:path,milliseconds:performance.now()-start});if(loadTimings.length>80)loadTimings.pop();}
}
function timedRender(name,render) {
  const start=performance.now();
  try{return render();}finally{loadTimings.unshift({route:name,milliseconds:performance.now()-start});if(loadTimings.length>80)loadTimings.pop();}
}
async function requestApi(path, args = {}, post = false, options = {}) {
  const url=path+(post?'':Object.keys(args).length?'?'+query(args):'');
  const body=post?JSON.stringify(args):null;
  const initialToken=S.boot?.token;
  const send=(token=S.boot?.token)=>fetch(url,post?{method:'POST',headers:{'Content-Type':'application/json','X-Arena-Token':token},body}:{signal:options.persistent?undefined:pageRequests.signal});
  let response=await send(initialToken),value=await response.json();
  if(post&&response.status===403&&(value.code==='stale_arena_token'||value.error==='Reload the page before continuing')) {
    // The server rejected the token before dispatching the action. Retry exactly once.
    if(S.boot.token===initialToken)await refreshSessionToken();
    response=await send();value=await response.json();
  }
  if(!response.ok)throw new Error(value.error||`HTTP error ${response.status}`);
  if(post) {for(const entry of runReadCache.values())if(entry.path!=='/api/match'){entry.revision=null;entry.checkedAt=0;}S.detailFetchedAt=0;}
  if(path==='/api/run') {S.detailFetchedAt=Date.now();S.detailFetchedRun=args.run;}
  return value;
}

// Visible progress for actions: the button shows a spinner, and a notice
// appears when the server takes more than two seconds.
function startBusy(button, {quiet=false}={}) {
  let shown=false;
  const delay=quiet?600:0;
  const mark=setTimeout(()=>{
    if(!button||!button.isConnected)return;
    shown=true;button.setAttribute('aria-busy','true');button.classList.add('is-busy');
  },delay);
  const slow=setTimeout(()=>{
    const host=document.querySelector('#dialog[open] .form-footer')||null;
    const text='Still working: the server is processing this request…';
    if(host&&!host.querySelector('.busy-note')){const note=document.createElement('span');note.className='busy-note';note.setAttribute('role','status');note.textContent=text;host.prepend(note);}
    else if(!host)toast(text);
  },quiet?5000:2000);
  return ()=>{
    clearTimeout(mark);clearTimeout(slow);
    document.querySelectorAll('.busy-note').forEach(node=>node.remove());
    if(button&&shown){button.removeAttribute('aria-busy');button.classList.remove('is-busy');}
  };
}
function toast(message, error = false) {
  const node = $("#toast");
  const dialog = $("#dialog");
  if (error && dialog.open) {
    const alert = $("#dialog-error");
    alert.textContent = message;
    alert.hidden = false;
    alert.scrollIntoView({ block: "nearest" });
    alert.focus({ preventScroll: true });
    return;
  }
  (dialog.open ? dialog : document.body).appendChild(node);
  node.textContent = message;
  node.className = error ? "error" : "";
  node.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (node.style.display = "none"), 8000);
}
function navigate(view, values = {}) {
  location.hash = query({view,...(view==='run'&&values.run===S.run?scopeURL():{}),...values});
}
function route() {
  pageRequests.abort();
  pageRequests = new AbortController();
  S.liveConversation = null;
  const previousPage = `${S.view}/${S.run}/${S.tab}`;
  const q = new URLSearchParams(location.hash.slice(1));
  S.view = q.get("view") || "dashboard";
  S.run = q.get("run");
  if(S.view==='run')for(const key of ['model','round','track','replicate'])if(q.has('filter_'+key))runScope()[key]=q.get('filter_'+key);
  S.tab = q.get("tab") || "summary";
  S.session = q.get("session");
  S.modelFilter = q.get("model");
  S.offset = Number(q.get("offset") || 0);
  S.explicitOffset = q.has("offset");
  S.groupId = q.get("id");
  S.groupReplace = q.has("replace");
  S.matchFilters = Object.fromEntries(
    [
      "kind",
      "stage",
      "entrant",
      "opponent",
      "outcome",
      "search",
      "track",
      "entrant_model",
      "opponent_model",
      "round",
      "scored",
      "exclude_same_model",
    ].map((k) => [k, q.get(k) || ""]),
  );
  S.version = null;
  S.versions = null;
  S.previous = null;
  S.file = null;
  S.matchPath = null;
  const nextPage = `${S.view}/${S.run}/${S.tab}`;
  if(S.view!=='group')S.group=null;
  if(S.view!=='editor')S.editRoundOne=null;
  if (S.view==='run' && S.detail?.id===S.run)
    $('#main').innerHTML='<div id="run-chrome">'+runHeader(S.detail)+'</div>'+runFilters(S.detail)+'<section id="run-content" class="panel" aria-busy="true">Loading…</section>';
  renderRoute().then(() => {
    if (nextPage !== previousPage && nextPage === `${S.view}/${S.run}/${S.tab}`)
      window.scrollTo({top:0, behavior:"instant"});
  }).catch(showError);
}
function showError(error) {
  if (error.name === "AbortError") return;
  toast(error.message, true);
  $("#main").classList.remove("busy");
}
async function refreshBoot() {
  S.boot = await api("/api/bootstrap");
  if(S.participantGroup && S.participantGroup!=='ungrouped' && !S.boot.participant_groups.some(g=>g.id===S.participantGroup))S.participantGroup='';
  if (S.workspace && S.workspace !== 'unassigned' && !S.boot.workspaces.some(w=>w.id===S.workspace)) setWorkspace('');
  S.equipment ||= await api("/api/equipment");
  syncLiveMode();
  updateChrome();
}
function syncLiveMode() {
  S.livePreferences ||= {};
  if (activeJobs().some((job) => job.run === S.run)) S.autoLiveRun = S.run;
  S.follow = S.livePreferences[S.run] ?? S.autoLiveRun === S.run;
}
function activityDuration(started) {
  if(!started)return '';
  const seconds=Math.max(0,Math.floor(Date.now()/1000-started));
  return seconds<60?`${seconds}s`:`${Math.floor(seconds/60)}m ${seconds%60}s`;
}
const activityClock=start=>`<span data-activity-clock="${start||''}">${activityDuration(start)}</span>`;
// Internal evaluation labels (g1-panel, g2-previous) as readable descriptions.
function batchLabel(label) {
  const match=String(label).match(/^g(\d+)-(panel|previous|references-panel)$/);
  if(!match)return label;
  const round=Number(match[1])+1;
  if(match[2]==='references-panel')return `Round ${round} strategies vs selected references (unscored)`;
  return match[2]==='panel'
    ?`Round ${round} strategies vs the fixed reference panel (Round 1 strategies + built-in scripts, unscored)`
    :`Round ${round} strategies vs Round ${round-1} strategies (unscored progression check)`;
}
function batchProgressMarkup(progress) {
  if(!progress || !Number.isFinite(progress.total) || !progress.label)return '';
  const count=value=>Number.isFinite(value)?Math.max(0,value):0;
  const total=count(progress.total),reused=count(progress.reused),completed=count(progress.completed),failed=count(progress.failed);
  const resolved=reused+completed+failed;
  return `<p class="activity-batch-progress"><strong>${e(batchLabel(progress.label))}: ${fmt(resolved)} / ${fmt(total)} resolved</strong> · ${fmt(reused)} reused · ${fmt(completed)} completed now · ${fmt(failed)} failed · ${fmt(Math.max(0,total-resolved))} remaining · ${fmt(count(progress.checked))} fixtures checked</p>`;
}
function runtimeDuration(value) {
  const seconds=Math.max(0,Math.floor(Number.isFinite(value)?value:0));
  const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60);
  return `${hours?hours+'h ':''}${minutes}m ${seconds%60}s`;
}
function roundRuntimeMarkup(runtime) {
  const rows=runtime?.rounds||[];
  if(!rows.length)return '';
  return `<section class="activity-section"><h3>Active execution time by round</h3>${table(['Round','Active time','Preparation','Tournament','References','Checks'],rows.map(row=>`<tr><td>${row.round}</td><td>${row.estimated_seconds>0?'≈ ':''}${runtimeDuration(row.active_seconds)}</td>${['preparation','tournament','references','verification'].map(phase=>`<td>${runtimeDuration(row.phase_seconds?.[phase])}</td>`).join('')}</tr>`))}<p class="muted">Interruptions are excluded. Concurrent phases overlap; the total counts each second once. ≈ includes historical estimates from recorded activity, excluding gaps over 10 minutes. Phase details cover newly measured execution.</p></section>`;
}
function competitionActivity(activity=S.activity) {
  const labels={retry_backoff:'Waiting for automatic provider retry',starting:'Starting / resuming',checkpoint_verification:'Checking saved history and source integrity',scheduling_preparations:'Scheduling / resuming model conversations',checking_fights:'Checking completed fights and scheduling missing fights',request_preparation:'Preparing provider request',tournament_fight:'Tournament fight',reference_fight:'Reference evaluation',previous_round_fight:'Previous-round comparison (unscored)',validation:'Validating a submitted strategy',preparation_analysis:'Compiling a preparation script',preparation_fight:'Preparation test (unscored)'};
  if(S.tab!=='activity') {
    if(!activity||S.activityRun!==S.run)return `<section id="competition-activity" class="activity-inline"><span>Loading activity…</span>${btn('Activity','tab','data-tab="activity"')}</section>`;
    const title=activity.operation?.kind&&activity.operation.kind!=='idle'?(labels[activity.operation.kind]||text(activity.operation.kind)):activity.running?'Scheduling next work':text(activity.job_status||(S.boot.runs.find(run=>run.id===S.run)?.complete?'completed':'stopped'));
    return `<section id="competition-activity" class="activity-inline"><strong>${e(title)}${activity.work_round?` · Round ${activity.work_round}`:""}</strong><span>Round ${activity.round}${activity.rounds==null?'':` / ${activity.rounds}`}</span><span>${activity.strategies_ready} / ${activity.strategies_expected} prepared</span><span>${fmt(activity.tournament_completed)} / ${fmt(activity.tournament_total)} fights</span>${activity.failed_preparations?`<span class="badge orange">${activity.failed_preparations} need attention</span>`:''}${!activity.running&&activity.job_status==='failed'&&activity.job_note?`<span class="activity-error">${e(activity.job_note)}</span>`:''}${btn('Activity','tab','data-tab="activity"')}</section>`;
  }

  if(!activity || S.activityRun!==S.run)return '<section id="competition-activity" class="competition-activity"><strong>Loading competition activity…</strong></section>';

  const op=activity.operation||{},busy=op.kind&&op.kind!=='idle';
  const title=!activity.running ? text(activity.job_status || 'Paused') : labels[op.kind] || (activity.active.length?'Model preparation in progress':'Scheduling next work');
  const actor=sid=>{const info=activity.labels?.[sid];const label=info?`${info.model} · R${info.round}${info.condition!=='initial'?' · '+text(info.condition):''}${info.replicate?' · Repetition '+(info.replicate+1):''}`:sid;return info?btn(e(label),'session-conversation',`data-session="${e(sid)}"`):`<span>${e(label)}</span>`;};
  const phases=[['attention','Needs attention'],['active','Preparing now'],['waiting','Waiting'],['ready','Preparation finished']];
  const fightPhases={starting_jvm:'Starting reusable JVM',preparing:'Preparing scenario and source files',staging_data:'Preparing engine data',engine:'Java process',computing:'Engine',reading_result:'Reading and hashing output',cleanup_data:'Cleaning engine data',archiving_result:'Saving engine result',waiting_reference_cache:'Waiting for identical reference cache entry',reference_cache:'Checking reference cache',materializing_cache:'Copying cached replay',publishing_cache:'Saving reference cache',verifying_result:'Verifying result',ready_to_save:'Finished; waiting for publication'};
  const computingFights=(op.fights||[]).filter(fight=>!fight.phase||fight.phase==='computing'||fight.phase==='engine').length;
  const verifyingFights=(op.fights||[]).filter(fight=>fight.phase==='verifying_result').length;
  const finishedFights=(op.fights||[]).filter(fight=>fight.phase==='ready_to_save').length;
  const fightList=activity.running&&op.fights?.length?`<div class="activity-fights"><strong>${op.fights.length} occupied slots · limit ${op.parallel_fights}</strong>${op.fights.map(fight=>`<div class="activity-actors">${fight.participants.map(actor).join('<span>vs</span>')}<small>${e(fightPhases[fight.phase]||fightPhases.computing)} · ${activityClock(fight.phase_started_at||fight.started_at)} in stage · ${activityClock(fight.started_at)} since fight dispatch · Seed ${fight.seed}${fight.retry?' · Retry '+fight.retry+' / 2':''}</small></div>`).join('')}</div>`:'';
  const preparationList=phases.map(([phase,label])=>{
    const items=(activity.preparations||[]).filter(item=>item.phase===phase);
    const pending=phase==='waiting'?(activity.waiting_preparations||[]):[];
    if(!items.length&&!pending.length)return '';
    const count=items.length+pending.reduce((sum,item)=>sum+item.count,0);
    const body=preparationGrid(items,activity,phase)+(pending.length?`<div class="activity-pending">${pending.map(item=>`<span class="badge">${e(item.model)}${item.count>1?' × '+item.count:''}</span>`).join('')}</div>`:'');
    // Finished preparations are the long, uneventful list: fold it away.
    return phase==='ready'?`<details class="activity-roster-group"><summary><strong>${label} · ${count}</strong></summary>${body}</details>`
      :`<div class="activity-roster-group" data-phase="${phase}"><strong>${label} · ${count}</strong>${body}</div>`;
  }).join('');
  const breakdown=activity.submission_breakdown||[];
  const generated=breakdown.filter(row=>!row.fixed).reduce((sum,row)=>sum+row.expected,0);
  const fixed=breakdown.filter(row=>row.fixed).reduce((sum,row)=>sum+row.expected,0);
  const submissionDetails=breakdown.length?`<details class="quiet-details"><summary>Expected submissions: ${generated} generated + ${fixed} fixed</summary>${table(['Participant','Repetitions','Tracks','Submitted / expected'],breakdown.map(row=>`<tr><td>${e(row.model)}${row.fixed?'<small>Fixed reference</small>':''}</td><td>${row.repetitions}</td><td>${row.tracks}</td><td>${row.submitted} / ${row.expected}</td></tr>`))}</details>`:'';
  const activeSessions=[...(activity.active||[]),...(activity.preparations||[]).filter(item=>item.phase==='active')];
  const activeModels=[...activeSessions.reduce((models,item)=>{const name=item.model||activity.labels?.[item.session]?.model||item.session;if(!models.has(name))models.set(name,item);return models;},new Map()).entries()];
  const preview=activeModels.slice(0,3).map(([model,item])=>btn(e(model),'session-conversation',`data-session="${e(item.session)}" title="Open active conversation"`)).join('');
  const operations=op.total_records?`<div class="activity-check-progress"><label>${op.kind==='checkpoint_verification'?'History checks':'Fight checks'} · ${fmt(op.checked_records)} / ${fmt(op.total_records)}</label><progress value="${op.checked_records||0}" max="${op.total_records}"></progress></div>`:'';
  const controls=!S.detail?.archived&&S.detail?.metadata.config?btn('Fight workers: '+(activity.requested_parallel_fights||op.parallel_fights||1),'live-fight-workers')+btn('Provider limits','provider-limits')+btn('Engine performance','engine-performance')+btn('Run remaining fights','run-remaining-fights')+btn('Retry failed fights','retry-failed-fights'):'';
  const currentRequests=activity.active||[];
  return `<section id="competition-activity" class="activity-workspace" aria-label="Competition activity"><header class="activity-page-heading"><div><h2>Execution</h2><p role="status">${activity.running?'<i class="activity-dot" aria-hidden="true"></i>':''}${e(title)}${activity.running&&busy&&op.started_at?` · ${activityClock(op.started_at)}`:''}</p></div><div class="actions">${controls}</div></header>${activity.work_round?`<p class="muted">Current engine work: Round ${activity.work_round}. Progress counters below describe Round ${activity.round}.</p>`:""}${batchProgressMarkup(op.batch_progress)}${operations}${op.next_retry_at?`<p class="muted">Next automatic retry: ${new Date(op.next_retry_at*1000).toLocaleTimeString()}</p>`:''}
    <dl class="activity-scoreboard"><div><dt>Competition round</dt><dd>${activity.round}<small>${activity.rounds==null?'Until manual stop':' / '+activity.rounds}</small></dd><span>${activity.participants} participants</span></div><div><dt>Strategies submitted</dt><dd>${fmt(activity.strategies_ready)}<small> / ${fmt(activity.strategies_expected)}</small></dd><span>${activity.strategies_valid||0} valid · ${activity.strategies_invalid||0} invalid · ${activity.strategies_awaiting_check||0} awaiting final check</span></div><div><dt>Completed fights</dt><dd>${fmt(activity.tournament_completed)}<small> / ${fmt(activity.tournament_total)}</small></dd><span>${fmt(activity.tournament_failed||0)} failed · ${fmt(activity.tournament_scheduled_pending||0)} scheduled unfinished</span></div><div><dt>Engine throughput</dt><dd>${fmt(activity.throughput?.engine_per_minute||0)}<small> fights/min</small></dd><span>${fmt(activity.throughput?.turns_per_minute||0)} turns/min · ${fmt(activity.throughput?.operations_per_minute||0)} operations/min</span></div></dl>
    ${roundRuntimeMarkup(activity.round_runtime)}
    <div class="activity-columns"><section class="activity-section"><header><h3>Conversations</h3><span>${currentRequests.filter(item=>item.kind==='model_request').length} / ${activity.parallel_requests||1} requests in flight</span></header>${currentRequests.length?table(['Participant','Work','Elapsed',''],currentRequests.map(item=>`<tr><td>${e(item.model||activity.labels?.[item.session]?.model||item.session)}</td><td>${e(item.kind==='model_request'?'Provider request':item.name||'Preparation tool')}</td><td>${item.started_at?activityClock(item.started_at):'—'}</td><td>${btn('Open','session-conversation',`data-session="${e(item.session)}"`)}</td></tr>`)):'<p class="activity-empty">No request in flight.</p>'}${preparationList}</section>
    <section class="activity-section"><header><h3>Fight queue</h3><span>${computingFights} running · ${verifyingFights} verifying · ${finishedFights} saving</span></header><dl class="activity-queue"><div><dt>Available, not scheduled</dt><dd>${fmt(activity.tournament_unscheduled_available||0)}</dd></div><div><dt>Awaiting submissions</dt><dd>${fmt(activity.tournament_waiting_submissions||0)}</dd></div><div><dt>Cache hits in the last minute</dt><dd>${fmt(activity.throughput?.cache_per_minute||0)}</dd></div></dl>${fightList||'<p class="activity-empty">No engine fight in progress.</p>'}</section></div>
    <section class="activity-section"><header><h3>Execution settings and records</h3></header>${submissionDetails}<p class="muted">${op.parallel_fights&&activity.requested_parallel_fights!==op.parallel_fights?'Requested workers: '+activity.requested_parallel_fights+'; current batch: '+op.parallel_fights+'. ':''}${op.jvm_starts||op.jvm_reuses?'JVM starts: '+(op.jvm_starts||0)+' · reused: '+(op.jvm_reuses||0)+'. ':''}${op.publishing_seconds!=null?'Publication: '+fmt(op.publishing_seconds,2)+' s. ':''}Updated ${new Date(activity.observed_at*1000).toLocaleTimeString()}</p>${activity.job_note?`<p>${e(activity.job_note)}</p>`:''}</section></section>`;
}
// One row per model, one small cell per conversation: long rosters stay compact.
function preparationGrid(items,activity,phase) {
  const rows=new Map();
  for(const item of items) {
    const info=activity.labels?.[item.session]||{model:item.session,round:'',condition:'initial',replicate:0};
    if(!rows.has(info.model))rows.set(info.model,[]);
    rows.get(info.model).push({...info,session:item.session});
  }
  const track={initial:'I',control:'N',feedback:'F'};
  return `<div class="preparation-grid">${[...rows].sort(([a],[b])=>a.localeCompare(b)).map(([model,cells])=>`<div class="preparation-row"><span title="${e(model)}">${e(model)}</span><div>${cells.sort((a,b)=>(a.replicate-b.replicate)||String(a.condition).localeCompare(String(b.condition))).map(cell=>{
    const label=`${model} · R${cell.round}${cell.condition!=='initial'?' · '+text(cell.condition):''} · Repetition ${(cell.replicate||0)+1}`;
    return `<button class="preparation-cell ${phase}" data-action="session-conversation" data-session="${e(cell.session)}" title="${e(label)}" aria-label="${e(label)}">${track[cell.condition]||'?'}${(cell.replicate||0)+1}</button>`;
  }).join('')}</div></div>`).join('')}</div><small class="muted">Cells: I initial, N without feedback, F with feedback, followed by the repetition number.</small>`;
}
let activityRequest=null;
async function refreshCompetitionActivity(epoch=S.epoch) {
  const run=S.run;
  if(!run||S.view!=='run')return;
  if(activityRequest?.run===run)return activityRequest.promise;
  const promise=(async()=>{
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
    try {
      const response=await fetch('/api/activity?'+query({run}),{signal:controller.signal});
      const data=await response.json();if(!response.ok)throw Error(data.error||'Activity unavailable');
      if(run!==S.run||S.view!=='run')return;
      S.activity=data;S.activityRun=run;S.activityReceived=Date.now();
      if(data.jobs)S.boot.jobs=[...S.boot.jobs.filter(job=>job.run!==run),...data.jobs];
      const panel=$('#competition-activity');if(panel)LiveDOM.replace(panel,competitionActivity(data));
      const chrome=$('#run-chrome');if(chrome&&S.detail)LiveDOM.update(chrome,runHeader(S.detail));
      if(S.tab==='activity'&&$('#activity-page'))LiveDOM.update($('#activity-page'),activityPage(S.detail).replace(/^<div id="activity-page">|<\/div>$/g,''));
    } finally {clearTimeout(timeout);if(activityRequest?.promise===promise)activityRequest=null;}
  })();
  activityRequest={run,promise};return promise;
}
setInterval(()=>{
  if(!S.boot||document.hidden||S.view!=='run')return;
  refreshCompetitionActivity().catch(()=>{const panel=$('#competition-activity');if(panel)panel.dataset.stale='true';});
},2000);
setInterval(()=>{
  for(const node of $$('[data-activity-clock]'))node.textContent=activityDuration(Number(node.dataset.activityClock));
},1000);

function activeJobs() {
  return S.boot.jobs.filter((j) => ["running", "stopping"].includes(j.status));
}
function updateChrome() {
  const picker=$('#workspace-picker');
  const options=workspaceOptions(true);
  if (picker.dataset.options!==pretty(options)) {
    if(LiveDOM.update(picker,options.map(([id,name])=>`<option value="${e(id)}">${e(name)}</option>`).join('')))
      picker.dataset.options=pretty(options);
  }
  if(picker.value!==S.workspace)picker.value=S.workspace;
  // The engine is only worth mentioning when it cannot run new fights.
  const alert=$('#engine-alert');
  alert.hidden=!!S.boot.engine.ready;
  if(!S.boot.engine.ready)alert.innerHTML=`<strong>Engine check failed.</strong> ${e(S.boot.engine.error||'New fights cannot start.')} Existing results remain readable. ${btn('Recheck engine','refresh')}`;
  $("#active-count").textContent = activeJobs().length || "";
  const section = S.view === "run" && S.boot?.runs.find(run=>run.id===S.run)?.comparison ? "compare" : S.view === "run" || S.view === "editor" ? "competitions" : GroupComparison.VIEWS.includes(S.view) ? "compare" : S.view;
  $$("[data-nav]").forEach((n) => {
    const current = n.dataset.nav === section;
    if (current) n.setAttribute("aria-current", "page"); else n.removeAttribute("aria-current");
    n.classList.toggle("active", current);
  });
}
async function renderRoute() {
  hideHelp();clearChartHover();
  document.body.dataset.view = S.view;
  document.body.dataset.runPalette = runAppearance();
  const epoch = ++S.epoch;
  clearInterval(replayTimer);
  replayTimer = null;
  R = null;
  updateChrome();
  if (GroupComparison.VIEWS.includes(S.view)) {await GroupComparison.render(epoch);return;}
  if (S.view === 'workspaces' && S.workspace) {
    const workspace=S.workspace;
    S.workspaceSummary=null;S.workspaceLoadError=null;
    $('#main').innerHTML=workspacesPage();
    try {
      const resources=await api('/api/workspace',{workspace,section:'resources'});
      if(epoch!==S.epoch||workspace!==S.workspace)return;
      S.workspaceSummary=resources;
      LiveDOM.update($('#main'),workspacesPage());
      if(S.workspaceSummary.performance_pending) {
        const summary=await api('/api/workspace',{workspace});
        if(epoch!==S.epoch||workspace!==S.workspace)return;
        S.workspaceSummary=summary;
        LiveDOM.update($('#main'),workspacesPage());
      }
    } catch(error) {
      if(error.name==='AbortError'||epoch!==S.epoch)return;
      S.workspaceLoadError=error.message;
      LiveDOM.update($('#main'),workspacesPage());
    }
    return;
  }
  if (S.view === "run") {
    syncLiveMode();
    const reuse=S.detail?.id===S.run && S.detailFetchedRun===S.run && S.detailFetchedAt>0;
    const stale=reuse && Date.now()-S.detailFetchedAt>(activeJobs().some(job=>job.run===S.run)?2500:30000);
    const d = await (reuse?Promise.resolve(S.detail):api("/api/run", { run: S.run })).catch(async (error) => {
      if (error.name === "AbortError") throw error;
      if (activeJobs().some((j) => j.run === S.run)) {
        setTimeout(() => renderRoute().catch(showError), 800);
        return null;
      }
      throw error;
    });
    if (epoch !== S.epoch) return;
    if (!d) {
      $("#main").innerHTML = empty(
        "Preparing competition",
        "Creating initial checkpoints...",
      );
      return;
    }
    S.detail = d;
    await renderRun(epoch);
    if(stale && epoch===S.epoch) {
      const fresh=await api('/api/run',{run:S.run});
      if(epoch!==S.epoch)return;
      if(fresh.revision!==S.detail.revision) {S.detail=fresh;await renderRun(epoch,true);}
    }
    return;
  }
  if (S.view === "editor" && !S.equipment) {
    S.equipment = await api("/api/equipment");
    if (epoch !== S.epoch) return;
  }
  const renderers = {
    dashboard: dashboard,
    workspaces: workspacesPage,
    participants: participants,
    competitions: competitions,
    compare: comparePage,
    help: helpPage,
    editor: competitionEditor,
  };
  $("#main").innerHTML = (renderers[S.view] || dashboard)();
  if (S.view === "editor") {updateStatPreviews();updateCompetitionSelection();}
  if (S.view === "compare") updateComparisonSelection();
}
function completed(report) {
  if (!report) return 0;
  if (report.completed_total !== undefined) return report.completed_total;
  return (
    (report.completed || 0) +
    (report.tournament?.completed || 0) +
    (report.evolution?.contemporaries?.completed || 0) +
    (report.evolution?.rows || [])
      .filter((r) => r.panel === "all")
      .reduce((n, r) => n + r.completed, 0)
  );
}
function runRows(runs) {
  return runs.map((r) => {
    const job = S.boot.jobs.find((j) => j.run === r.id);
    return `<tr><td><button class="table-button" data-action="open-run" data-run="${e(r.id)}">${e(r.name)}</button><small>${e(r.id)}</small><button class="workspace-tag" data-action="move-workspace" data-run="${e(r.id)}">${e(workspaceName(r.workspace_id))} ▾</button></td><td>${job && ["running", "stopping"].includes(job.status) ? status(job.status === "failed" && r.report?.incomplete ? "incomplete" : job.status) : r.error ? status("failed") : r.complete ? status("completed") : badge("Review needed", "orange")}</td><td>${r.simulated === true ? badge("Simulation", "blue") : r.simulated === false ? badge("Real API calls", "orange") : badge("Strategies")}</td><td class="numeric">${fmt(r.report?.sessions ?? r.models)}</td><td class="numeric">${fmt(completed(r.report))}</td><td class="numeric">${r.report?.cost_usd === undefined ? "N/A" : money(r.report.cost_usd)}</td><td>${date(r.created_at)}</td></tr>`;
  });
}
function runTable(runs) {
  return runs.length
    ? table(
        [
          "Competition",
          "Status",
          "Mode",
          "Sessions",
          "Completed matches",
          "API cost",
          "Created",
        ],
        runRows(runs),
      )
    : empty(
        "No benchmarks yet",
        "Configure participants or run the offline demo.",
        btn("Create benchmark", "new-competition", "", true),
      );
}
function recentRuns(runs) {
  return runs.length ? `<div class="recent-runs">${runs.map(r=>{
    const job=S.boot.jobs.find(j=>j.run===r.id);
    const state=job?.status || (r.error ? "failed" : r.complete ? "completed" : "incomplete");
    return `<article class="recent-run"><div class="run-mark ${["running","stopping"].includes(state) ? "is-active" : ""}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M8 3h8v5a4 4 0 0 1-8 0V3ZM8 5H4v2a5 5 0 0 0 5 5M16 5h4v2a5 5 0 0 1-5 5M12 12v6M7 21h10M9 18h6v3H9z"/></svg></div><div class="recent-run-name"><button class="card-title" data-action="open-run" data-run="${e(r.id)}">${e(r.name)}</button><small>${e(r.id)} · ${date(r.created_at)}</small></div>${status(state)}<div class="recent-run-stat"><strong>${fmt(completed(r.report))}</strong><small>fights</small></div><button class="icon-button" data-action="open-run" data-run="${e(r.id)}" aria-label="Open ${e(r.name)}">→</button></article>`;
  }).join("")}</div>` : empty("Your first benchmark", "Add participants, choose a scenario, then launch a run.", btn("Create benchmark","new-competition","",true));
}
// Fights and attempts of a group comparison are listed on its own page.
function listedRuns() {
  return scoped(S.boot.runs).filter(run=>!run.comparison);
}
function dashboard() {
  const runs = listedRuns().filter((r) => !r.archived),
    known = runs.filter((r) => r.report?.cost_usd != null),
    unknown = runs.filter((r) => r.report && r.report.cost_usd === null).length;
  return (
    head(
      "Overview",
      "Your benchmarks and recent activity.",
      btn("New benchmark", "new-competition", "", true),
    ) +
    `<div class="metrics">${metric("Benchmarks", fmt(runs.length), `${activeJobs().filter(j=>runs.some(r=>r.id===j.run)).length} running`)}${metric("Configured participants", fmt(S.boot.participants.length), "Reusable profiles")}${metric("Completed matches", fmt(runs.reduce((n, r) => n + completed(r.report), 0)), "All evaluation stages")}${metric("Estimated API cost", money(known.reduce((n, r) => n + Number(r.report.cost_usd), 0)), unknown ? `${unknown} costs still unknown` : "Configured token prices")}</div>` +
    `<section class="panel flush"><div class="panel-head"><div><h2>Recent benchmarks</h2></div>${btn("View all", "go", 'data-view="competitions"')}</div>${recentRuns([...runs].sort((a,b)=>Number(activeJobs().some(j=>j.run===b.id))-Number(activeJobs().some(j=>j.run===a.id))).slice(0,6))}</section>` +
    `<div class="workspace-shortcuts"><div><strong>Try a local run</strong><span>Built-in scripts, real engine, no API calls.</span></div>${btn("Configure demo", "new-demo")}<a href="#view=help">Scoring & setup guide →</a></div>`
  );
}
const SUBSCRIPTION_PROVIDERS = ["claude-code", "codex"];
const PROVIDER_NAMES = {"claude-code": "Claude Code · subscription", codex: "Codex · subscription", mock: "Built-in strategy", openai: "OpenAI", anthropic: "Anthropic", gemini: "Google Gemini", "openai-compatible": "Compatible API / local"};
function savedParticipantName(id) {
  const names=S.boot?.participant_names||{};
  return typeof id==='string' && Object.hasOwn(names,id) ? names[id] : '';
}
function participantName(id) {
  const label=referenceLabel(id);
  return savedParticipantName(id)||savedParticipantName(label)||label;
}
function colorEndpoint(model) {
  if(model.provider!=='openai-compatible' || !model.endpoint)return null;
  try {return new URL(model.endpoint);} catch {return null;}
}
function colorProviderOptions(model) {
  if(!model?.provider || model.provider==='mock')return [];
  const endpoint=colorEndpoint(model);
  const saved=(S.boot?.providers||[]).map(({spec})=>spec).find(spec=>{
    if(spec.provider!==model.provider || spec.api_key_env!==model.api_key_env)return false;
    const address=colorEndpoint(spec);
    return endpoint?.origin===address?.origin && endpoint?.pathname.replace(/\/$/,'')===address?.pathname.replace(/\/$/,'');
  });
  const base=endpoint?[`endpoint:${endpoint.host}`,endpoint.host]
    :[`provider:${model.provider}`,PROVIDER_NAMES[model.provider]||model.provider];
  return saved?[[`connection:${saved.id}`,saved.id],base]:[base];
}
function savedChartColor(colors, key) {
  return key && Object.hasOwn(colors||{},key) ? colors[key] : undefined;
}
function chartRunName(run) {
  const names=S.boot?.chart_colors?.run_names||{};
  return Object.hasOwn(names,run)?names[run]:'';
}
function providerChartColor(model, settings) {
  return colorProviderOptions(model).map(([key])=>savedChartColor(settings?.providers,key)).find(Boolean);
}
function configuredChartColor(id, model, run=null) {
  const settings=S.boot?.chart_colors;
  const overrides=savedChartColor(settings?.runs,run);
  const profile=referenceLabel(id);
  return savedChartColor(overrides,id)||savedChartColor(overrides,profile)||
    savedChartColor(settings?.models,profile)||providerChartColor(model,settings);
}
function comparisonChartColor(id, model, run) {
  const spec=model?.provider ? model : (S.boot?.participants||[]).find(row=>row.spec.id===id)?.spec;
  const reference=model?.reference||spec?.strategy?.origin?.reference;
  return configuredChartColor(id,spec,run)||(reference?REFERENCE_COLORS.get(reference):undefined);
}
function chartColorsDialog(run=null) {
  const settings=S.boot.chart_colors||{};
  const current=S.view==='run'?S.detail?.metadata.config?.models||[]:[];
  const refs=overviewReferenceLevels(S.view==='run'?S.detail:null);
  const evaluation=run?(S.detail.reference_evaluation?.opponents||[]).map(row=>({id:row.id,provider:'mock'})):[];
  const models=new Map((run?[...current,...evaluation]:[...current,...S.boot.participants.map(row=>row.spec)])
    .filter(model=>model.provider!=='mock'||model.strategy?.origin?.reference||refs.has(model.id))
    .map(model=>[model.id,model]));
  const sorted=[...models.values()].sort((a,b)=>a.id.localeCompare(b.id));
  const candidateIds=[...new Set([...current,...evaluation,...(S.detail?.sessions||[]).map(row=>({id:row.model})),
    ...(S.detail?.metadata.manifest?.strategies||[]).map(row=>({id:row.origin?.variant||row.id}))].map(row=>row.id))];
  const defaultOrder=run?orderCandidates(candidateIds,id=>id,undefined,{run:null,references:overviewReferenceLevels(S.detail,true)}):[];
  const candidateOrder=run?orderCandidates(candidateIds,id=>id):[];
  const providerOptions=new Map((S.boot.providers||[]).map(({spec})=>[`connection:${spec.id}`,spec.id]));
  for(const model of sorted)for(const [key,label] of colorProviderOptions(model))providerOptions.set(key,label);
  const row=(layer,id,label,help,color,inherited)=>`<div class="chart-color-row" data-chart-color="${layer}" data-color-key="${e(id)}">
    <div><strong>${e(label)}</strong>${help?`<small>${e(help)}</small>`:''}</div>
    <input type="color" value="${e(color||inherited)}" data-color-picker data-inherited="${e(inherited)}" aria-label="Color for ${e(label)}">
    <label class="check"><input type="checkbox" data-color-custom ${color?'checked':''}>Custom</label></div>`;
  const providerRows=[...providerOptions].sort((a,b)=>a[1].localeCompare(b[1]))
    .map(([id,label],i)=>row('providers',id,label,id.startsWith('connection:')?'Saved connection':id.startsWith('endpoint:')?'API host':'Provider default',
      savedChartColor(settings.providers,id),seriesColor(i%SERIES_COLORS.length)));
  const overrides=run?savedChartColor(settings.runs,run):settings.models;
  const modelRows=sorted.map((model,i)=>{
    const id=model.id,profile=referenceLabel(id),level=refs.get(id)||model.strategy?.origin?.reference;
    const inherited=run
      ? (profile!==id && savedChartColor(overrides,profile))||configuredChartColor(id,model)
      : providerChartColor(model,settings);
    const detail=level?(profile===id?'Fixed reference':'Evaluation reference'):colorProviderOptions(model)[0]?.[1];
    return row('models',id,participantName(id),[detail,participantName(id)!==profile||profile!==id?profile:''].filter(Boolean).join(' · '),
      savedChartColor(overrides,id),inherited||REFERENCE_COLORS.get(level)||seriesColor(i%SERIES_COLORS.length));
  });
  openDialog(run?'Competition chart settings':'Chart colors',run?S.detail.metadata.config?.name||S.detail.metadata.manifest?.name:'Default colors for your participants',
    `<form data-form="chart-colors" data-run="${e(run||'')}"><p>${run?'Overrides here apply only to this competition. Clear Custom to use the inherited color.':'Models inherit their provider color. References use the difficulty palette by default. Clear Custom to restore inheritance.'}</p>
    ${run?field('Display name for charts','display_name',chartRunName(run),'text','Optional short title for exports and comparison charts.','maxlength="80"'):''}
    ${candidateOrder.length?`<section class="form-section"><h3>Candidate order</h3>
      <p class="muted">Set the order in comparison charts and on both axes of the match matrix. The default puts references last, from easiest to hardest. Rankings are sorted by their measured value.</p>
      <label class="field">Candidates<select size="${Math.min(8,Math.max(2,candidateOrder.length))}" data-candidate-order>
        ${candidateOrder.map(id=>`<option value="${e(id)}" data-default-index="${defaultOrder.indexOf(id)}">${e(participantName(id))}</option>`).join('')}
      </select></label><div class="actions">${btn('Move up','candidate-up','type="button"')}${btn('Move down','candidate-down','type="button"')}${btn('Restore default','candidate-order-reset','type="button"')}</div></section>`:''}
    ${run?'':`<section class="form-section"><h3>Providers</h3>${providerRows.join('')||'<p class="muted">No providers configured.</p>'}</section>`}
    <details class="form-section" ${run?'open':''}><summary>Model and reference overrides</summary>${modelRows.join('')||'<p class="muted">No participant profiles.</p>'}</details>
    <div class="form-footer">${run?btn('Global colors','chart-colors'):''}${btn('Cancel','close-dialog')}<button type="submit" class="button primary">${run?'Save chart settings':'Save colors'}</button></div></form>`);
}
async function reportPricingDialog() {
  const run=S.run;
  const {candidates,applied}=await api('/api/run/report-pricing',{run});
  const active=Object.keys(applied.models||{}).length;
  const changed=candidates.filter(row=>row.changed);
  const missing=candidates.filter(row=>!row.catalog);
  const rates=p=>p?[p.input_per_million,p.cached_input_per_million??p.input_per_million,
    p.output_per_million,p.cache_creation_per_million??'Default'].join(' / '):'Unavailable';
  openDialog('Recalculate costs',S.detail.metadata.config.name,`<form data-form="report-pricing" data-run="${e(run)}">
    <p>Apply current catalog prices to saved token receipts. This updates the estimated costs in statistics and CSV exports. The recorded charges and spending limits are kept.</p>
    ${active?`<p>${fmt(active)} model profiles already use updated prices for this competition.</p>`:''}
    ${changed.length?`<p class="muted">USD per million tokens. Input / cached input / output / cache write.</p>${table(
      ['Model','Original rates','Current catalog rates'],changed.map(row=>`<tr><td>${e(participantName(row.id))}</td><td>${e(rates(row.original))}</td><td>${e(rates(row.catalog))}</td></tr>`))}`
      :'<p>No matching profiles have updated rates.</p>'}
    ${missing.length?`<p class="muted">No matching catalog profile for ${e(missing.map(row=>participantName(row.id)).join(', '))}.</p>`:''}
    <div class="form-footer">${btn('Cancel','close-dialog')}
    <button type="submit" class="button primary" value="apply" ${changed.length?'':'disabled'}>Recalculate</button>
    ${active?'<button type="submit" class="button" value="reset">Restore original estimates</button>':''}</div></form>`);
}
function participantGroups(id) {
  return S.boot.participant_groups.filter(group=>group.members.includes(id));
}
function participantProfiles(term='') {
  const selected=S.participantGroup||'';
  return S.boot.participants.filter(({spec:m})=>{
    const groups=participantGroups(m.id);
    return (!selected || (selected==='ungrouped' ? !groups.length : groups.some(g=>g.id===selected))) &&
      `${m.id} ${participantName(m.id)} ${m.provider} ${m.model||m.profile} ${m.strategy?.origin?.reference?'reference strategy':''} ${groups.map(g=>g.name).join(' ')}`.toLowerCase().includes(term.toLowerCase());
  });
}
function refreshParticipantCards() {
  const term=$('#participant-search')?.value||'';
  $('#participant-cards').innerHTML=participantCards(term);
  $('#participant-count').textContent=`${participantProfiles(term).length} of ${S.boot.participants.length} profiles`;
}
function participantGroupDialog(id=null) {
  const current=S.boot.participant_groups.find(g=>g.id===id);
  openDialog('Participant groups','Profiles can belong to several groups.',`
    <div class="participant-group-list">${S.boot.participant_groups.map(group=>`<button class="button ${group.id===id?'primary':''}" data-action="edit-participant-group" data-id="${e(group.id)}">${e(group.name)} (${group.members.length})</button>`).join('')}${btn('New group','new-participant-group')}</div>
    <form data-form="participant-group" data-id="${e(id||'')}"><label class="field">Group name<input name="name" value="${e(current?.name||'')}" required maxlength="100" placeholder="Local, Free APIs, Reasoning models..."></label>
    <label class="field">Find profiles<input type="search" id="group-member-search"></label>
    <div class="actions">${btn('Select visible','group-select-visible')}${btn('Clear visible','group-clear-visible')}</div>
    <div class="group-members">${S.boot.participants.map(({spec:m})=>`<label class="group-member choice"><input type="checkbox" name="member" value="${e(m.id)}" ${current?.members.includes(m.id)?'checked':''}><span><strong>${e(m.id)}</strong><small>${e(m.model||m.profile)} · ${e(m.provider)}</small></span></label>`).join('')}</div>
    <div class="form-footer">${current?btn('Delete group','delete-participant-group',`data-id="${e(id)}"`):''}<button type="submit" class="button primary">Save group</button></div></form>`);
}
function profileGroupsDialog(id) {
  openDialog('Groups',id, S.boot.participant_groups.length ?
    `<form data-form="profile-groups" data-id="${e(id)}"><div class="group-members">${S.boot.participant_groups.map(group=>`<label class="choice"><input type="checkbox" name="group" value="${e(group.id)}" ${group.members.includes(id)?'checked':''}><span>${e(group.name)}</span></label>`).join('')}</div><button class="button primary" type="submit">Save memberships</button></form>`:
    `<p>No groups yet.</p>${btn('Create a group','new-participant-group')}`);
}
function competitionGroupPicker() {
  const groups=S.boot.participant_groups;
  return `<div class="competition-group-picker">${selectField('Add participants from group','participant_group',[['','Choose a group'],...groups.map(g=>[g.id,`${g.name} (${g.members.length})`])],'')}${btn('Add group','add-competition-group',groups.length?'':'disabled')}${btn('Clear selection','clear-competition-participants')}</div><p id="group-selection-status" class="muted" aria-live="polite"></p>`;
}

// A strategy taken from a competition, as opposed to a built-in reference script.
function savedStrategy(model) {return model.profile==='saved-strategy'&&!!(model.strategy?.origin?.run||!model.strategy?.origin?.reference);}
function referenceButton(model) {
  const enabled=!!model.strategy.origin?.reference;
  return btn(enabled?'Stop using as reference':'Use as reference','use-as-reference',`type="button" data-id="${e(model.id)}" data-enabled="${enabled?'':'yes'}"`);
}
function savedStrategySource(model) {
  const run=model.strategy?.origin?.run;
  return run?`Saved from ${S.boot.runs.find(row=>row.id===run)?.name||run}`:'Saved strategy';
}
function participantCards(term = "") {
  const profiles = participantProfiles(term);
  return profiles.length ? profiles.map(({spec:m,key_configured,key_optional}) => `<article class="profile-card">
    <div class="profile-identity"><div class="profile-card-top"><span class="provider-mark provider-${e(m.provider)}" aria-hidden="true">${e((PROVIDER_NAMES[m.provider] || m.provider)[0])}</span>${badge(m.profile === "saved-strategy" ? (m.strategy.origin?.reference ? "Reference strategy" : "Saved strategy") : PROVIDER_NAMES[m.provider] || m.provider)}</div>
    <h2><button class="card-title" data-action="edit-participant" data-id="${e(m.id)}">${e(participantName(m.id))}</button></h2><p class="profile-model">${savedParticipantName(m.id)?`${e(m.id)} · `:''}${e(m.model || m.profile)}</p><div class="participant-group-tags">${participantGroups(m.id).map(g=>badge(g.name)).join("")}</div></div>
    <dl class="profile-facts">${m.model_size_billion ? `<div><dt>Model size</dt><dd>${fmt(m.model_size_billion,3)}B parameters</dd></div>` : ""}<div><dt>Reasoning</dt><dd>${m.provider === "mock" ? "Scripted" : e(reasoningLabel(m.parameters))}</dd></div>${SUBSCRIPTION_PROVIDERS.includes(m.provider) ? `<div><dt>CLI tools</dt><dd>${m.parameters?.cli_tools === true ? "Allowed" : "Arena tools only"}</dd></div>` : ""}<div><dt>Input / output · $ / 1M</dt><dd>${SUBSCRIPTION_PROVIDERS.includes(m.provider) ? "Subscription quota" : m.pricing ? `${e(m.pricing.input_per_million)} / ${e(m.pricing.output_per_million)}` : "No API cost"}</dd></div></dl>
    <div class="profile-card-footer"><div class="profile-status">${m.provider === "mock" ? badge("Ready", "green") : SUBSCRIPTION_PROVIDERS.includes(m.provider) ? badge(key_configured ? "Account connected" : "Sign in required", key_configured ? "green" : "orange") : badge(key_optional && !key_configured ? "Local · no key required" : key_configured ? "Key configured" : "API key missing", key_configured || key_optional ? "green" : "orange")}</div>${m.provider!=="mock"?btn(SUBSCRIPTION_PROVIDERS.includes(m.provider)?"Test subscription":"Test API","test-model",`data-id="${e(m.id)}"`):""}${savedStrategy(m)&&!m.strategy.origin?.reference?referenceButton(m):""}${btn("Groups", "profile-groups", `data-id="${e(m.id)}"`)}${btn("Configure", "edit-participant", `data-id="${e(m.id)}"`)}<button class="icon-button" data-action="delete-participant" data-id="${e(m.id)}" title="Remove profile" aria-label="Remove ${e(m.id)}">×</button></div></article>`).join("") : empty("No participants found", term ? "Try a different name, model or provider." : "Add a model provider or a built-in strategy.", term ? "" : btn("Add participant","new-participant","",true));
}
const defaultKeyBinding = provider => ({
  openai: "ARENA_OPENAI_KEY", anthropic: "ARENA_ANTHROPIC_KEY",
  gemini: "ARENA_GEMINI_KEY", "openai-compatible": "ARENA_COMPATIBLE_KEY",
})[provider] || "";
function updateProviderEndpoint(form) {
  const provider = form.elements.provider.value;
  const endpoint = form.elements.endpoint;
  endpoint.disabled = provider === "openai";
  endpoint.required = provider === "openai-compatible";
  endpoint.closest(".field").hidden = endpoint.disabled;
  $("[data-official-openai]", form).hidden = !endpoint.disabled;
}
function providersDialog(identifier=null) {
  const saved=(S.boot.providers||[]),spec=saved.find(row=>row.spec.id===identifier)?.spec||{};
  openDialog('Saved providers','Reuse a connection across model participants.',`
    <div class="actions">${saved.map(row=>`<button type="button" class="button" data-action="edit-provider" data-id="${e(row.spec.id)}">${e(row.spec.id)} · ${row.key_configured?'Key configured':row.key_optional?'Local':'Key needed'}</button>`).join('')}${btn('New provider','new-provider')}</div>
    <form data-form="provider"><div class="form-grid">
    ${field('Provider name','id',spec.id||'','text','',`required pattern="[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,39}" ${identifier?'readonly':''}`)}
    ${selectField('Protocol','provider',[['openai-compatible','OpenAI-compatible (Groq, Ollama, etc.)'],['openai','OpenAI'],['anthropic','Anthropic'],['gemini','Google Gemini']],spec.provider||'openai-compatible')}
    ${field('Full API endpoint','endpoint',spec.endpoint||'','url','For compatible APIs, include /v1/chat/completions. Leave blank for the default OpenAI, Anthropic or Gemini endpoint.')}
    <p data-official-openai class="muted" hidden>Uses the official OpenAI API. No endpoint required.</p>
    ${field('API key environment variable','api_key_env',spec.api_key_env||defaultKeyBinding(spec.provider||'openai-compatible'),'text','Example: ARENA_GROQ_KEY. Define it in the repository-root .env file; loaded on startup. Reused by every participant from this provider.','required pattern="ARENA_[A-Z0-9_]+"')}
    <label class="field full">API key<input name="secret" type="password" autocomplete="new-password"><small>Kept in server memory until shutdown. Put the key in the repository-root .env file under the variable name above to keep it available after restarting.</small></label>
    </div><div class="form-footer">${identifier?`<button type="button" class="button" data-action="delete-provider" data-id="${e(identifier)}">Delete provider</button>`:''}<button type="submit" class="button primary">Save connection</button></div></form>
    ${identifier?`<section class="form-section"><h3>Create model participants</h3><p>Load the catalog, select models and enter each model’s prices. No generation requests are made.</p><button type="button" class="button" data-action="provider-models" data-id="${e(identifier)}">Load models</button><div id="provider-models"></div></section>`:''}`);
  updateProviderEndpoint($('[data-form="provider"]', $("#dialog")));
}
async function providerModels(identifier) {
  const spec=S.boot.providers.find(row=>row.spec.id===identifier).spec;
  const data=await api('/api/models',spec,true);
  const occupied=new Set(S.boot.participants.map(row=>row.spec.id));
  const rows=data.models.map((row,index)=>{
    const stem=(identifier+'-'+row.id).replace(/[^a-zA-Z0-9_-]/g,'-').slice(0,35);let id=stem,n=2;
    while(occupied.has(id))id=stem+'-'+n++;
    occupied.add(id);
    return `<section class="form-section" data-provider-model="${index}"><label class="check"><input type="checkbox" name="selected" value="${index}"><strong>${e(row.id)}</strong></label><div class="form-grid">${field('Participant ID','id-'+index,id,'text','')}${field('Input / million tokens ($)','input-'+index,'','number','','min="0" step="any"')}${field('Output / million tokens ($)','output-'+index,'','number','','min="0" step="any"')}${field('Size (B parameters), optional','size-'+index,'','number','Total parameters in billions. Blank means unknown.','min="0.000001" max="1000000" step="any"')}${spec.provider==='anthropic'?field('Maximum output tokens','max-'+index,4096,'number','Required by Anthropic.','min="1"'):''}</div></section>`;
  }).join('');
  S.providerModelCatalog=data.models;
  $('#provider-models').innerHTML=`<form data-form="provider-participants" data-provider="${e(identifier)}"><label class="field">Filter models<input type="search" id="provider-model-search"></label><p>${data.models.length} listed; ${(data.excluded||[]).length} incompatible models excluded${data.truncated?' (partial catalog)':''}. Chat/tool compatibility is not guaranteed.</p>${rows}<button type="submit" class="button primary">Create selected participants</button></form>`;
}

function participants() {
  return head("Participants", "Models, connections and fixed strategies for your benchmarks.", btn("Add participant", "new-participant", "", true)) +
    `<div class="participant-tools" role="group" aria-label="Manage participants"><div class="actions">${btn("Providers & bulk add","providers")}${btn("Add reference strategy","add-reference")}${btn("Groups","participant-groups")}</div>${btn("Chart colors","chart-colors")}</div>` +
    `<div class="collection-toolbar"><input type="search" id="participant-search" placeholder="Search name, model or provider" aria-label="Search participants">${selectField("Filter by group","participant_group_filter",[["","All profiles"],["ungrouped","Ungrouped"],...S.boot.participant_groups.map(g=>[g.id,g.name])],S.participantGroup||"")}<span id="participant-count" aria-live="polite">${participantProfiles().length} of ${S.boot.participants.length} profiles</span></div><div class="profile-grid" id="participant-cards">${participantCards()}</div><details class="quiet-details"><summary>API keys and pricing</summary><p>Keys entered in the interface stay in server memory. Prices are entered in USD per million tokens. Existing competitions retain the settings saved at launch.</p></details>`;
}
function freshConfig() {
  const config = structuredClone(S.boot.default_config),
    catalog = S.boot.participants.map((p) => p.spec),
    ids = config.models.map((m) => m.id);
  config.budget_per_session = {};
  delete config.spending.max_total_usd;
  config.models = structuredClone(catalog.filter((m) => ids.includes(m.id)));
  if (!config.models.length)
    config.models = structuredClone(catalog.slice(0, 2));
  return config;
}
function workspaceName(id) {
  return S.boot.workspaces.find(w=>w.id===id)?.name || 'Unassigned';
}
function workspaceOptions(scope=false) {
  return [...(scope ? [['','All benchmarks'],['unassigned','Unassigned']] : [['','Unassigned']]),
    ...S.boot.workspaces.map(w=>[w.id,w.name])];
}
function setWorkspace(id) {
  S.workspace=id;
  localStorage.setItem('arena-workspace',id);
  S.comparison=null;S.compareSelection=[];S.compareApplied=[];S.compareReferences={};S.workspaceSummary=null;S.workspaceGroup=0;
}
function scoped(rows) {
  return rows.filter(row=>!S.workspace || (S.workspace==='unassigned' ? !row.workspace_id : row.workspace_id===S.workspace));
}
async function chooseWorkspace(id) {
  setWorkspace(id);
  const next='#'+query({view:'workspaces'});
  if(location.hash===next)await renderRoute();else navigate('workspaces');
}
function workspaceDialog(id=null) {
  const current=S.boot.workspaces.find(w=>w.id===id);
  openDialog(current?'Edit workspace':'New workspace','Organize competitions without changing their saved settings.',
    `<form data-form="workspace" data-id="${e(id||'')}"><label class="field">Name<input name="name" value="${e(current?.name||'')}" required maxlength="100"></label>
    <label class="field">Description<textarea name="description" rows="3" maxlength="2000">${e(current?.description||'')}</textarea></label>
    <div class="form-footer">${current?btn('Delete workspace','delete-workspace',`data-id="${e(id)}"`):''}<button type="submit" class="button primary">Save workspace</button></div></form>`);
}
function workspaceMembers(id) {
  const title=(row,kind)=>kind==='drafts'?row.config.name:row.name;
  openDialog('Choose competitions',workspaceName(id),`<form data-form="workspace-members" data-id="${e(id)}">
    <label class="field">Search<input type="search" id="workspace-member-search" placeholder="Name or competition ID"></label>
    <div class="actions">${btn('Select visible','workspace-select-visible')}${btn('Clear visible','workspace-clear-visible')}</div>
    <div class="workspace-members">${[['runs','Competitions',S.boot.runs.filter(run=>!run.comparison)],['drafts','Saved configurations',S.boot.drafts]].map(([kind,label,rows])=>
      `<h3>${label}</h3>${rows.length?rows.map(row=>`<label class="workspace-member"><input type="checkbox" name="${kind}" value="${e(row.id)}" ${row.workspace_id===id?'checked':''}><span><strong>${e(title(row,kind))}</strong><small>${e(workspaceName(row.workspace_id))} · ${e(row.id)}${row.archived?' · Exported copy (excluded from statistics)':''}</small></span></label>`).join(''):'<p class="muted">None yet.</p>'}`).join('')}</div>
    <p class="muted">Selected items move here. Unchecked items currently in this workspace become unassigned.</p>
    <button type="submit" class="button primary">Save selection</button></form>`);
}
function workspaceSkeleton(label) {
  if(S.workspaceLoadError)return `<section class="panel"><h2>${e(label)}</h2>${notice(e(S.workspaceLoadError),'error')}${btn('Retry statistics','reload-workspace')}</section>`;
  return `<section class="panel workspace-skeleton" aria-busy="true" aria-label="Loading ${e(label.toLowerCase())}"><h2>${e(label)}</h2><span class="muted" role="status">Loading ${e(label.toLowerCase())}…</span><div class="skeleton-metrics">${Array.from({length:4},()=>'<div class="skeleton-block"></div>').join('')}</div><div class="skeleton-block skeleton-chart"></div></section>`;
}
function workspacesPage() {
  const id=S.workspace,current=S.boot.workspaces.find(w=>w.id===id);
  if(!id)return head('Workspaces','Keep tests and benchmark campaigns separate.',btn('New workspace','new-workspace','',true))+
    `<div class="workspace-grid">${S.boot.workspaces.map(w=>{
      const runs=S.boot.runs.filter(r=>r.workspace_id===w.id&&!r.archived);
      const drafts=S.boot.drafts.filter(d=>d.workspace_id===w.id);
      return `<article class="panel workspace-card"><button class="card-title" data-action="open-workspace" data-id="${e(w.id)}">${e(w.name)}</button><p>${e(w.description||'')}</p><div class="workspace-card-meta">${runs.length} competitions · ${drafts.length} configurations</div><div class="actions">${btn('Open','open-workspace',`data-id="${e(w.id)}"`,true)}${btn('New benchmark','new-competition',`data-workspace="${e(w.id)}"`)}${btn('Edit','edit-workspace',`data-id="${e(w.id)}"`)}</div></article>`;
    }).join('')}</div>`+
    `<section class="panel"><h2>Unassigned</h2><p>${S.boot.runs.filter(r=>!r.workspace_id&&!r.comparison).length} competitions have no workspace.</p>${btn('Organize existing competitions','open-workspace','data-id="unassigned"')}</section>`;
  const data=S.workspaceSummary,t=data?.totals;
  const actions=btn('New benchmark','new-competition','',true)+(current?btn('Add existing competitions','workspace-members',`data-id="${e(id)}"`)+btn('Edit workspace','edit-workspace',`data-id="${e(id)}"`):'')+btn('New workspace','new-workspace')+btn('Load diagnostics','load-diagnostics');
  const title=head(current?.name||'Unassigned',current?.description||'Competition results in this workspace.',actions);
  const drafts=scoped(S.boot.drafts);
  const draftPanel=drafts.length?`<section class="panel"><h2>Ready to launch</h2>${drafts.map(d=>`<div class="workspace-draft"><div><strong>${e(d.config.name)}</strong><small>${d.config.models.length} participants</small></div><div class="actions">${btn('Edit','edit-draft',`data-id="${e(d.id)}"`)}${btn('Launch','launch',`data-id="${e(d.id)}"`,true)}</div></div>`).join('')}</section>`:'';
  if(!listedRuns().length)return title+draftPanel+empty(drafts.length?'No runs yet':'No benchmarks yet',drafts.length?'Launch a saved configuration above, or create another benchmark.':'Create a benchmark here, or add an existing one.');
  if(!data)return title+draftPanel+workspaceSkeleton('Statistics')+`<section class="panel flush"><div class="panel-head"><h2>Competitions</h2></div>${runTable(listedRuns())}</section>`;
  return title+draftPanel+
    `<div class="metrics">${metric('Competitions',fmt(t.competitions),'Exported copies excluded')}${metric('Strategies',`${t.submitted+t.frozen_strategies} / ${t.sessions+t.frozen_strategies}`,`${t.frozen_strategies} frozen · ${t.invalid} invalid · ${t.attention} need attention`)}${metric('Completed fights',data.performance_pending?'Loading…':fmt(t.completed_matches),data.performance_pending?'Reading fight results':`${t.preparation_matches} preparation · ${t.failed_matches} engine failures`)}${metric('Estimated API cost',money(t.known_cost_usd),`${money(t.reserved_usd)} reserved${t.unresolved_sessions?` · ${t.unresolved_sessions} unresolved`:''}`)}</div>
    <section class="panel workspace-resources"><div class="panel-title"><h2>Model resources</h2><details class="action-menu"><summary class="button">Download CSV</summary><div>${['summary','fights','sessions','results'].map(table=>`<a class="button" href="/api/results.csv?${query({workspace:id,table})}">${table==='summary'?'Workspace scores':table==='fights'?'Match results':table==='sessions'?'Usage & conversations':'Raw strategy results'}</a>`).join('')}</div></details></div>
    ${data.models.length?table(['Participant','Size (B)','Submitted','Input / output tokens','Estimated cost','Tool calls','Preparation time'],data.models.map(m=>`<tr><td><strong>${e(m.name)}</strong><small>${e(m.model||'Built-in strategy')}</small>${raw(m.configuration,'Configuration')}</td><td>${fmt(m.model_size_billion,3)}</td><td>${m.submitted} / ${m.sessions}<small>${m.invalid} invalid</small></td><td>${fmt(m.input_tokens)} / ${fmt(m.output_tokens)}${m.unmeasured_sessions?`<small>${m.unmeasured_sessions} conversations with missing measurements</small>`:''}</td><td>${money(m.known_cost_usd)}${Number(m.reserved_usd)?`<small>${money(m.reserved_usd)} reserved</small>`:''}</td><td>${fmt(m.tool_calls)}</td><td>${fmt(m.wall_seconds/60,1)} min</td></tr>`)):'<p class="muted">No model conversations yet.</p>'}</section>
    ${data.performance_pending?workspaceSkeleton('Performance'):`<section class="panel"><div class="panel-title"><h2>Performance</h2><label class="field">Comparison group<select id="workspace-group">${data.groups.map((g,i)=>`<option value="${i}" ${i===(S.workspaceGroup||0)?'selected':''}>${g.kind==='evaluation'?'Fixed-baseline evaluation':g.kind==='progression'?'Previous-round comparison':'Tournament'} · ${workspaceStage(g.stage)} · ${e(workspaceScenario(g.scenario))} · ${g.runs.length} competition${g.runs.length===1?'':'s'} · Group ${i+1}</option>`).join('')}</select></label></div><p class="muted">Groups keep different scenarios, preparation settings and opponent pools separate. Same-model fights are excluded from tournament scores.</p><div id="workspace-performance">${workspacePerformance(data.groups[S.workspaceGroup||0]||data.groups[0])}</div></section>`}

    <section class="panel flush"><div class="panel-head"><h2>Competitions</h2>${btn('New benchmark','new-competition')}</div>${runTable(listedRuns())}</section>
    ${data.excluded.length?`<details class="panel"><summary>${data.excluded.length} competitions excluded from statistics</summary>${data.excluded.map(r=>`<p>${e(r.run)}: ${e(r.reason)}</p>`).join('')}</details>`:''}`;
}
function workspaceScenario(scenario) {
  if(scenario.team_selection?.mode==='participant')return 'AI-built teams';
  if(scenario.preset==='dream-team')return 'Dream team';
  return Number(scenario.team_size||1)===1?'Simple duel':`Fixed team (${scenario.team_size} members)`;
}
function workspaceStage(stage) {
  if(stage==='tournament'||stage==='.')return 'Round 1';
  const match=stage.match(/g(\d+)-(tournament|panel)/);
  return match?`Round ${Number(match[1])+1}`:stage;
}
function resourceScatter(points, metric='cost', order, plotWidth=340) {
  const labels={size:'Model size (B parameters)',cost:'Mean preparation cost ($ / strategy)',time:'Mean preparation time (minutes / strategy)',tools:'Mean tool calls / strategy',tests:'Mean preparation fights / strategy',replays:'Mean replay reads / strategy',ops:'Engine operations / turn (thousands)',lines:'Mean lines of code',errors:'Mean tool call errors / strategy',compilations:'Mean compilation failures / strategy'};
  const eligible=points.filter(p=>RESOURCE_INTRINSIC.has(metric)||!p.reference);
  const valid=orderCandidates(eligible.filter(p=>p.score!=null&&Number.isFinite(p[metric])&&p[metric]>=0&&(metric!=='size'||p[metric]>0)),p=>p.model||p.label,undefined,order);
  if(!valid.length)return `<div class="overview-empty">${metric==='size'?'No model sizes recorded for this selection. Set the optional size in Participants.':'No complete measurements for this selection.'}</div>`;
  const W=plotWidth,H=300,L=52,R=W-20,T=18,B=244;
  const scale=niceChartScale(Math.max(...valid.map(p=>p[metric]))*1.05,W<500?2:4,{integer:['tools','tests','replays','errors','compilations','lines'].includes(metric),minStep:metric==='cost'&&chartPriceDigits!==null?10**-chartPriceDigits:0}),max=scale.max;
  const x=v=>L+(R-L)*v/max,y=v=>B-(B-T)*v;
  const digits=metric==='cost'&&chartPriceDigits!==null?chartPriceDigits:scale.digits;
  return `<div class="evolution-scroll" role="region" aria-label="Score and resource comparison" tabindex="0"><svg class="resource-scatter" data-plot-width="${plotWidth}" style="width:${W}px;min-width:${W}px" viewBox="0 0 ${W} ${H}" role="img" aria-label="Score versus ${e(labels[metric])}">
    ${[0,.25,.5,.75,1].map(v=>`<line x1="${L}" x2="${R}" y1="${y(v)}" y2="${y(v)}" stroke="#dfe7e4"/><text x="${L-8}" y="${y(v)+4}" text-anchor="end">${v*100}%</text>`).join('')}
    ${scale.ticks.map(v=>`<text x="${x(v)}" y="${B+20}" text-anchor="middle">${fmt(v,digits)}</text>`).join('')}
    <text x="${(L+R)/2}" y="${H-8}" text-anchor="middle">${e(labels[metric])}</text>
    ${valid.map((p,i)=>`<circle cx="${x(p[metric])}" cy="${y(p.score)}" r="6" fill="${p.color||seriesColor(i)}" stroke="white" stroke-width="1.5" tabindex="0" aria-label="${e(resourcePointLabel(p,metric))}" data-chart-model="${e(p.model||p.label)}" data-chart-label="${e(resourcePointLabel(p,metric))}"/>`).join('')}</svg></div>
    <div class="chart-legend">${valid.map((p,i)=>`<span tabindex="0" data-chart-model="${e(p.model||p.label)}" data-chart-label="${e(resourcePointLabel(p,metric))}"><i class="dot" style="background:${p.color||seriesColor(i)}"></i>${e(p.label)}</span>`).join('')}</div>
    ${valid.length<eligible.length?`<p class="chart-note">${countLabel(eligible.length-valid.length,'entry','entries')} with missing measurements excluded from this chart.</p>`:''}`;
}
const RESOURCE_LABELS={size:'Size (B)',cost:'Mean cost ($)',time:'Mean time (min)',tools:'Mean tool calls',tests:'Mean preparation fights',replays:'Mean replay reads',ops:'Engine operations / turn (k)',lines:'Lines of code',errors:'Mean tool errors',compilations:'Mean compilation failures'};
const RESOURCE_UNITS={size:'B parameters',cost:'$',time:'minute',tools:'tool call',tests:'preparation fight',replays:'replay read',ops:'k operations per turn',lines:'line of code',errors:'tool error',compilations:'compilation failure'};
const RESOURCE_AMOUNT_LABELS={size:'Model size (B)',cost:'Cost (USD)',time:'Time (min)',tools:'Tool calls',tests:'Preparation fights',replays:'Replay reads',ops:'Ops / turn (k)',lines:'Lines of code',errors:'Tool errors',compilations:'Compilation failures'};
// Measures of the model or of its AI rather than of preparation work: no per-strategy total, references included where measured.
const RESOURCE_INTRINSIC=new Set(['size','ops','lines']);
function resourceValue(value,metric) {
  return metric==='cost'?chartMoney(value):fmt(value,2);
}
function resourceTotalLabel(point,metric) {
  const total=point.totals?.[metric];
  return Number.isFinite(total)?resourceValue(total,metric)+' total':'Total unavailable';
}
function resourceEfficiencyCaption(metric) {
  if(metric==='ops')return 'Match score in percentage points divided by thousands of engine operations per fight turn.';
  if(metric==='lines')return 'Match score in percentage points divided by mean lines of code of the submitted AIs.';
  return metric==='size'?'Match score in percentage points divided by model size in billions of parameters.':
    'Match score in percentage points divided by average resource use per strategy.';
}
function resourcePointLabel(point,metric) {
  const units={size:'B parameters',cost:'',time:'min',tools:'tool calls',tests:'preparation fights',replays:'replay reads',ops:'k operations / turn',lines:'lines of code',errors:'tool errors',compilations:'compilation failures'};
  const value=[resourceValue(point[metric],metric),units[metric]].filter(Boolean).join(' ');
  return `${point.label} · ${pct(point.score)} · ${value}${RESOURCE_INTRINSIC.has(metric)?'':` / strategy · ${resourceTotalLabel(point,metric)}`}`;
}
function resourceBars(points,metric,order) {
  const eligible=points.filter(p=>RESOURCE_INTRINSIC.has(metric)||!p.reference);
  const rows=orderCandidates(eligible.filter(p=>p.score!=null&&Number.isFinite(p[metric])&&p[metric]>0)
    .map(p=>({...p,efficiency:100*p.score/p[metric]})),p=>p.model||p.label,
    (a,b)=>b.efficiency-a.efficiency||a.label.localeCompare(b.label),order);
  if(!rows.length)return '<p class="muted">No positive resource measurements for this selection. Efficiency is undefined for zero consumption.</p>';
  const unit=RESOURCE_UNITS[metric];
  const maximum=Math.max(...rows.map(p=>p.efficiency))||1;
  const amountHeading=RESOURCE_AMOUNT_LABELS[metric];
  return `<p class="muted">${resourceEfficiencyCaption(metric)}</p><div class="resource-bar-head"><span>Model</span><span class="resource-amount">${amountHeading}${RESOURCE_INTRINSIC.has(metric)?'':'<small>Avg. / total</small>'}</span><span>pp / ${e(unit)}</span></div><div class="resource-bar-list" role="region" aria-label="Performance per ${e(unit)}" tabindex="0">${rows.map(row=>{
    const value=fmt(row.efficiency,metric==='cost'?2:3);
    const label=`${resourcePointLabel(row,metric)} · ${value} percentage points / ${unit}`;
    const total=row.totals?.[metric];
    return `<div class="resource-score-row" data-chart-model="${e(row.model||row.label)}" data-chart-label="${e(label)}" tabindex="0"><strong>${e(row.label)}</strong><span class="resource-amount">${resourceValue(row[metric],metric)}${RESOURCE_INTRINSIC.has(metric)?'':`<small>${Number.isFinite(total)?resourceValue(total,metric):'Unavailable'}</small>`}</span><div class="resource-score"><div class="workspace-bar-track"><span style="width:${100*row.efficiency/maximum}%;background:${row.color}"></span></div><b>${value}</b></div></div>`;
  }).join('')}</div><div class="chart-legend">${[...new Map(rows.map(row=>[row.model||row.label,row])).values()].map(row=>`<span tabindex="0" data-chart-model="${e(row.model||row.label)}"><i class="dot" style="background:${row.color}"></i>${e(row.model||row.label)}</span>`).join('')}</div>${rows.length<eligible.length?`<small>${eligible.length-rows.length} entries with missing or zero resource measurements excluded; division by zero is undefined.</small>`:''}`;
}
function renderResourceChart(context) {
  const points=S.resourcePoints?.[context]||[],metric=S.resourceMetric||'cost';
  const order=context==='workspace'?S.workspaceResourceOrder:undefined;
  return S.resourceView==='bars'?resourceBars(points,metric,order):resourceScatter(points,metric,order,chartPlotWidth($('#'+context+'-resource-chart'),340));
}
function resourceComparisonTitle(metric=S.resourceMetric||'cost') {
  return S.resourceView==='bars'?`Score per ${metric==='cost'?'US dollar':RESOURCE_UNITS[metric]}`:`Score vs ${RESOURCE_LABELS[metric].toLowerCase()}`;
}
function resourcePanel(points, context) {
  const names=[...new Set(points.map(p=>p.model||p.label))].sort();
  points=points.map(p=>({...p,color:p.color||seriesColor(names.indexOf(p.model||p.label))}));
  S.resourcePoints ||= {};S.resourcePoints[context]=points;
  if(context!=='overview'&&['errors','compilations'].includes(S.resourceMetric))S.resourceMetric='cost';
  const metric=S.resourceMetric||'cost';
  return `<div class="resource-chart" ${context==='overview'?`data-comparison-export-context="${e(rankingOpponentLabel(overviewSettings()))}"`: ''} data-chart-key="resource:${e(context)}:${e(context==='workspace'?S.workspace:S.run)}"><div class="overview-section-head"><div><h3>${context==='overview'?e(resourceComparisonTitle()+' - '+competitionDisplayName()):'Performance vs resources'}</h3>${context==='overview'?`<p class="chart-subtitle">${e(rankingOpponentLabel(overviewSettings()))}</p>`:''}</div>${chartActions()}</div><div class="chart-toolbar"><label class="field">Display<select data-resource-view="${context}" aria-label="Resource chart display"><option value="bars" ${S.resourceView==='bars'?'selected':''}>Efficiency bars</option><option value="points" ${S.resourceView!=='bars'?'selected':''}>Score vs resource</option></select></label><label class="field">Compare by<select data-resource-axis="${context}">${[['size','Model size'],['cost','Preparation cost'],['time','Preparation time'],['tools','Tool calls'],['tests','Preparation fights'],['replays','Replay reads'],['ops','Engine operations / turn'],['lines','Lines of code'],...(context==='overview'?[['errors','Tool call errors'],['compilations','Compilation failures']]:[])].map(([id,name])=>`<option value="${id}" ${id===metric?'selected':''}>${name}</option>`).join('')}</select></label>${metric==='cost'?chartPriceControl():''}</div><div id="${context}-resource-chart">${renderResourceChart(context)}</div>${chartMethod("<p>Tool calls include failures. Preparation fights count both starting sides. Replay reads include pagination. Engine operations come from the fights of this selection; lines of code exclude blanks and comments. Tool errors and compilation failures count recorded preparation attempts, not combat events. Missing error measurements remain unknown.</p>","Resource measures")}</div>`;
}
function refreshResourcePanel(context) {
  clearChartHover();const chart=$('#'+context+'-resource-chart')?.closest('.resource-chart');
  if(chart)LiveDOM.replace(chart,resourcePanel(S.resourcePoints?.[context]||[],context));
}
function costToBeatTargets(d) {
  const state=overviewSettings();
  return state.costGoalTargets??(state.scoreOpponent?[state.scoreOpponent]:scoreOpponentChoices(d).filter(row=>row.reference).map(row=>row.id));
}
const GOAL_RESOURCES=[
  ['cost','Estimated API cost','Cost to beat'],['time','Preparation time (summed)','Time to beat'],
  ['tokens','Tokens','Tokens to beat'],['tools','Tool calls','Tool calls to beat'],
  ['tests','Preparation fights','Preparation fights to beat'],['replays','Replay reads','Replay reads to beat'],
];
function goalResourceLabel(metric) {return GOAL_RESOURCES.find(([id])=>id===metric)||GOAL_RESOURCES[0];}
function goalResourceValue(value,metric) {
  if(value==null)return 'Unknown';
  if(metric==='cost')return chartMoney(value);
  if(metric==='time')return value<60?`${fmt(value,1)} s`:value<3600?`${fmt(value/60,1)} min`:`${fmt(value/3600,2)} h`;
  return `${fmt(value)} ${metric==='tokens'?'tokens':metric==='tools'?'calls':metric==='tests'?'fights':'reads'}`;
}
function goalResourceTotals(sessions) {
  const usage=aggregateModelUsage(sessions),resources={cost:{...usage.cost},tokens:{...usage.tokens}};
  const pending=session=>session.in_flight||session.status==='needs_reconciliation'||Number(session.money_reserved||0)>0;
  const fields={time:['wall_seconds'],tools:['steps'],tests:['test_matches'],replays:['replay_reads'],tokens:['input_tokens','output_tokens']};
  for(const [metric,names] of Object.entries(fields)) {
    const total=resources[metric]||{value:null,partial:false};
    for(const session of sessions) {
      if(metric!=='tokens') {
        const value=session[names[0]];
        if(Number.isFinite(value)&&value>=0)total.value=(total.value??0)+value;
        else total.partial=true;
        if(pending(session))total.partial=true;
      }
      if(session.discarded_resources)for(const field of names) {
        const discarded=session.discarded_resources[field];
        if(Number.isFinite(discarded?.value)&&discarded.value>=0)total.value=(total.value??0)+discarded.value;
        if(!discarded||discarded.partial||discarded.value==null)total.partial=true;
      } else if(session.attempt>0||Number(session.discarded_attempt_cost_usd||0)>0)total.partial=true;
    }
    resources[metric]=total;
  }
  for(const session of sessions) {
    const discarded=Number(session.discarded_attempt_cost_usd??0);
    if(!Number.isFinite(discarded)||discarded<0)resources.cost.partial=true;
    else if(discarded>0)resources.cost.value=(resources.cost.value??0)+discarded;
  }
  return resources;
}
function costToBeatData(d) {
  const state=overviewSettings(),targets=costToBeatTargets(d),threshold=state.costGoalThreshold??.5,metric=goalResourceLabel(state.costGoalMetric)[0];
  const rows=CostToBeat.summarize(d,S.overviewMatches||[],{...runScope(),targets,threshold,identify:overviewIdentity}).map(row=>{
    const resources=goalResourceTotals(row.budget);
    return {...row,resources,cost:resources.cost,measure:resources[metric]};
  }).sort((a,b)=>(a.status==='reached'?0:1)-(b.status==='reached'?0:1)||
    (a.measure.partial||a.measure.value==null?Infinity:a.measure.value)-(b.measure.partial||b.measure.value==null?Infinity:b.measure.value)||a.model.localeCompare(b.model));
  return {targets,threshold,metric,rows};
}
function costToBeatPanel(d) {
  if(!window.CostToBeat)return `<section class="overview-card"><h2>Cost to beat - ${e(competitionDisplayName())}</h2><p class="muted">This view could not load. Restart the local server, then reload this page.</p></section>`;
  const {targets,threshold,metric,rows}=costToBeatData(d),selected=new Set(targets),choices=scoreOpponentChoices(d);
  for(const id of targets)if(!choices.some(row=>row.id===id))choices.push({id,label:participantName(id),reference:false});
  const comparison=`Score > ${fmt(threshold*100)}% against ${targets.length>1?'each of: ':''}${targets.length?targets.map(participantName).join(', '):'selected opponents'}`;
  const maximum=Math.max(0,...rows.map(row=>row.measure.value||0))||1;
  const status=row=>row.status==='reached'?`Reached in Round ${row.generation+1}`:row.status==='incomplete'?'Incomplete evaluations':'Not reached';
  const strategyLabel=row=>row.strategy?`Round ${(row.strategy.generation||0)+1} · ${text(row.strategy.condition||'initial')} · Rep. ${Number(row.strategy.replicate||0)+1}`:'No evaluated strategy';
  return `<section class="overview-card cost-goal-chart" id="cost-to-beat" data-goal-metric="${metric}" data-comparison-export-context="${e(comparison)}"><div class="overview-section-head"><div><h2>${goalResourceLabel(metric)[2]} - ${e(competitionDisplayName())}</h2><p class="chart-subtitle">${e(comparison)}</p></div>${chartActions(!targets.length||!rows.length)}</div><div class="chart-toolbar cost-goal-controls"><label class="field">Measure<select data-cost-goal-metric aria-label="Resources to beat measure">${GOAL_RESOURCES.map(([id,label])=>`<option value="${id}" ${id===metric?'selected':''}>${label}</option>`).join('')}</select></label><label class="field">Score above<select data-cost-goal-threshold aria-label="Goal score threshold">${[.5,.6,.75,.9].map(value=>`<option value="${value}" ${threshold===value?'selected':''}>${fmt(value*100)}% against every opponent</option>`).join('')}</select></label>${metric==='cost'?chartPriceControl():''}<details class="matrix-visibility cost-goal-picker"><summary class="button">Opponents · ${targets.length} selected</summary><div><div class="actions">${btn('All references','cost-goal-references')}${btn('Clear','cost-goal-clear')}</div><div class="matrix-model-list">${choices.map(row=>`<label class="check"><input type="checkbox" name="cost-goal-target" value="${e(row.id)}" ${selected.has(row.id)?'checked':''}><span>${e(row.label)}</span></label>`).join('')}</div></div></details></div><p class="chart-note">Cumulative preparation resources through the first successful round. All repetitions and tracks included; time sums preparation durations.</p>${!targets.length?'<div class="overview-empty">Choose the opponents you want to beat.</div>':!rows.length?'<div class="overview-empty">No generated candidates for this selection. Selected opponents are excluded as candidates.</div>':`<div class="cost-goal-rows">${rows.map(row=>`<div class="cost-goal-row" data-goal-model="${e(row.model)}" data-goal-status="${row.status}" data-goal-through="${row.through+1}"><div class="cost-goal-identity"><strong>${overviewSwatch(overviewColor(row.model))}${e(participantName(row.model))}</strong><small>${status(row)}</small></div><div class="workspace-bar-track"><span style="width:${100*(row.measure.value??0)/maximum}%;background:${row.status==='reached'?overviewColor(row.model):'var(--border)'}"></span></div><div class="cost-goal-amount"><strong>${goalResourceValue(row.measure.value,metric)}${row.measure.value!=null&&row.measure.partial?' +':''}</strong><small>${row.measure.partial?'Partial total · ':''}Through Round ${row.through+1}${row.status==='reached'?'':' · spent so far'}</small></div><div class="cost-goal-evidence">${row.status==='reached'?`Lowest opponent score: ${pct(row.strategy.worstScore)} · `:''}${row.strategy?`<a href="#${query({view:'run',run:S.run,tab:'code',session:row.strategy.id})}">${e(strategyLabel(row))}</a>`:'No evaluated strategy'}</div></div>`).join('')}</div><details class="overview-details"><summary>Scores against each opponent</summary>${table(['Model','Strategy','Opponent','Score','Completed fights','Coverage'],rows.flatMap(row=>(row.strategy?.scores||[]).map(score=>`<tr><td>${e(participantName(row.model))}</td><td>${e(strategyLabel(row))}</td><td>${e(participantName(score.target))}</td><td>${pct(score.score)}</td><td>${fmt(score.completed)}</td><td>${score.complete?'Complete':'Incomplete / missing'}</td></tr>`)))}</details>`}${chartMethod('<p>The first observed strategy must exceed the threshold separately against every selected opponent. Scores use wins + half draws; both starting sides and the recorded seed schedule must be complete. For each strategy and opponent, tournament fights take priority; otherwise evaluation fights are used. Preparation, self-play and previous-round diagnostics are excluded. Target models are excluded as candidates.</p><p>The selected resource total includes every preparation by that candidate model through the end of the successful round, including failed, withdrawn and discarded attempts, all tracks and repetitions. Model/track/repetition filters choose eligible strategies; a Round filter limits how far to look. Earlier-round spend remains included. This is a round-level total, not the exact instant of the first win. Original resource measurements of reused preparations are included where recorded. Time is summed preparation duration, not elapsed campaign time. Recorded archived attempts contribute their measurements; missing history, unknown usage and unsettled charges remain partial. Engine compute and opponent preparation costs are not included. Observed success is not a guarantee of future wins.</p>','Goal & resource totals')}</section>`;
}
function refreshCostToBeat() {
  clearChartHover();LiveDOM.replace($('#cost-to-beat'),costToBeatPanel(S.detail));
  const targets=new Set(costToBeatTargets(S.detail));
  for(const input of $$('[name="cost-goal-target"]'))input.checked=targets.has(input.value);
}
function overviewModelSize(d, id) {
  const pinned=d.model_metadata?.[id]?.model_size_billion;
  if(pinned!=null)return pinned;
  const specs=(d.metadata.manifest?.strategies||[]).filter(s=>s.origin?.variant===id);
  const sizes=[...new Set(specs.map(s=>s.origin.model_size_billion))];
  return sizes.length===1 && sizes[0]>0?sizes[0]:null;
}
function overviewResourcePoints(d,data) {
  const scores=new Map(data.models.map(row=>[row.model,row.score]));
  const ids=[...new Set([...scores.keys(),...data.sessions.map(session=>session.model)])];
  return ids.map(id=>{
    const sessions=data.sessions.filter(session=>session.model===id);
    const {cost}=aggregateModelUsage(sessions);
    const complete=field=>sessions.length&&sessions.every(s=>s[field]!=null)
      ?sessions.reduce((total,session)=>total+session[field],0):null;
    const seconds=complete('wall_seconds');
    const totals={
      tools:sessions.reduce((total,session)=>total+(session.steps||0),0),
      tests:sessions.reduce((total,session)=>total+(session.test_matches||0),0),
      replays:complete('replay_reads'),
      cost:cost.partial?null:cost.value,
      time:seconds==null?null:seconds/60,
    };
    const averages=Object.fromEntries(Object.entries(totals).map(([metric,total])=>
      [metric,total!=null&&sessions.length?total/sessions.length:null]));
    const faults=new Map((S.overviewFaults?.sessions||[]).map(row=>[row.session,row]));
    for(const [metric,field] of [['errors','tool_errors'],['compilations','failed_analyses']]) {
      const known=sessions.length&&sessions.every(session=>Number.isFinite(faults.get(session.id)?.[field]));
      totals[metric]=known?sessions.reduce((sum,session)=>sum+faults.get(session.id)[field],0):null;
      averages[metric]=known?totals[metric]/sessions.length:null;
    }
    const complexity=data.complexity?.find(row=>row.model===id);
    return {reference:d.metadata.config?.models.find(model=>model.id===id)?.provider==='mock' || (!sessions.length && !!d.metadata.manifest),
      model:id,label:participantName(id),color:overviewColor(id),score:scores.get(id)??null,size:overviewModelSize(d,id),
      totals,...averages,ops:complexity?.operations_per_turn==null?null:complexity.operations_per_turn/1000,lines:complexity?.lines??null};
  });
}

function workspacePerformance(group) {
  if(!group)return '<p class="muted">No evaluation results yet.</p>';
  const run=group.runs.length===1?group.runs[0]:null;
  const references=new Map(group.models.filter(m=>m.is_reference).map(m=>[m.name,m.chart_profile?.reference||'other']));
  S.workspaceResourceOrder={run,references};
  const models=[...group.models].sort((a,b)=>(b.score??-1)-(a.score??-1))
    .map(m=>({...m,color:comparisonChartColor(m.name,m.chart_profile,run)}));
  const content=resourcePanel(models.map(m=>({model:m.name,color:m.color,reference:m.is_reference,totals:{tools:m.total_tool_calls,tests:m.total_test_matches,replays:m.total_replay_reads,cost:m.total_cost_usd,time:m.total_wall_seconds==null?null:m.total_wall_seconds/60},tools:m.mean_tool_calls,tests:m.mean_test_matches,replays:m.mean_replay_reads,ops:m.mean_operations_per_turn==null?null:m.mean_operations_per_turn/1000,lines:m.mean_code_lines,label:`${participantName(m.name)} · ${m.round ? "R"+m.round : "Frozen"} · ${text(m.condition)}`,score:m.score,size:m.model_size_billion,cost:m.mean_cost_usd,time:m.mean_wall_seconds==null?null:m.mean_wall_seconds/60})),"workspace")+`<section class="workspace-chart"><div class="overview-section-head"><h3>Model scores</h3>${chartActions()}</div><div class="workspace-bars">${models.map(m=>`<div class="workspace-bar"><div><strong title="${e(m.name)}">${e(participantName(m.name))}</strong><small>${m.round ? `Round ${m.round}` : 'Frozen strategy'} · ${e(text(m.condition))}</small></div><div class="workspace-bar-track"><span style="width:${Math.max(0,Math.min(100,(m.score||0)*100))}%;${m.color?`background:${m.color}`:''}"></span></div><strong>${pct(m.score)}</strong></div>`).join('')}</div></section>`+
    table(['Participant','Size (B)','Score / B','Round / track','Win / draw / loss','Failed fights','Strategies'],group.models.map(m=>`<tr><td title="${e(m.name)}">${e(participantName(m.name))}</td><td>${fmt(m.model_size_billion,3)}</td><td>${fmt(m.score_per_billion,4)}</td><td>${m.round??'Frozen'} · ${e(text(m.condition))}</td><td>${m.wins} / ${m.draws} / ${m.losses}</td><td>${m.failed}</td><td>${m.conversations}</td></tr>`))+
    `<p class="muted">Mean score per conversation: win 1, draw 0.5, loss 0. ${group.internal_matches} same-model fights excluded. ${group.runs.length} competitions in this group.</p><details class="quiet-details"><summary>Included competitions & scenario</summary><div class="actions">${group.runs.map(id=>btn(e(S.boot.runs.find(r=>r.id===id)?.name||id),'open-run',`data-run="${e(id)}"`)).join('')}</div>${raw(group.scenario,'Scenario settings')}</details>`;
  const template=document.createElement('template');template.innerHTML=content;
  const views=[
    {id:'scores',label:'Model scores',content:template.content.querySelector('.workspace-chart')?.outerHTML||''},
    {id:'resources',label:'Performance vs resources',content:template.content.querySelector('.resource-chart')?.outerHTML||''},
    {id:'details',label:'Detailed results',content:template.content.querySelector('.table-scroll')?.outerHTML||''},
  ];
  const notes=[...template.content.children].filter(node=>node.matches('p,details')).map(node=>node.outerHTML).join('');
  return chartExplorer('workspace-analysis',views,S.workspaceChartView||'scores','Performance view')+notes;

}

function competitions() {
  const drafts=scoped(S.boot.drafts), runs=listedRuns();
  const jobs=S.boot.jobs.filter(j=>runs.some(r=>r.id===j.run));
  return (
    head(
      "Benchmarks",
      "Saved experiments and recorded runs.",
      btn("New benchmark", "new-competition", "", true),
    ) +
    `<section class="panel flush"><div class="panel-head"><div><h2>Saved configurations</h2><p>Editable until launch. Each run keeps its own copy.</p></div></div>${
      drafts.length
        ? `<div class="draft-grid">${drafts.map(d=>`<article class="draft-card"><h3>${e(d.config.name)}</h3><p>${countLabel(d.config.models.length,'participant')} · ${countLabel(d.config.replicates,'repetition')} · ${d.config.generations === null ? "Manual stop" : `${d.config.generations || 1} rounds`}</p><div class="draft-models">${d.config.models.map(m=>badge(m.id)).join("")}</div><div class="draft-card-actions">${btn("Edit", "edit-draft", `data-id="${e(d.id)}"`)}${btn("Launch", "launch", `data-id="${e(d.id)}"`, true)}<button class="icon-button" data-action="delete-draft" data-id="${e(d.id)}" aria-label="Remove ${e(d.config.name)}" title="Remove configuration">×</button></div></article>`).join("")}</div>`
        : `<p class="benchmark-empty">No saved configurations yet. Save an experiment to reuse its settings.</p>`
    }</section>` +
    `<section class="panel flush"><div class="panel-head"><div><h2>Run history</h2><p>Exported copies are excluded from aggregates.</p></div><input type="search" id="run-search" placeholder="Search benchmarks…" aria-label="Search benchmarks"></div><div id="run-table">${runTable(runs)}</div></section>` +
    (jobs.length
      ? `<details class="panel history-details"><summary>Process history <span>${jobs.length}</span></summary>${table(
          ["Name", "Status", "Started", ""],
          jobs
            .slice(0, 12)
            .map(
              (j) =>
                `<tr><td>${e(j.name)}<small>${e(j.run)}</small></td><td>${status(j.status)}</td><td>${date(j.started_at)}</td><td>${btn("Journal", "job-log", `data-id="${e(j.id)}"`)}</td></tr>`,
            ),
        )}</details>`
      : "")
  );
}
function openDialog(title, subtitle, body) {
  hideHelp();
  $("#dialog-content").innerHTML =
    `<div class="dialog-head"><div><h2 id="dialog-title">${e(title)}</h2><p>${e(subtitle)}</p></div><button class="icon-button" data-action="close-dialog" aria-label="Close">×</button></div><div id="dialog-error" class="notice error dialog-error" role="alert" tabindex="-1" hidden></div>${body}`;
  if (!$("#dialog").open) $("#dialog").showModal();
}
function renderModelCatalog() {
  const term = $("#model-search").value.toLowerCase();
  const models = (S.catalogModels || []).filter((m) =>
    `${m.id} ${m.name}`.toLowerCase().includes(term),
  );
  $("#available-models").innerHTML = models.length
    ? models
        .map(
          (m) =>
            `<button type="button" class="model-option" data-action="select-model" data-model="${e(m.id)}"><strong>${e(m.name || m.id)}</strong><code>${e(m.id)}</code><small>${e(m.availability || "Listed by API; chat and tool support unverified")}</small></button>`,
        )
        .join("")
    : `<p>No matching models.</p>`;
}
function reasoningLabel(parameters = {}) {
  if (parameters.reasoning_effort != null) return String(parameters.reasoning_effort);
  if (parameters.output_config?.effort != null) return String(parameters.output_config.effort);
  const thinking = parameters.thinking_config || parameters.thinkingConfig || parameters.thinking;
  return thinking ? JSON.stringify(thinking) : "Provider default (not specified)";
}
function anthropicEfforts(model) {
  const name = model.toLowerCase();
  if (/^claude-(?:opus|sonnet)-4-6(?:-|$)/.test(name)) return ["low", "medium", "high", "max"];
  if (/^claude-opus-4-5(?:-|$)/.test(name)) return ["low", "medium", "high"];
  if (/^claude-(?:3(?:[.-]|$)|(?:haiku|sonnet)-4-5(?:-|$)|(?:opus|sonnet)-4(?:-[01])?(?:-[0-9]{8}|$))/.test(name)) return [];
  return ["low", "medium", "high", "xhigh", "max"];
}
function reasoningEffort(provider, parameters={}) {
  return (provider==='anthropic'?parameters.output_config?.effort:parameters.reasoning_effort)??'';
}
function reasoningEffortLevels(provider, model) {
  if(provider==='anthropic')return anthropicEfforts(model);
  if(SUBSCRIPTION_PROVIDERS.includes(provider))return ['low','medium','high','xhigh',...(provider==='claude-code'?['max']:[])];
  if(!['openai','openai-compatible'].includes(provider))return [];
  return model.toLowerCase()==='gpt-6.1-sol'
    ?['low','medium','high','xhigh']:['none','minimal','low','medium','high','xhigh'];
}
function reasoningField(provider, parameters = {}, model = "") {
  if (provider === "anthropic") {
    const selected = Object.hasOwn(parameters, "reasoning_effort") ? parameters.reasoning_effort ?? "" : parameters.output_config?.effort ?? "";
    const allowed = anthropicEfforts(model);
    return `<label class="field full">${fieldHeading("Reasoning effort", "Anthropic effort for supported Claude models. Provider default omits the effort. Older Claude models may only support a thinking token budget in Advanced settings.")}<select name="reasoning_effort" data-initial="${e(selected)}" data-anthropic-effort>${["", "low", "medium", "high", "xhigh", "max"].map(value => `<option value="${value}" ${value && !allowed.includes(value) ? "disabled" : ""} ${selected === value ? "selected" : ""}>${value || "Provider default (do not send)"}</option>`).join("")}</select></label>`;
  }
  if (!["openai", "openai-compatible"].includes(provider))
    return `<div class="field full"><small>Reasoning requested: ${e(reasoningLabel(parameters))}. Configure provider-specific thinking settings in the JSON parameters below.</small></div>`;
  const selected = parameters.reasoning_effort ?? "";
  const restricted = model.toLowerCase() === "gpt-6.1-sol";
  const levels = ["", "none", "minimal", "low", "medium", "high", "xhigh"];
  if (!levels.includes(selected)) levels.push(selected);
  return `<label class="field full">${fieldHeading("Reasoning effort", "Supported levels depend on the model and endpoint. For gpt-6.1-sol use low, medium, high or xhigh. Default omits the parameter; it does not mean medium. The journal records the requested value. GPT-6 reasoning uses Responses with function tools; Responses does not support seed. This does not expose hidden reasoning.")}<select name="reasoning_effort" data-initial="${e(selected)}">${levels.map(value => `<option value="${e(value)}" ${restricted && ["none", "minimal"].includes(value) ? "disabled" : ""} ${value === selected ? "selected" : ""}>${e(value || "Provider default (do not send)")}</option>`).join("")}</select></label>`;
}
function participantDialog(identifier = null, provider = null, connection = null) {
  const m = identifier
    ? S.boot.participants.find((p) => p.spec.id === identifier).spec
    : connection || {};
  if (m.profile === 'saved-strategy') {
    const origin=m.strategy.origin;
    openDialog(participantName(m.id),`Saved strategy · ${m.id}`,`<form data-form="participant-name" data-id="${e(m.id)}">
      ${field("Display name","display_name",savedParticipantName(m.id),"text","Optional label for charts. Leave blank to use the participant ID.",'maxlength="80"')}
      <div class="form-footer"><button type="submit" class="button primary">Save name</button></div></form>
      <p>${origin.reference && !origin.run ? "Fixed reference code. Adapts to the selected scenario and roster when added; unchanged during the competition. No model calls." : "Frozen code and team. No model calls; unchanged in every round. Use its original scenario."}</p>${savedStrategy(m)?`<p>${origin.reference?'Reference strategy: benchmarks with the same game rules can fight it outside the standings.':'Use it as a reference strategy to measure benchmarks with the same game rules against it, outside the standings.'}</p><div class="actions">${referenceButton(m)}</div>`:''}<p>Source: ${e(origin.run || origin.reference)}${origin.session ? ' · '+e(origin.session) : ''}</p><p>${Object.keys(m.strategy.files).length} files</p>${origin.run ? `<a class="button" href="#${query({view:'run',run:origin.run,tab:'code',session:origin.session})}" data-action="saved-source" data-run="${e(origin.run)}" data-session="${e(origin.session)}">Inspect source</a>` : `<pre>${e(m.strategy.files['main.leek'])}</pre>`}`);
    return;
  }
  S.editParticipant = identifier;
  const p = provider || m.provider || "mock",
    pricing = m.pricing || {};
  openDialog(
    identifier ? "Edit participant" : "New participant",
    "",
    `<form data-form="participant">${!identifier && (S.boot.providers||[]).length ? selectField('Saved provider','saved_provider',[['','Custom connection'],...S.boot.providers.map(row=>[row.spec.id,row.spec.id])],connection?.id||'') : ''}<section class="form-section"><h3>Profile</h3><div class="form-grid">${field("Participant ID", "id", (connection ? "" : m.id) || "", "text", "Letters, digits and hyphens; up to 40 characters.", `required pattern="[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,39}" ${identifier ? "readonly" : ""}`)}${field("Display name", "display_name", savedParticipantName(identifier), "text", "Optional label for charts. Leave blank to use the participant ID.", 'maxlength="80"')}${selectField(
      "Provider",
      "provider",
      [
        ["mock", "Mock (no API calls)"],
        ["openai", "OpenAI"],
        ["anthropic", "Anthropic"],
        ["gemini", "Google Gemini"],
        ["openai-compatible", "OpenAI-compatible API"],
        ["claude-code", "Claude Code (subscription)"],
        ["codex", "Codex (subscription)"],
      ],
      p,
    )}${p!=='mock'&&!SUBSCRIPTION_PROVIDERS.includes(p)?field("Exact model ID", "model", m.model || "", "text", "The exact ID accepted by the API.", "required"):''}
 ${
   p === "mock"
     ? selectField(
         "Mock behavior",
         "profile",
         S.boot.profiles.map((v) => [v, v]),
         m.profile || "single-shot",
         "single-shot submits a simple strategy; repair-and-submit fixes a script and submits rush.",
       )
     : SUBSCRIPTION_PROVIDERS.includes(p) ? `</div></section><section class="form-section"><h3>Subscription</h3><div class="form-grid"><p class="muted full">Uses your local CLI account. Sign in with ${p === 'claude-code' ? 'claude auth login' : 'codex login'}. Plan limits apply. Disable additional usage or paid credits in your account to avoid extra charges.</p>${field('Model ID or CLI alias','model',m.provider===p?m.model||'':'','text',p==='claude-code'?'For example, sonnet or opus.':'Enter a Codex model available on your ChatGPT plan.','required')}${selectField('Reasoning effort','reasoning_effort',[['','Provider default'],...['low','medium','high','xhigh',...(p==='claude-code'?['max']:[])].map(v=>[v,v])],m.parameters?.reasoning_effort||'','',m.provider===p&&m.parameters?.cli_tools===true?'required':'')}<div class="field full"><label class="check"><input type="checkbox" name="cli_tools" ${m.provider===p&&m.parameters?.cli_tools===true?'checked':''}>Let the CLI use its own tools</label><small>Off by default: the model only uses Arena's tools, like API models. On: the CLI uses your own configuration (its tools, MCP servers, customizations and permission or sandbox rules) and can, for example, search the web, or read files and run commands on this machine, including other participants' strategies. Choose a reasoning effort: Provider default would come from that configuration. Tools that need approval are refused unless your CLI settings allow them. Internal tool use is recorded with each response but not counted as Arena tool calls, and results are not comparable with participants limited to Arena's tools.</small></div>${field('Call timeout (seconds)','timeout_seconds',m.timeout_seconds||300,'number','Maximum duration of one CLI call. Allow more time when the CLI uses its own tools.','required min="1" max="3600"')}${field('Model size (B parameters), optional','model_size_billion',m.model_size_billion??'','number','','min="0.000001" step="any"')}`
     : `</div></section><section class="form-section"><h3>Connection</h3><div class="form-grid">${field("API key environment variable", "api_key_env", m.api_key_env || defaultKeyBinding(p), "text", "Name of the server environment variable containing the key, or the name under which to store a session key entered below.", "required")}<label class="field full">API key (this server session only)<input name="secret" type="password" autocomplete="new-password" placeholder="Optional for local compatible servers; otherwise leave blank to keep the key"><small>Not returned to the browser or written to configuration files.</small></label>${p === "openai-compatible" ? field("Full API endpoint", "endpoint", m.endpoint || "", "url", "Ollama: http://localhost:11434/v1/chat/completions. HTTP is allowed on loopback; remote servers require HTTPS. API keys are optional for local compatible servers.", "required") : p === "openai" ? '<p class="muted">Uses the official OpenAI API. No endpoint required.</p>' : m.endpoint ? field("HTTPS endpoint", "endpoint", m.endpoint, "url") : ""}</div></section><section class="form-section"><h3>Model</h3><div class="form-grid"><div class="field full">${btn("Load models", "list-models")}<label class="field" hidden id="model-search-field">Search models<input type="search" id="model-search" placeholder="Filter by model name or ID"></label><div id="available-models" class="model-catalog" role="group" aria-label="Available models" hidden></div><small id="model-list-status">Load models available to the configured API key. You can also enter an ID manually.</small><details id="excluded-models" hidden><summary>Excluded models</summary><div id="excluded-model-list"></div></details></div>${reasoningField(p, m.parameters || {}, m.model || "")}${field("Model size (B parameters), optional", "model_size_billion", m.model_size_billion ?? "", "number", "Total parameters in billions: 7 for 7B, 0.5 for 500M. For MoE use total parameters, not active parameters. This is not disk size or VRAM usage. Leave blank when unknown.", 'min="0.000001" max="1000000" step="any"')}</div></section><details class="form-section form-disclosure" ${!identifier ? "open" : ""}><summary>Token pricing <span>USD per million</span></summary><div class="form-grid">${field("Input price / million tokens ($)", "input_price", pricing.input_per_million ?? "", "number", "", 'required min="0" step="any"')}${field("Output price / million tokens ($)", "output_price", pricing.output_per_million ?? "", "number", "", 'required min="0" step="any"')}${field("Price date", "pricing_date", pricing.date || new Date().toISOString().slice(0, 10), "date", "", "required")}${field("Cache read price / million ($), optional", "cached_price", pricing.cached_input_per_million ?? "", "number", "Blank uses the standard input price.", 'min="0" step="any"')}${field("Cache write price / million ($), optional", "creation_price", pricing.cache_creation_per_million ?? "", "number", "", 'min="0" step="any"')}</div></details><details class="form-section form-disclosure"><summary>Advanced settings <span>Limits, retries & parameters</span></summary><div class="form-grid">${field("Maximum input per call (tokens)", "max_input_tokens_per_call", m.max_input_tokens_per_call ?? "", "number", "Optional. Blank disables local input admission limits.", 'min="1"')}${field("Maximum output per call (tokens)", "max_output_tokens", m.max_output_tokens ?? "", "number", p === "anthropic" ? "Required by Anthropic (max_tokens)." : "Optional. Blank uses the API default; one call may exceed the remaining financial budget.", p === "anthropic" ? 'required min="1"' : 'min="1"')}${field("Call timeout (seconds)", "timeout_seconds", m.timeout_seconds || 60, "number", "Socket connection/read timeout. Streaming activity can keep a call open longer.", 'required min="1" max="3600"')}${field("Pause after no provider output (seconds)","inactivity_timeout_seconds",m.inactivity_timeout_seconds??300,"number","Pauses this conversation and frees its request slot when no text, reasoning or tool output arrives. Keepalive signals do not count. Increase for long silent reasoning or local prompt processing.",'required min="1" max="3600"')}${field("Retries on HTTP 429", "max_retries", m.max_retries ?? 1, "number", "Calls with unknown outcomes are not retried automatically.", 'required min="0" max="3"')}${p === "anthropic" ? `<p class="muted">Seed: not available in the Anthropic API.</p>` : field("Model seed", "model_seed", m.parameters?.seed ?? (identifier ? "" : 0), "number", p === "openai-compatible" ? "Server support varies. Identical output is not guaranteed." : "Sent with every call when supported by the model. Identical output is not guaranteed.", 'min="0" max="2147483647"')}<label class="field full">Model parameters (JSON)<textarea name="parameters" class="mono">${e(pretty(m.parameters || {}))}</textarea><small>API-specific options such as temperature and top_p. Use the seed and reasoning controls above. The reasoning selector is authoritative; it overrides reasoning_effort (OpenAI) or output_config.effort (Anthropic).</small></label>`
 }</div>${p === "mock" || SUBSCRIPTION_PROVIDERS.includes(p) ? "</section>" : "</details>"}<div class="form-footer">${btn("Cancel", "close-dialog")}<button type="submit" class="button primary">Save participant</button></div></form>`,
  );
}
const ENTITY_FIELDS = [
  ["level", "Level", 100],
  ["life", "HP", 600],
  ["strength", "Strength", 100],
  ["agility", "Agility", 0],
  ["frequency", "Frequency", 100],
  ["wisdom", "Wisdom", 0],
  ["resistance", "Resistance", 0],
  ["science", "Science", 0],
  ["magic", "Magic", 0],
  ["tp", "AP per turn", 12],
  ["mp", "MP per turn", 5],
  ["cores", "Cores", 10],
  ["ram", "RAM / chip slots", 6],
];
function componentIds(pieces) {
  return pieces.map((piece) =>
    typeof piece === "object" ? piece.template : piece,
  );
}
function componentBonuses(pieces) {
  const result = {};
  for (const piece of pieces || []) {
    const item =
      S.equipment.components[
        typeof piece === "object" ? piece.template : piece
      ];
    for (const [key, value] of item?.stats || [])
      result[key] = (result[key] || 0) + value;
    if (typeof piece === "object")
      for (const [key, value] of Object.entries(piece.stats || {}))
        result[key] = (result[key] || 0) + value;
  }
  return result;
}
function withComponents(stats, pieces) {
  const bonus = componentBonuses(pieces);
  return Object.fromEntries(
    Object.entries(stats).map(([key, value]) => [
      key,
      value + (bonus[key] || 0),
    ]),
  );
}
function selectedComponents(section) {
  const original = JSON.parse(section.dataset.componentInstances || "[]");
  return String(
    section.querySelector(
      'input[name="' +
        memberGearName(Number(section.dataset.memberBuild), "components") +
        '"]',
    ).value,
  )
    .split(",")
    .filter((v) => v.trim())
    .map(Number)
    .map(
      (id) =>
        original.find(
          (piece) => typeof piece === "object" && piece.template === id,
        ) || id,
    );
}
function syncComponentStats(section) {
  if (!section) return;
  const old = JSON.parse(section.dataset.componentBonus || "{}"),
    next = componentBonuses(selectedComponents(section));
  for (const input of $$("input[data-stat]", section))
    input.value =
      Number(input.value) +
      (next[input.dataset.stat] || 0) -
      (old[input.dataset.stat] || 0);
  section.dataset.componentBonus = JSON.stringify(next);
}
function equipmentPicker(label, name, kind, ids, allowlist = false) {
  const catalog = S.equipment?.[kind] || {};
  const names = ids.map((id) => catalog[id]?.name || `Unknown ID ${id}`);
  const emptyLabel = allowlist ? "All eligible items" : "None";
  const help = allowlist
    ? "Select the equipment participants may choose. An empty selection allows all catalog items; realistic mode also enforces the member level."
    : "Equipment for this leek, used by both sides and fixed reference opponents. An empty selection equips none.";
  return `<div class="field full">${fieldHeading(label, help)}<input type="hidden" name="${name}" value="${e(ids.join(", "))}"><details class="equipment-picker" data-kind="${kind}" data-name="${name}" data-empty="${emptyLabel}"><summary><span class="equipment-selection">${e(names.join(", ") || emptyLabel)}</span></summary><div class="equipment-picker-body"><label class="field">Search ${kind}<input type="search" class="equipment-search" placeholder="Name or ID"></label><div class="equipment-options">${Object.entries(
    catalog,
  )
    .sort(
      (a, b) => a[1].level - b[1].level || a[1].name.localeCompare(b[1].name),
    )
    .map(
      ([id, item]) =>
        `<article class="equipment-option" data-search="${e(`${id} ${item.name}`.toLowerCase())}"><label class="check"><input type="checkbox" class="equipment-check" value="${e(id)}" ${ids.includes(Number(id)) ? "checked" : ""}><strong>${e(item.name)}</strong><span>ID ${e(id)} · level ${e(item.level)}</span></label><small>${item.restricted_reason ? `<strong>${e(item.restricted_reason)}</strong><br>` : ""}${kind === "components" ? `${item.slots} / 8 slots · ${(item.stats || []).map(([key, value]) => `${value > 0 ? "+" : ""}${value} ${key}`).join(" · ")}</small><details><summary>Item details</summary><p>Bonuses are added after capital allocation. Each template can be equipped once. Recovery components consume three slots. Realistic mode validates component levels, slots and alteration charge against the frozen public catalog. Alteration deltas are included in the final stats.</p>${raw(item, "Component definition")}</details></article>` : `${e(item.cost)} AP · range ${e(item.min_range)}–${e(item.max_range)} · ${item.los ? "line of sight required" : "no line of sight required"}</small><details><summary>Item details</summary><p>These values come from the pinned engine catalog. Effects depend on the member stats and target rules.</p><dl><dt>Cooldown</dt><dd>${e(item.cooldown ?? "Not applicable")} turns</dd><dt>Uses per turn</dt><dd>${e(item.max_uses ?? "Not specified")}</dd><dt>Effects</dt><dd>${(item.effects || []).map((effect) => `${e(S.equipment.effects[String(effect.type)] || `Effect ${effect.type}`)}: base ${e(effect.value1)} + random component ${e(effect.value2)}; duration ${e(effect.turns)} turns`).join("<br>") || "None"}</dd></dl>${raw(item, "Full pinned item definition")}</details></article>`}`,
    )
    .join(
      "",
    )}</div><small class="equipment-level-status" role="status"></small><small>${kind === "components" ? `Public component catalog · game data ${e(S.equipment?.component_snapshot?.master_version)}` : `Player equipment catalog · pinned engine ${e(S.equipment?.snapshot?.slice(0, 12))}`}. <a href="#view=help" target="_blank" rel="noopener">Equipment and API guide</a></small></div></details></div>`;
}
function updateEquipmentLevels() {
  const form = $("#competition-form");
  if (!form || form.elements.team_mode.value === "participant") return;
  const limited = form.elements.realistic_stats.checked,
    level = Number(form.elements.entity_level.value);
  if (!Number.isInteger(level) || level < 1 || (limited && level > 301)) return;
  const allRemoved = [];
  for (const picker of $$(".equipment-picker", form)) {
    const removed = [];
    const memberLevel = Number(
      picker
        .closest("[data-member-build]")
        ?.querySelector("[data-member-level]")?.value || level,
    );
    for (const input of $$(".equipment-check", picker)) {
      const item = S.equipment[picker.dataset.kind][input.value],
        locked =
          limited &&
          (item.level > memberLevel ||
            !!item.restricted_reason ||
            (picker.dataset.kind === "components" && item.level == null));
      input.disabled = locked;
      input
        .closest(".equipment-option")
        .classList.toggle("equipment-locked", locked);
      input.title = locked
        ? item.restricted_reason ||
          `Requires level ${item.level}; leek level is ${level}`
        : "";
      if (locked && input.checked) {
        input.checked = false;
        removed.push(item.name);
      }
    }
    const checked = $$(".equipment-check:checked", picker).map((input) =>
      Number(input.value),
    );
    const previous = String(form.elements[picker.dataset.name].value)
      .split(",")
      .filter((id) => id.trim())
      .map(Number);
    const selected = [
      ...previous.filter((id) => checked.includes(id)),
      ...checked.filter((id) => !previous.includes(id)),
    ];
    form.elements[picker.dataset.name].value = selected.join(", ");
    if (picker.dataset.kind === "components")
      syncComponentStats(picker.closest("[data-member-build]"));
    $(".equipment-selection", picker).textContent =
      selected
        .map((id) => S.equipment[picker.dataset.kind][id]?.name || id)
        .join(", ") || picker.dataset.empty;
    const status = $(".equipment-level-status", picker);
    allRemoved.push(...removed);
    if (removed.length)
      status.textContent = `Removed ineligible items at level ${level}: ${removed.join(", ")}.`;
    else if (!status.textContent.startsWith("Removed"))
      status.textContent = limited
        ? `Items above level ${level} are locked in realistic mode. Boss and summon-only chips are excluded in every mode.`
        : "Free mode: all player-equipment levels are selectable. Boss and summon-only chips remain excluded.";
  }
  if (allRemoved.length) {
    const warning = $("#equipment-removals", form);
    warning.textContent = `Removed ineligible equipment at level ${level}: ${[...new Set(allRemoved)].join(", ")}.`;
    warning.hidden = false;
  }
}
function capitalTotal(level) {
  return (
    50 +
    (level - 1) * 5 +
    Math.floor(level / 100) * 45 +
    (level === 301 ? 95 : 0)
  );
}
function defaultCapital(level) {
  let remaining = capitalTotal(level);
  const capital = {};
  for (const [key, target] of [
    ["cores", 140],
    ["tp", 65],
    ["mp", 60],
    ["life", 50],
    ["strength", 50],
  ]) {
    capital[key] = Math.min(remaining, target);
    remaining -= capital[key];
  }
  return capital;
}
function statsForCapital(level, capital) {
  const rules = S.equipment.stat_rules,
    result = {};
  for (const [key, steps] of Object.entries(rules.costs)) {
    let remaining = Math.max(0, Math.min(100000, Number(capital[key]) || 0)),
      bonus = 0;
    while (remaining > 0) {
      const step = [...steps].reverse().find((s) => bonus >= s.step);
      if (remaining < step.capital) break;
      remaining -= step.capital;
      bonus += step.sup;
    }
    result[key] =
      (rules.base[key] || 0) + bonus + (key === "life" ? (level - 1) * 3 : 0);
  }
  return result;
}
function baseStat(key, level) {
  return (
    (S.equipment.stat_rules.base[key] || 0) +
    (key === "life" ? (level - 1) * 3 : 0)
  );
}
function statChoices(key, level) {
  level = Math.max(1, Math.min(301, Number(level) || 1));
  const choices = [{ value: baseStat(key, level), cost: 0 }];
  let bonus = 0,
    cost = 0;
  const steps = S.equipment.stat_rules.costs[key];
  while (cost <= capitalTotal(level)) {
    const step = [...steps].reverse().find((s) => bonus >= s.step);
    cost += step.capital;
    bonus += step.sup;
    if (cost <= capitalTotal(level))
      choices.push({ value: baseStat(key, level) + bonus, cost });
  }
  return choices;
}
function customSliderMax(key, level, value) {
  if (key === "ram") return 50;
  if (key === "cores") return 100;
  return Math.min(
    100000,
    Math.max(statChoices(key, level).at(-1).value, Number(value) * 2, 1),
  );
}
function capitalForStat(key, value, level) {
  const choices = statChoices(key, level);
  return (
    choices.find((c) => c.value >= value) || { cost: capitalTotal(level) + 1 }
  ).cost;
}
function memberGearName(index, kind) {
  return index ? `member_${index}_${kind}` : kind;
}
function readStatBuilds(form) {
  const mode = $("#member-stat-builds", form).dataset.mode;
  return $$("[data-member-build]", form).map((section, index) => {
    const level = Number($("[data-member-level]", section).value);
    const components = selectedComponents(section),
      bonus = componentBonuses(components);
    const values = Object.fromEntries(
      $$("input[data-stat]", section).map((input) => [
        input.dataset.stat,
        mode === "realistic-v1"
          ? capitalForStat(
              input.dataset.stat,
              Number(input.value) - (bonus[input.dataset.stat] || 0),
              level,
            )
          : Number(input.value),
      ]),
    );
    return {
      level,
      name: $("[data-member-name]", section).value,
      components,
      [mode === "realistic-v1" ? "capital" : "stats"]: values,
      ...Object.fromEntries(
        ["weapons", "chips"].map((kind) => [
          kind,
          String(form.elements[memberGearName(index, kind)]?.value || "")
            .split(",")
            .filter((s) => s.trim())
            .map(Number),
        ]),
      ),
    };
  });
}
function memberBuildsMarkup(scenario) {
  const realistic = scenario.stats_mode === "realistic-v1";
  const groups = [
    ["Offense", ["strength", "science", "magic"]],
    ["Survival", ["life", "resistance", "wisdom", "agility"]],
    ["Turn resources", ["tp", "mp", "frequency", "cores", "ram"]],
  ];
  return `<div id="member-stat-builds" class="character-roster" data-mode="${realistic ? "realistic-v1" : "free"}"><nav class="character-tabs" aria-label="Team members">${Array.from({ length: scenario.team_size }, (_, i) => `<button type="button" class="button ${i === 0 ? "primary" : ""}" aria-pressed="${i === 0}" data-action="character-tab" data-index="${i}">${i + 1} · ${e(scenario.member_stats?.[i]?.name || `Leek ${i + 1}`)}</button>`).join("")}</nav>${Array.from(
    { length: scenario.team_size },
    (_, index) => {
      const spec = scenario.member_stats?.[index] || {},
        level = spec.level ?? scenario.entity.level;
      const bonus = componentBonuses(spec.components || []);
      const values = realistic
        ? withComponents(
            statsForCapital(level, spec.capital || defaultCapital(level)),
            spec.components || [],
          )
        : { ...scenario.entity, ...spec.stats };
      return `<article class="character-card" data-member-build="${index}" data-component-instances="${e(JSON.stringify(spec.components || []))}" data-component-bonus="${e(JSON.stringify(bonus))}" ${index ? "hidden" : ""}><header class="character-header"><div class="character-avatar" aria-hidden="true">${index + 1}</div><div><label>Leek name<input data-member-name name="member_${index}_name" value="${e(spec.name || `Leek ${index + 1}`)}" maxlength="80"></label><label class="character-level">Level <input data-member-level name="member_${index}_level" type="number" min="1" max="${realistic ? 301 : 100000}" value="${level}" required></label></div></header><div class="character-highlights"></div><div class="member-stat-summary" role="status" aria-live="polite"></div><progress class="capital-meter" max="${capitalTotal(level)}" value="0" aria-label="Leek ${index + 1} capital spent" ${realistic ? "" : "hidden"}></progress><div class="character-stats">${groups
        .map(
          ([group, keys]) =>
            `<section class="stat-group"><h4>${group}</h4>${keys
              .map((key) => {
                const label = ENTITY_FIELDS.find(([k]) => k === key)[1],
                  value = values[key] ?? 0;
                const choices = realistic ? statChoices(key, level) : null;
                const min = realistic
                  ? choices[0].value + (bonus[key] || 0)
                  : ["life", "ram", "cores"].includes(key)
                    ? 1
                    : ["tp", "mp"].includes(key)
                      ? 0
                      : -100000;
                const max = realistic
                  ? choices.at(-1).value + (bonus[key] || 0)
                  : customSliderMax(key, level, value);
                const numberMax = realistic
                  ? max
                  : key === "ram"
                    ? 50
                    : key === "cores"
                      ? 100
                      : 100000;
                return `<div class="stat-row" data-stat-row="${key}">${fieldHeading(label, FIELD_HELP["entity_" + key] || "", false)}<div class="stat-controls"><input type="range" data-stat-slider="${key}" aria-label="Leek ${index + 1} ${label} slider" min="${min}" max="${max}" value="${value}"><input type="number" name="member_${index}_${key}" data-stat="${key}" aria-label="Leek ${index + 1} ${label}" min="${min}" max="${numberMax}" value="${value}" required></div><small class="stat-cost"></small></div>`;
              })
              .join("")}</section>`,
        )
        .join(
          "",
        )}</div><section class="character-equipment"><h4>Equipment</h4><div class="equipment-capacity"></div>${["weapons", "chips", "components"].map((kind) => equipmentPicker(kind === "weapons" ? "Weapons" : kind === "chips" ? "Chips" : "Components", memberGearName(index, kind), kind, kind === "components" ? componentIds(spec.components || []) : (spec[kind] ?? scenario.entity[kind] ?? []))).join("")}</section></article>`;
    },
  ).join("")}</div>`;
}
function statsEditor(scenario) {
  return `<section id="stats-editor"><h3>Team roster</h3><label class="check"><input type="checkbox" name="realistic_stats" ${scenario.stats_mode === "realistic-v1" ? "checked" : ""}>Realistic stats (capital, components and alterations)</label><p class="muted">Adjust final stats. Capital costs and remaining points update below. ${btn("Official rules and scope", "reference", 'data-document="stats"')}</p>${field("Level (all members)", "entity_level", scenario.entity.level, "number", "Changing this sets every member's level. Individual levels can then be adjusted on each card.", 'required min="1" max="100000"')}<p id="stats-validation" class="notice" role="status" hidden></p><p id="equipment-removals" class="notice warn" role="status" hidden></p>${memberBuildsMarkup(scenario)}</section>`;
}
function updateTeamMode() {
  const form = $("#competition-form");
  if (!form) return;
  const participant = form.elements.team_mode.value === "participant";
  $("#team-selection-rules", form).hidden = !participant;
  const roster = $("#fixed-roster", form);
  roster.hidden = participant;
  roster.disabled = participant;
  const size = form.elements.team_size;
  size.closest(".field").hidden = participant;
  size.disabled = participant;
}
function updateStatPreviews(refreshEquipment = true) {
  const form = $("#competition-form");
  if (!form) return;
  updateTeamMode();
  if (refreshEquipment) updateEquipmentLevels();
  const realistic = $("#member-stat-builds").dataset.mode === "realistic-v1",
    builds = readStatBuilds(form);
  $$("[data-member-build]", form).forEach((section, index) => {
    const build = builds[index],
      level = build.level,
      total = capitalTotal(level);
    const used = realistic
      ? Object.values(build.capital).reduce((a, b) => a + b, 0)
      : null;
    const values = realistic
      ? withComponents(statsForCapital(level, build.capital), build.components)
      : build.stats;
    $(".character-highlights", section).innerHTML = [
      "life",
      "strength",
      "tp",
      "mp",
    ]
      .map(
        (key) =>
          `<span><strong>${fmt(values[key])}</strong>${e(ENTITY_FIELDS.find(([k]) => k === key)[1])}</span>`,
      )
      .join("");
    const node = $(".member-stat-summary", section);
    node.className =
      "member-stat-summary" +
      (realistic && (used > total || level > 301 || level < 1) ? " error" : "");
    node.textContent = realistic
      ? `${fmt(total - used)} capital remaining · ${fmt(used)} / ${fmt(total)} spent`
      : "Published / custom final stats · no capital allocation";
    $(".capital-meter", section).value = used || 0;
    $(".capital-meter", section).max = total;
    const componentSlots = componentIds(build.components).reduce(
      (sum, id) => sum + (S.equipment.components[id]?.slots || 0),
      0,
    );
    $(".equipment-capacity", section).classList.toggle(
      "error",
      componentSlots > 8,
    );
    $(".equipment-capacity", section).textContent =
      `${componentSlots} / 8 component slots · ` +
      (realistic
        ? `${level < 100 ? 2 : level < 200 ? 3 : 4} weapon slots · ${values.ram} chip slots`
        : "Custom loadout · boss and summon-only chips excluded");
    $$("[data-stat-row]", section).forEach((row) => {
      const key = row.dataset.statRow,
        number = $("[data-stat]", row),
        slider = $("[data-stat-slider]", row);
      slider.value = number.value;
      if (!realistic) {
        slider.max = customSliderMax(key, level, number.value);
        slider.value = number.value;
        $(".stat-cost", row).textContent = "Final stat";
        return;
      }
      const choices = statChoices(key, level),
        selected = choices.find((c) => c.cost === build.capital[key]),
        next = choices.find((c) => c.cost > build.capital[key]);
      slider.min =
        choices[0].value + (componentBonuses(build.components)[key] || 0);
      slider.max =
        choices.at(-1).value + (componentBonuses(build.components)[key] || 0);
      number.min = slider.min;
      number.max = slider.max;
      slider.value = number.value;
      const cost =
        next && selected
          ? `Next +${next.value - selected.value}: ${next.cost - selected.cost} capital`
          : "Level maximum";
      $(".stat-cost", row).textContent =
        `${build.capital[key]} capital spent${componentBonuses(build.components)[key] ? ` · components ${componentBonuses(build.components)[key] > 0 ? "+" : ""}${componentBonuses(build.components)[key]}` : ""}`;
      const bubble = $(".help-bubble", row);
      if (bubble)
        bubble.textContent = `${FIELD_HELP["entity_" + key] || ""} ${cost}.`;
    });
  });
}
async function rebuildStatFields() {
  const form = $("#competition-form"),
    oldMode = $("#member-stat-builds").dataset.mode;
  const mode = form.elements.realistic_stats.checked ? "realistic-v1" : "free",
    level = Number(form.elements.entity_level.value);
  const builds = readStatBuilds(form),
    count = Number(form.elements.team_size.value);
  let scenario = {
    team_size: count,
    max_turns: Number(form.elements.max_turns.value),
    stats_mode: mode,
    entity: {
      level,
      weapons: builds[0]?.weapons || [],
      chips: builds[0]?.chips || [],
    },
    member_stats: Array.from({ length: count }, (_, i) => {
      const build = builds[i] || { ...builds[0], name: `Leek ${i + 1}` };
      return {
        ...build,
        ...(mode === oldMode
          ? {}
          : mode === "realistic-v1"
            ? {}
            : {
                stats: withComponents(
                  statsForCapital(build.level || level, build.capital),
                  build.components,
                ),
              }),
      };
    }),
  };
  const message = $("#stats-validation", form);
  if (mode === "realistic-v1" && oldMode === "free") {
    form.inert = true;
    try {
      // Validate the current final values, without substituting a default build.
      scenario.stats_mode = "free";
      const first = scenario.member_stats[0];
      Object.assign(scenario.entity, first.stats, {
        level: first.level,
        weapons: first.weapons,
        chips: first.chips,
      });
      ({ scenario } = await api("/api/stats/realistic", { scenario }, true));
      message.textContent =
        "Validated: capital, component alterations and equipment. All final stats preserved.";
      message.className = "notice";
      message.hidden = false;
    } catch (error) {
      form.elements.realistic_stats.checked = false;
      message.textContent = `Realistic validation failed: ${error.message}. Your final stats and equipment have been kept.`;
      message.className = "notice warn";
      message.hidden = false;
      return;
    } finally {
      form.inert = false;
    }
  } else {
    message.hidden = true;
  }
  if (mode === "free") scenario.member_stats.forEach((m) => delete m.capital);
  else scenario.member_stats.forEach((m) => delete m.stats);
  $("#member-stat-builds").outerHTML = memberBuildsMarkup(scenario);
  updateStatPreviews();
}
function updateBenchmarkSummary() {
  const form=$('#competition-form');if(!form)return;
  const ids=$$('input[name=participant]:checked',form).map(input=>input.value);
  const real=S.choiceModels.some(model=>ids.includes(model.id)&&model.provider!=='mock');
  $('.benchmark-spending',form).hidden=!real;
  const count=$('#competition-selection-count');
  count.textContent=`${countLabel(ids.length,'participant')} selected`;
  const repetitions=form.elements.replicates.value;
  const rounds=form.elements.round_stop.value==='manual'?'until manual stop':form.elements.generations.value?countLabel(Number(form.elements.generations.value),'round'):'— rounds';
  $('#benchmark-summary').textContent=`${benchmarkScenarioName((S.editConfig||S.boot.default_config).scenario)} · ${repetitions?countLabel(Number(repetitions),'repetition'):'— repetitions'} · ${rounds}`;
  const selectedTracks=['control_track','feedback_track'].filter(name=>form.elements[name].checked).map(name=>name==='control_track'?'without feedback':'with feedback').join(' + ');
  $('#editor-learning > summary small').textContent=`${form.elements.competition_type.value==='evolutionary'?'Evolutionary population':selectedTracks||'No improvement track'} · ${countLabel(Number(form.elements.parallel_requests.value)||1,'parallel model request')}`;
  const seeds=form.elements.seeds.value.split(/[\s,;]+/).filter(Boolean).length;
  $('#editor-rules > summary small').textContent=`${form.elements.team_size.value} per team · ${form.elements.max_turns.value} turn limit · ${countLabel(seeds,'combat seed')}`;
  const limits=['max_calls','max_agent_steps','max_test_matches','max_wall_seconds','max_input_tokens','max_output_tokens','max_cost_usd'].filter(name=>form.elements[name]?.value.trim()!=='').length;
  $('#editor-limits > summary small').textContent=`${countLabel(limits,'limit')} configured · calls, tokens, time and spending`;
  for(const button of $$('button[type=submit]',form))button.disabled=!ids.length;
}
document.addEventListener('toggle',event=>{
  const node=event.target;
  if(node.matches?.('details.benchmark-options')) {
    S.benchmarkOpen ||= new Set();
    if(node.open)S.benchmarkOpen.add(node.id);else S.benchmarkOpen.delete(node.id);
  }
},true);
document.addEventListener('input',event=>{
  if(event.target.closest('#competition-form')) {
    if(event.target.name==='workspace_id')S.benchmarkWorkspace=event.target.value;
    const error=$('#competition-error');if(error)error.hidden=true;
    updateBenchmarkSummary();
  }
});
$('#dialog').addEventListener('close',()=>{S.benchmarkAddingParticipant=false;});
document.addEventListener('invalid',event=>{
  if(!event.target.closest('#competition-form'))return;
  for(let parent=event.target.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
},true);
function updateCompetitionSelection() {
  const rows=$$('.competition-model'), search=($('#competition-participant-search')?.value||'').toLowerCase();
  const selectedOnly=$('#competition-selected-only')?.checked;
  for(const row of rows) {
    const selected=$('[name=participant]',row).checked;
    row.hidden=!row.dataset.search.includes(search)||(selectedOnly&&!selected);
    const effort=$('[data-competition-effort]',row);
    if(effort)effort.disabled=!selected;
    const reuse=$('[name=reuse_preparation]',row);
    if(reuse)reuse.disabled=!selected;
  }
  updateBenchmarkSummary();
}
function competitionParticipant(model, saved) {
  const {id,provider}=model,name=participantName(id),identifier=model.model||model.profile;
  const profile=reasoningEffort(provider,model.parameters);
  const overrides=S.editReasoningOverrides||{};
  const explicit=Object.hasOwn(overrides,id);
  const recorded=explicit?overrides[id]??'':saved?.provider===provider?reasoningEffort(provider,saved.parameters):profile;
  const levels=reasoningEffortLevels(provider,model.model||'');
  const options=levels.length?[
    ['profile',`Use profile (${profile||'provider default'})`],['','Provider default'],
    ...[...new Set([...levels,...(recorded?[recorded]:[])])].map(value=>[value,value]),
  ]:[];
  const selected=!explicit&&recorded===profile?'profile':recorded;
  const reusable=S.editReuse?.eligible.includes(id);
  const reuse=saved&&S.editConfig?.reuse_preparations?.models.includes(id);
  return `<div class="choice competition-model" data-search="${e(`${id} ${name} ${provider} ${identifier}`.toLowerCase())}">
    <label class="competition-model-pick"><input type="checkbox" name="participant" value="${e(id)}" ${saved?'checked':''}>
      <span><strong title="${e(id)}">${e(name)}</strong><small>${e(provider)} · ${e(identifier)}</small></span></label>
    ${options.length?`<label class="competition-effort">Reasoning effort
      <select data-competition-effort aria-label="Reasoning effort for ${e(name)}" ${saved?'':'disabled'}>
        ${options.map(([value,label])=>`<option value="${e(value)}" ${value===selected?'selected':''}>${e(label)}</option>`).join('')}
      </select></label>`:''}
    ${reusable?`<label class="check competition-effort"><input type="checkbox" name="reuse_preparation" value="${e(id)}"
      ${reuse?'checked':''} ${saved?'':'disabled'}>Reuse previous preparation</label>`:''}</div>`;
}
function competitionReasoningOverrides(form) {
  return Object.fromEntries($$('.competition-model',form).flatMap(row=>{
    const participant=$('[name=participant]',row),effort=$('[data-competition-effort]',row);
    const reuse=$('[name=reuse_preparation]',row);
    return participant.checked&&!reuse?.checked&&effort&&effort.value!=='profile'?[[participant.value,effort.value||null]]:[];
  }));
}
function competitionReferenceFields(config) {
  const references=new Map((config.evaluation_references||[]).map(model=>[model.id,model]));
  const candidates=new Map(references);
  for(const {spec} of S.boot.participants)if(spec.strategy?.origin?.reference&&!candidates.has(spec.id))candidates.set(spec.id,spec);
  return `<details class="form-section" ${references.size?'open':''}><summary>Automatic reference evaluation${references.size?` (${references.size})`:''}</summary>
    <p class="muted">Selected references play as submissions become available in each round. These fights can be shown in results and are separate from official standings and model feedback.</p>
    ${[...candidates].map(([id,model])=>`<label class="check"><input type="checkbox" name="evaluation_reference" value="${e(id)}"
      ${references.has(id)?'checked':''}><span>${e(participantName(id))}${savedStrategy(model)?`<small class="muted"> · ${e(savedStrategySource(model))}, needs the same game rules</small>`:''}</span></label>`).join('')||'<p>Add one under Participants → Add reference strategy.</p>'}</details>`;
}
function reusableCompetitionModels(detail) {
  const config=detail.metadata.config;
  if(!config||config.evolutionary||config.generations===null||detail.roster?.scenario_changes?.length)return [];
  const settled=new Set(detail.sessions.filter(s=>s.submission&&!s.withdrawn&&!s.in_flight&&
    !(Number(s.money_reserved)>0)&&['submitted','budget_exhausted'].includes(s.status)).map(s=>s.id));
  return config.models.filter(model=>{
    if(model.provider==='mock')return false;
    for(let rep=0;rep<config.replicates;rep++) {
      const id=`${model.id}-r${rep}`;
      if(!settled.has(id))return false;
      for(let generation=1;generation<(config.generations??1);generation++) {
        for(const track of improvementTracks(config))if(!settled.has(`${id}-g${generation}-${track}`))return false;
      }
    }
    return true;
  }).map(model=>model.id);
}
function benchmarkDisclosure(id,title,description,content) {
  const open=S.benchmarkOpen?.has(id);
  return `<details class="benchmark-options" id="${id}" ${open?'open':''}><summary><span><strong>${e(title)}</strong><small>${e(description)}</small></span></summary><div class="benchmark-option-body">${content}</div></details>`;
}
function benchmarkScenarioName(scenario) {
  return scenario.source?'Dream team':scenario.preset==='llm-team'?'AI-built team':scenario.preset==='custom'?'Custom scenario':'Simple duel';
}
function competitionEditor() {
  const c=S.editConfig||structuredClone(S.boot.default_config), b=c.budget_per_session;
  const selected=new Map(c.models.map(model=>[model.id,model]));
  const choices=new Map(selected);
  S.boot.participants.forEach(({spec})=>choices.set(spec.id,spec));
  S.choiceModels=[...choices.values()];
  const real=c.models.some(model=>model.provider!=='mock');
  const tracks=improvementTracks(c).map(track=>track==='feedback'?'with feedback':'without feedback').join(' + ');
  return head(S.editDraft?'Edit benchmark':'New benchmark','Choose participants, set the experiment, then review the launch.',btn('Settings guide','reference','data-document="ui"'))+
    `<form data-form="competition" id="competition-form" class="benchmark-sheet">
      <div id="competition-error" class="notice error" role="alert" tabindex="-1" hidden></div>
      <div class="benchmark-identity">${field('Benchmark name','name',c.name==='New competition'?'New benchmark':c.name,'text',false,'required')}${selectField('Workspace','workspace_id',workspaceOptions(),S.benchmarkWorkspace??(S.editDraft?(S.boot.drafts.find(d=>d.id===S.editDraft)?.workspace_id||''):(S.workspace==='unassigned'?'':S.workspace)))}</div>
      <section class="benchmark-section" id="editor-participants"><div class="benchmark-section-title"><h2>Participants</h2><p>Select the models or fixed strategies to compare.</p></div><div class="benchmark-section-body">
      ${S.editReuse?notice(`Reusing preparations from ${e(S.editReuse.source)}. Changing a participant’s reasoning reruns that participant from Round 1.`):''}
      <div class="competition-roster-toolbar"><input type="search" id="competition-participant-search" placeholder="Find a model or strategy" aria-label="Search competition participants"><label class="check"><input type="checkbox" id="competition-selected-only">Selected only</label></div>
      <div class="competition-model-list" role="group" aria-label="Competition participants">${S.choiceModels.map(model=>competitionParticipant(model,selected.get(model.id))).join('')}</div>
      <div class="benchmark-roster-actions">${btn('Add participant','benchmark-add-participant')}<details><summary>Add from a group</summary>${competitionGroupPicker()}</details></div>
      </div></section>
      <section class="benchmark-section" id="editor-scenario"><div class="benchmark-section-title"><h2>Experiment</h2><p>The same scenario and rules apply to every participant.</p></div><div class="benchmark-section-body">
      <div class="scenario-presets">${btn('<strong>Simple duel</strong><small>One leek · weapons only</small>','preset-simple',`aria-pressed="${!c.scenario.source&&!['llm-team','custom'].includes(c.scenario.preset)}"`)}${btn('<strong>Dream team</strong><small>Saved four-member roster</small>','preset-dream',`aria-pressed="${!!c.scenario.source}"`)}${btn('<strong>AI-built team</strong><small>Each model builds its roster</small>','preset-llm',`aria-pressed="${c.scenario.preset==='llm-team'}"`)}</div>
      <p id="preset-status" class="muted" role="status">${c.scenario.source?'Saved public team. Adjust its rules and roster below.':c.scenario.preset==='llm-team'?'Models choose teams and equipment; validate_team checks the official rules.':c.scenario.preset==='custom'?'Custom rules loaded. Inspect the game rules and roster below.':'Level 300 · one gunner per side · direct-damage weapons.'}</p>
      <div class="form-grid three benchmark-rounds">${field('Repetitions per model','replicates',c.replicates,'number',false,'required min="1" max="20"')}${selectField('Round stopping rule','round_stop',[['fixed','Fixed number of rounds'],['manual','Until manual stop']],c.generations===null?'manual':'fixed')}${field('Number of rounds','generations',c.generations??2,'number',false,c.generations===null?'disabled min="1" step="1"':'required min="1" step="1"')}</div>
      <div class="benchmark-spending" ${real?'':'hidden'}>${field('API spending limit for the experiment ($)','max_total_usd',c.models.every(model=>model.provider==='mock')?'':(c.spending.max_total_usd??''),'number','Applies across all rounds and participants. Blank means no limit.','min="0" step="any" placeholder="No limit"')}</div>
      </div></section>
      <div class="benchmark-advanced"><h2>Advanced settings</h2>
      ${benchmarkDisclosure('editor-learning','Learning & execution',`${c.evolutionary?'Evolutionary population':tracks} · ${countLabel(c.parallel_requests??1,'parallel model request')}`,benchmarkLearningFields(c))}
      ${benchmarkDisclosure('editor-rules','Game rules & roster',`${c.scenario.team_size} per team · ${c.scenario.max_turns} turn limit · ${countLabel(c.seeds.length,'combat seed')}`,benchmarkRuleFields(c))}
      ${benchmarkDisclosure('editor-limits','Preparation limits',`${Object.keys(b).length} limits configured · calls, tokens, time and spending`,benchmarkLimitFields(c))}
      ${benchmarkDisclosure('editor-source','Saved team & import','Team snapshot, reference strategies or a JSON configuration.',benchmarkSourceFields(c))}
      ${benchmarkDisclosure('editor-schedule','Workload details','Calculate the full schedule before reviewing.',`<div id="plan-preview"></div>${btn('Calculate schedule','preview-plan')}`)}
      </div>
      <div class="benchmark-submit competition-savebar"><div><strong id="competition-selection-count" aria-live="polite">${c.models.length} participants selected</strong><small id="benchmark-summary">${e(benchmarkScenarioName(c.scenario))} · ${countLabel(c.replicates,'repetition')} · ${c.generations===null?'until manual stop':countLabel(c.generations,'round')}</small></div><div class="actions"><button type="submit" name="intent" value="save" class="button">Save configuration</button><button type="submit" name="intent" value="review" class="button primary">Review & launch</button></div></div>
    </form>`;
}
function benchmarkLearningFields(c) {
  return `<div class="form-grid">${selectField('Competition type','competition_type',[['standard','Standard improvement'],['evolutionary','Evolutionary population']],c.evolutionary?'evolutionary':'standard')}${field('Parallel model requests','parallel_requests',c.parallel_requests??1,'number','','required min="1" max="20" step="1"')}${requestOrderField(c.request_order)}${field('Simultaneous fights','parallel_fights',c.parallel_fights??2,'number','','required min="1" step="1"')}</div>
    <div id="population-settings" ${c.evolutionary?'':'hidden'}>${field('Replacements per model per round','population_replace',c.evolutionary?.replace??1,'number','At least two repetitions must survive.','min="1" step="1"')}<label class="check"><input type="checkbox" name="population_cross_models" ${c.evolutionary?.cross_models?'checked':''}>Cross models (experimental)</label><p class="muted">The receiving model writes the child. Enabling this shares one selected parent’s code and results across models.</p>${selectField('Parents per replacement','population_parents',[['2','Two parents (crossover)'],['1','One parent (no crossover)']],String(c.evolutionary?.parents??2),'One parent keeps the same selection without crossover, for comparison. It cannot be combined with Cross models.')}</div>${roundOneField(c)}${improvementTrackFields(c)}${learningMetricFields(c.compare_previous_round)}`;
}
// Two benchmarks that start from the same strategies only differ by what happens afterwards.
function roundOneField(c) {
  const source=c.models.map(model=>model.initial_strategies?.[0]).find(Boolean), name=S.boot.runs.find(run=>run.id===source?.origin?.run)?.name;
  const runs=S.boot.runs.filter(run=>run.kind==='experiment'&&!run.comparison&&!run.error);
  return selectField('Round 1 strategies','round_one',[['','Written by each participant'],...(source?[['keep',`Keep the saved ones${name?` (from ${name})`:''}`]]:[]),
    ...runs.map(run=>[run.id,`Copied from ${run.name} · ${date(run.created_at)}`])],S.editRoundOne??(source?'keep':''),
    'Copying them makes both benchmarks start from the same code, and nobody pays for Round 1 again. The other benchmark needs the same game rules, participants and at least as many repetitions.');
}
const roundOneSource = form => {const value=form.elements.round_one.value;return value&&value!=='keep'?value:undefined;};
function benchmarkRuleFields(c) {
  return `<div class="benchmark-rule-fields"><p class="muted">Every distinct pair plays A vs B and B vs A on the same seed. Both sides count toward standings. Use a shared roster or let each LLM build its team.</p><div class="form-grid">${selectField(
   "Team setup",
   "team_mode",
   [
     ["fixed", "Same roster for every participant"],
     ["participant", "Participants choose teams and equipment"],
   ],
   c.scenario.team_selection ? "participant" : "fixed",
 )}${field("Team size", "team_size", c.scenario.team_size, "number", "Exact size in shared mode; maximum size when participants choose.", 'required min="1" max="8"')}${field("Maximum turns", "max_turns", c.scenario.max_turns, "number", "", 'required min="1" max="1000"')}${field("Stalemate draw after", "stall_turns", c.scenario.stall_turns ?? "", "number", "Turns without any life change. Empty: off.", 'min="10" max="1000" placeholder="Off"')}${field("Round 1 combat seeds", "seeds", c.seeds.join(", "), "text", "Comma-separated seeds, for example 101, 202. Every pair plays each seed on both starting sides.", "required")}${field("Round 2+ combat seeds", "final_seeds", (c.final_seeds || []).join(", "), "text", "Reused for every later round. May match Round 1 seeds for the same maps; use different seeds for other maps. Seed 17 is reserved for preparation.")}</div><div id="team-selection-rules" ${c.scenario.team_selection ? "" : "hidden"}><p class="muted">Each LLM freely chooses 1–4 leeks: levels from 1 to 301, names, scripts, capital allocations, weapons, chips, components and alterations. Only official game rules apply. Character stats below are not imposed on its team. Preparation tests use a separate fixed reference team.</p></div><label class="check" style="margin-top:15px"><input type="checkbox" name="include_mirrors" ${c.include_mirrors ? "checked" : ""}>Add self-play diagnostics (A vs an identical A)</label><small class="self-play-help">Same strategy and team on both sides. Useful for inspecting side advantages and runtime behavior; excluded from standings and model feedback. Side-swapped A/B matches are already included above.</small><fieldset id="fixed-roster" style="border:0;padding:0;margin-top:15px" ${c.scenario.team_selection ? "hidden disabled" : ""}><details class="roster-disclosure"><summary><strong>Character builds & equipment</strong><small>${c.scenario.team_size} leek${c.scenario.team_size === 1 ? "" : "s"} · customize stats, weapons, chips & components</small></summary>${statsEditor(c.scenario)}</details></fieldset><details><summary>Custom map</summary><div class="form-grid" style="margin-top:15px"><label class="field full">Custom map (JSON, optional)<textarea name="map" class="mono">${c.scenario.map ? e(pretty(c.scenario.map)) : ""}</textarea><small>Without a custom map, the seed determines the map and starting positions.</small></label></div></details></div>`;
}
function benchmarkLimitFields(c) {
  const b=c.budget_per_session;
  return `<p class="muted">Leave blank to let each model work until submission. Calls, tools, matches, tokens, elapsed time and costs are recorded regardless. Improvement branches use the same optional limits.</p><div class="form-grid">${field("Model calls", "max_calls", b.max_calls ?? "", "number", "Maximum API responses, including responses after tool results. Blank means unlimited.", 'min="1"')}${field("Tool calls", "max_agent_steps", b.max_agent_steps ?? "", "number", "Maximum tool invocations. Blank means unlimited.", 'min="1"')}${field("Preparation matches", "max_test_matches", b.max_test_matches ?? "", "number", "One test runs two matches, one per side. Blank means unlimited.", 'min="0"')}${field("Preparation time (seconds)", "max_wall_seconds", b.max_wall_seconds ?? "", "number", "Blank means no session time limit.", 'min="1"')}${field("Total input tokens", "max_input_tokens", b.max_input_tokens ?? "", "number", "Optional. Blank means no conversation token limit.", 'min="1"')}${field("Total output tokens", "max_output_tokens", b.max_output_tokens ?? "", "number", "Optional. Blank means no conversation token limit.", 'min="1"')}${field("API spending limit per conversation ($)", "max_cost_usd", b.max_cost_usd ?? "", "number", "Blank means no financial limit.", 'min="0" step="any"')}</div><small>Financial limits are checked between calls. Without an output cap, a call can exceed the configured limit.</small>`;
}
function benchmarkSourceFields(c) {
  return `${c.scenario.source ? raw(c.scenario.source, "Public source and frozen snapshot") : ""}<details><summary>Refresh or replace the saved Dream team</summary>${btn("Refetch current top farmer", "preset-dream-refresh")}<p class="muted">Only this button reads the current farmer ranking and fetches four leeks of its first player. The saved preset is reused until an explicit refresh; existing competitions keep their frozen roster.</p><p class="muted">Use scripts/import_dream_team.py on a machine with access to leekwars.com, then paste its snapshot JSON here.</p><textarea id="dream-snapshot" class="mono" aria-label="Public team snapshot JSON" rows="4"></textarea>${btn("Import snapshot", "preset-dream-json")}</details>${competitionReferenceFields(c)}<details class="benchmark-import"><summary>Import a JSON configuration</summary><textarea id="import-config" class="mono" rows="6" aria-label="JSON configuration" placeholder="Paste an experiment manifest"></textarea>${btn('Apply configuration','import-config')}</details>`;
}
function scenarioFields(form, source) {
  const f = new FormData(form), n = (k) => Number(f.get(k));
  let scenario = structuredClone(source);
  scenario.team_size = n("team_size");
  scenario.max_turns = n("max_turns");
  const stall = String(f.get("stall_turns") || "").trim();
  if (stall) scenario.stall_turns = Number(stall); else delete scenario.stall_turns;
  const participantTeams = f.get("team_mode") === "participant";
  if (participantTeams) {
    // Reference opponents are separate from each LLM's independently chosen build.
    scenario = structuredClone(S.boot.participant_scenario);
    scenario.max_turns = n("max_turns");
    if (stall) scenario.stall_turns = Number(stall);
    scenario.team_selection = {
      mode: "participant",
      require_capital: true,
      independent_builds: true,
      max_weapons: 4,
      max_chips: 50,
    };
  } else {
    delete scenario.team_selection;
    if (scenario.preset === "llm-team") scenario.preset = "custom";
  }
  if (!participantTeams) {
    scenario.stats_mode = f.has("realistic_stats")
      ? "realistic-v1"
      : "free";
    scenario.member_stats = readStatBuilds(form);
    scenario.entity.level = scenario.member_stats[0].level;
    Object.assign(
      scenario.entity,
      scenario.stats_mode === "realistic-v1"
        ? withComponents(
            statsForCapital(
              scenario.member_stats[0].level,
              scenario.member_stats[0].capital,
            ),
            scenario.member_stats[0].components,
          )
        : scenario.member_stats[0].stats,
    );
    scenario.entity.weapons = scenario.member_stats[0].weapons;
    scenario.entity.chips = scenario.member_stats[0].chips;
  }
  if (String(f.get("map")).trim()) scenario.map = JSON.parse(f.get("map"));
  else delete scenario.map;
  return scenario;
}
// The form spells out every rule. Rules left as they were keep the exact saved version: saved strategies are tied to it.
function editedScenario(form) {
  const scenario=scenarioFields(form,(S.editConfig||S.boot.default_config).scenario);
  if(!S.savedScenario)return scenario;
  const untouched=document.createElement('form');
  untouched.innerHTML=benchmarkRuleFields({...S.editConfig,scenario:S.savedScenario});
  const sorted=value=>JSON.stringify(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a<b?-1:1)):item);
  return sorted(scenarioFields(untouched,S.savedScenario))===sorted(scenario)?structuredClone(S.savedScenario):scenario;
}
function readCompetition(form) {
  const f = new FormData(form),
    n = (k) => Number(f.get(k)),
    ids = f.getAll("participant"),
    base = structuredClone(S.editConfig || S.boot.default_config),
    models = S.choiceModels.filter(m=>ids.includes(m.id));
  const reused=f.getAll('reuse_preparation').filter(id=>ids.includes(id));
  if(reused.length)base.reuse_preparations={source:S.editReuse.source,models:reused};
  else delete base.reuse_preparations;
  const array = (k) =>
      String(f.get(k) || "")
        .split(/[\s,;]+/)
        .filter(Boolean)
        .map(Number),
    real = models.some(m=>m.provider!=='mock'&&!reused.includes(m.id));
  base.name = f.get("name");
  const kept=new Map(base.models.map(model=>[model.id,model.initial_strategies]));
  S.editRoundOne=f.get('round_one');
  base.models = models.map(({initial_strategies:_,...model})=>S.editRoundOne==='keep'&&kept.get(model.id)?{...model,initial_strategies:kept.get(model.id)}:model);
  const savedReferences=new Map((base.evaluation_references||[]).map(model=>[model.id,model]));
  const evaluationReferences=f.getAll('evaluation_reference').map(id=>savedReferences.get(id)||
    S.boot.participants.find(({spec})=>spec.id===id)?.spec||id);
  if(evaluationReferences.length)base.evaluation_references=evaluationReferences;
  else delete base.evaluation_references;
  base.replicates = n("replicates");
  base.parallel_requests = n("parallel_requests");
  base.request_order = f.get("request_order");
  base.parallel_fights = n("parallel_fights");
  base.compare_previous_round = f.has('compare_previous_round');
  base.generations = f.get("round_stop") === "manual" ? null : n("generations");
  base.schema_version = 2;
  base.improvement_conditions = [f.has("control_track") ? "control" : null, f.has("feedback_track") ? "feedback" : null].filter(Boolean);
  if (f.get("competition_type") === "evolutionary") {
    base.evolutionary = { replace: n("population_replace"), cross_models: f.has("population_cross_models"),
      ...(n("population_parents") === 1 ? { parents: 1 } : {}) };
    base.improvement_conditions = ["feedback"];
  } else delete base.evolutionary;
  base.prompt_language = "en";
  base.seeds = array("seeds");
  base.final_seeds = base.generations !== 1 ? array("final_seeds") : [];
  base.include_mirrors = f.has("include_mirrors");
  base.scenario = editedScenario(form);
  base.budget_per_session = {};
  for (const key of [
    "max_calls",
    "max_agent_steps",
    "max_test_matches",
    "max_wall_seconds",
    ...(real ? ["max_input_tokens", "max_output_tokens"] : []),
  ]) {
    if (String(f.get(key) || "").trim()) base.budget_per_session[key] = n(key);
  }
  if (real && String(f.get("max_cost_usd") || "").trim())
    base.budget_per_session.max_cost_usd = f.get("max_cost_usd");
  // This describes the saved experiment; launching separately requires consent
  // to its exact spending limit and configuration hash in Jobs.launch.
  base.spending = real
    ? { allow_paid_calls: true }
    : { allow_paid_calls: false, max_total_usd: 0 };
  if (real && String(f.get("max_total_usd") || "").trim())
    base.spending.max_total_usd = f.get("max_total_usd");
  return base;
}
function planMarkup(p) {
  const total =
    p.ranked_matches_if_all_submit +
    p.mirrors_if_all_submit +
    (p.g1_contemporary_matches || 0) +
    (p.common_reference_matches || 0);
  return `<div class="info-row"><span>Parallel model requests</span><strong>${p.parallel_requests || 1}</strong></div><div class="info-row"><span>Simultaneous fights</span><strong>${p.parallel_fights || 1}</strong></div><div class="info-row"><span>Conversations</span><strong>${p.sessions == null ? "Until manual stop" : fmt(p.sessions)}</strong></div><div class="info-row"><span>Evaluation matches</span><strong>${p.sessions == null ? "Until manual stop" : fmt(total)}</strong></div>${p.offspring_per_round == null ? "" : `<div class="info-row"><span>New descendants per round (after Round 1)</span><strong>${fmt(p.offspring_per_round)}</strong></div>`}<div class="info-row"><span>Extra fights for learning-progress metrics</span><strong>${p.previous_comparison_matches===null?"Until manual stop":fmt(p.previous_comparison_matches||0)}</strong></div><div class="info-row"><span>Maximum preparation matches</span><strong>${p.max_preparation_matches == null ? "Unlimited" : fmt(p.max_preparation_matches)}</strong></div><div class="info-row"><span>Total API spending limit</span><strong>${p.simulated ? "$0 (mock)" : p.max_cost_usd == null ? "No limit" : money(p.max_cost_usd)}</strong></div><p class="muted" style="font-size:10px;margin-top:12px">Schedule assuming every participant submits a strategy. ${p.simulated ? "Mock run with no API calls." : "Reservations estimate cost; they do not confirm provider billing."}</p>`;
}
function fightPurposeGuide() {
  return `<dl class="fight-purpose-guide"><div><dt>Ranked tournament</dt><dd><strong>Current vs current</strong><span>Example: R5 vs R5. Used for standings.</span></dd></div><div><dt>Fixed-baseline evaluation</dt><dd><strong>Current vs frozen Round 1</strong><span>Example: R5 vs R1, plus fixed scripts. Collected in multi-round runs to measure progress against unchanged opponents; unscored.</span></dd></div><div><dt>Previous-round comparison</dt><dd><strong>Current vs previous</strong><span>Example: R5 vs R4. Optional engine work for step-by-step progress metrics; unscored.</span></dd></div></dl>`;
}
function improvementTracks(config) {
  return config?.improvement_conditions || ["control", "feedback"];
}
function improvementTrackFields(config) {
  const conditions = improvementTracks(config);
  return `<fieldset id="improvement-tracks" ${config.evolutionary ? "hidden disabled" : ""}>
    <legend>Improvement tracks · Round 2 onward</legend>
    <label class="check"><input type="checkbox" name="feedback_track" ${conditions.includes("feedback") ? "checked" : ""}><span>With feedback</span></label>
    <label class="check"><input type="checkbox" name="control_track" ${conditions.includes("control") ? "checked" : ""}><span>Without feedback</span></label>
    <small>Choose either track or both. Round 1 is shared; later rounds continue each selected track separately. For Round 1 only, set the number of rounds to 1.</small>
    </fieldset>`;
}
function improvementTrackLabel(config) {
  if (config.generations === 1) return "Initial round only";
  const labels = improvementTracks(config).map(track => track === "control" ? "Without feedback" : "With feedback");
  return labels.join(" + ");
}
function learningMetricFields(enabled) {
  return `<fieldset class="metric-collection"><legend>Progression data collection</legend>${fightPurposeGuide()}<label class="check"><input type="checkbox" name="compare_previous_round" ${enabled?'checked':''}>Also collect current-vs-previous comparisons at every round</label><small>Runs throughout unlimited competitions too. R2 vs R1 already exists in the fixed baseline, so it is reused; R3 vs R2, R4 vs R3 and every later comparison add engine fights. No extra model calls, standings points or model feedback.</small></fieldset>`;
}

function requestOrderField(value='models') {
  return selectField('Request scheduling preference','request_order',[
    ['models','Different models first'],['repetitions','Repetitions of one model first']],value,
    'Order preference only: free slots can run several conversations of the same model. On a local server, finish all conversations of the loaded model before switching models.');
}

// Stalemate rule in force for a round (generation index), after audited changes.
function stallTurnsFor(d,generation) {
  let value=d.metadata.config?.scenario?.stall_turns??null;
  for(const change of [...(d.roster?.scenario_changes||[])].sort((a,b)=>a.from_generation-b.from_generation))
    if(generation>=change.from_generation&&'stall_turns' in change)value=change.stall_turns;
  return value;
}
function nextRound(d) {return Math.max(-1,...d.sessions.map(session=>Number(session.generation||0)))+1;}
function stallRuleField(d) {
  const next=nextRound(d),value=stallTurnsFor(d,next);
  const history=(d.roster?.scenario_changes||[]).filter(change=>'stall_turns' in change)
    .map(change=>`From Round ${change.from_generation+1}: ${change.stall_turns?`draw after ${fmt(change.stall_turns)} turns without life change`:'off'}`);
  return `<fieldset class="rule-change"><legend>Stalemate rule</legend>${field(`Draw after N turns without life change, from Round ${next+1}`,'stall_turns',value??'','number',`Applies to Round ${next+1} and later: tournament, evaluations, preparation tests and briefings. Earlier rounds keep their rules, so their fights stay verifiable. Empty: off.`,'min="10" max="1000" placeholder="Off"')}<small class="muted">Original rule: ${d.metadata.config?.scenario?.stall_turns?`draw after ${fmt(d.metadata.config.scenario.stall_turns)} turns`:'play until the turn limit'}.${history.length?' Recorded changes: '+e(history.join(' · '))+'.':''}</small></fieldset>`;
}
function runMetricCollectionDialog() {
  const d=S.detail,config=d.metadata.config;
  if(!config)return;
  if(activeJobs().some(job=>job.run===S.run)) {
    openDialog('Execution & metrics',config.name,'<p>Fight workers can be adjusted while this competition runs. Other participant and metric settings require stopping it.</p>'+btn('Adjust fight workers','live-fight-workers')+btn('Close','close-dialog'));return;
  }
  const enabled=d.roster?.compare_previous_round??config.compare_previous_round??false;
  openDialog('Execution & metrics',config.name,`<form data-form="run-metrics">${field("Parallel model requests","parallel_requests",d.roster?.parallel_requests??config.parallel_requests??1,"number","Maximum requests in flight. Lower this when a provider is overloaded; saved work is retained.",'required min="1" max="20"')}${requestOrderField(d.roster?.request_order??config.request_order)}${field("Automatic retries per request","max_retries",d.roster?.max_retries??config.models?.[0]?.max_retries??0,"number","Applies to every participant of this competition, overriding each participant's own setting. Retries only rate limits and malformed tool calls (e.g. Ollama XML errors); 0 to 3.",'required min="0" max="3" step="1"')}${field("Simultaneous fights","parallel_fights",d.execution_control?.parallel_fights??d.roster?.parallel_fights??config.parallel_fights??1,"number","Maximum concurrent engine workers. Each worker allows 512 MB of Java heap plus overhead.",'required min="1" step="1"')}${learningMetricFields(enabled)}${stallRuleField(d)}<p>Save, then resume to generate missing comparisons from frozen submissions. Disabling collection keeps existing results.</p><div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button primary">Save settings</button></div></form>`);
}
async function runParticipantsDialog() {
  await refreshBoot();
  S.detail = await api('/api/run', {run:S.run});
  const config=S.detail.metadata.config;
  if(!config || S.detail.archived) throw new Error('This competition is read-only');
  const active=activeJobs().some(job=>job.run===S.run);
  if(active) {
    openDialog('Edit participants',config.name, '<p>Stop this competition before changing participants. Saved conversations, files and fights are retained. Reopen this dialog after it stops.</p>'+btn('Close','close-dialog'));
    return;
  }
  const known=new Set(config.models.map(model=>model.id));
  const withdrawn=new Set(S.detail.roster?.withdrawn || []);
  const profiles=[...config.models,...S.boot.participants.map(row=>row.spec).filter(model=>!known.has(model.id))];
  const frozen=S.detail.roster?.frozen_tracks || {};
  const submitted=new Set(S.detail.sessions.filter(session=>session.submission).map(session=>session.model));
  const rows=profiles.map(model=>`<section data-run-profile="${e(model.id.toLowerCase())}"><label class="check"><input type="checkbox" name="participant" value="${e(model.id)}" ${known.has(model.id)&&!withdrawn.has(model.id)?'checked':''}><span><strong>${e(model.id)}</strong><small>${e(model.model||model.profile)} · ${known.has(model.id)?(withdrawn.has(model.id)?'Withdrawn':'In competition'):'New participant'}</small></span></label>${submitted.has(model.id) ? `<details class="quiet-details"><summary>Freeze preparation</summary><div class="actions">${[['control','No feedback'],['feedback','With feedback']].filter(([track])=>improvementTracks(config).includes(track)).map(([track,label])=>`<label class="check"><input type="checkbox" name="freeze-${track}" value="${e(model.id)}" ${(frozen[model.id]||[]).includes(track)?'checked':''}>${label}</label>`).join('')}</div></details>` : ''}</section>`).join('');
  openDialog('Edit participants',config.name,
    `<form data-form="run-participants"><p>Uncheck a participant to withdraw it. Its history and completed fights stay; it no longer blocks later rounds. Check it again to reactivate it.</p><p>New participants prepare missing rounds with the saved scenario and budgets. Existing submissions stay frozen. New fights can extend earlier rounds; feedback already sent is kept unchanged.</p><details class="quiet-details"><summary>What freezing does</summary><p>A frozen track keeps fighting with its previous submitted strategy, without new model calls. Current unsubmitted edits are kept on disk but not used. Uncheck the freeze option to enable future preparation again. Every reused version is recorded.</p></details><label class="field">Find participant<input type="search" id="run-participant-search"></label><div class="run-participant-list">${rows}</div><div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button primary">Save participants</button></div></form>`);
}
function referenceEvaluationDialog() {
  const detail = S.detail;
  const policy = detail.reference_evaluation || {};
  const profiles = S.boot.participants.map(row=>row.spec).filter(model=>model.strategy?.origin?.reference);
  const rounds = [...new Set(detail.sessions.filter(session=>!session.withdrawn&&session.submission&&session.validity!=='invalid')
    .map(session=>session.generation||0))].sort((a,b)=>a-b);
  // References already used here stay available after they leave the saved profiles.
  const used = (policy.opponents||[]).filter(row=>!profiles.some(model=>model.id===row.label));
  const problem = model => savedStrategy(model)&&model.strategy.scenario_sha256!==policy.scenario_sha256?'Made for other game rules or another team':'';
  const checks = (name, rows, checked) => rows.map(([value,label,note,disabled])=>`<label class="check"><input type="checkbox" name="${name}" value="${e(value)}" ${checked.includes(value)&&!disabled?'checked':''} ${disabled?'disabled':''}><span>${e(label)}${note?`<small class="muted"> · ${e(note)}</small>`:''}</span></label>`).join('');
  const official = checks('excluded',(policy.official||[]).map(id=>[id,participantName(id)]),policy.excluded||[]);
  const opponents = checks('reference',[...profiles.map(model=>[model.id,participantName(model.id),problem(model)||(savedStrategy(model)?savedStrategySource(model):''),!!problem(model)]),
    ...used.map(row=>[row.label,participantName(row.label),'No longer in your reference strategies'])],policy.selected||[]);
  const chosenRounds = checks('round',rounds.map(round=>[round,`Round ${round+1}`]),policy.rounds||rounds);
  if (activeJobs().some(job=>job.run===S.run)) {
    openDialog('Reference strategies',detail.metadata.config.name,'<p>Stop the competition or wait for it to finish before changing reference settings.</p>'+btn('Close','close-dialog'));
    return;
  }
  openDialog('Reference strategies',detail.metadata.config.name,`<form data-form="reference-evaluation">
    ${official?`<fieldset><legend>Exclude official references from results</legend><p>All fights involving a checked reference are excluded for both sides. Completed fights stay in Matches.</p>${official}</fieldset>`:''}
    <fieldset><legend>Enable evaluation opponents</legend><p>References fight all active submitted strategies and each other on the tournament seeds. These fights do not use model APIs or affect official standings or feedback. Uncheck a reference to hide its evaluation results.</p>
    ${opponents||'<p>Add a reference in Participants → Add reference strategy.</p>'}</fieldset>
    <label class="check"><input type="checkbox" name="automatic" ${policy.automatic?'checked':''}>Automatically evaluate new submissions</label>
    <fieldset><legend>Rounds for manual evaluation</legend>${chosenRounds||'<p>No submitted model strategies yet.</p>'}</fieldset>
    <div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button">Save settings</button>
    <button type="submit" name="evaluate" value="yes" class="button primary" ${!(profiles.some(model=>!problem(model))||used.length)||!rounds.length?'disabled':''}>Save & run evaluation</button></div></form>`);
}
function resumeRecoveryMarkup(detail) {
  const failed=detail.sessions.filter(s=>!s.withdrawn && !s.planned_frozen && ["provider_unavailable","generation_failed","no_submission"].includes(s.status));
  return failed.length ? `<section class="form-section"><h3>Conversation recovery</h3>${failed.map(s=>`<div class="info-row"><span>${e(s.model)} · ${e(sessionLabel(s))}${s.failure?.message ? `<small>${e(s.failure.message)}</small>` : ""}</span><strong>${s.retry_allowed ? (s.context_recovery_required ? "Will retry with a fresh context" : "Will retry") : "Blocked"}${!s.retry_allowed ? `<small>${e(s.retry_reason)}</small>` : ""}</strong></div>`).join("")}<p>Resuming sends another request. A provider that is still unavailable may reject it again.</p></section>` : "";
}
function billingRecoveryDialog(detail=S.detail, selected=null) {
  const live=activeJobs().some(job=>job.run===S.run);
  const blocked=detail.sessions.filter(s=>!s.withdrawn&&s.reconciliation_required&&(!live||s.status==='needs_reconciliation'));
  const retryable=detail.sessions.filter(s=>!s.withdrawn&&s.status==='provider_unavailable'&&s.retry_allowed);
  const title=blocked.length?'Review provider billing':'Retry provider conversations';
  openDialog(title,detail.metadata.config.name,`<form data-form="reconcile-batch">
    ${blocked.length?`<p>Enter the additional amount verified with the provider for each request. Use $0 for a confirmed uncharged request. Leave an amount blank to keep that conversation on hold.</p>
      <div class="run-participant-list">${blocked.map(s=>`<label class="field"><strong>${e(participantName(s.model))} · ${e(sessionLabel(s))}</strong>
        ${s.failure?.message?`<small>${e(s.failure.message)}</small>`:''}
        <input type="number" min="0" step="any" data-billing-session="${e(s.id)}" placeholder="Additional cost (USD)"></label>`).join('')}</div>
      ${btn('Fill blank amounts with $0','billing-fill-zero','type="button"')}
      <label class="field">Optional note<input name="note" maxlength="12000"></label>`:''}
    ${retryable.length?`<p>${retryable.length} provider conversation${retryable.length===1?' can':'s can'} be retried.</p>`:''}
    <div class="form-footer">${btn('Cancel','close-dialog','type="button"')}
       ${blocked.length?`<button type="submit" name="action" value="record" class="button">Record amounts</button>`:''}
       <button type="submit" name="action" value="retry" class="button primary">${blocked.length?(live?'Record & retry':'Record & resume'):(live?'Retry provider requests':'Retry & resume')}</button>
    </div><small>Retrying authorizes new API requests under the competition’s saved spending limit.</small></form>`);
  if(selected)$$('#dialog [data-billing-session]').find(input=>input.dataset.billingSession===selected)?.focus();
}
function benchmarkLaunchReview(config,plan) {
  const scenario=benchmarkScenarioName(config.scenario);
  const modelRows=config.models.filter(model=>!plan.active_models||plan.active_models.includes(model.id));
  const total=plan.ranked_matches_if_all_submit+plan.mirrors_if_all_submit+(plan.g1_contemporary_matches||0)+(plan.common_reference_matches||0);
  const limit=config.spending.max_total_usd;
  return `<form data-form="launch" class="benchmark-launch">
    <dl class="benchmark-launch-facts"><div><dt>Participants</dt><dd>${modelRows.length}</dd></div><div><dt>Scenario</dt><dd>${e(scenario)}</dd></div><div><dt>Repetitions / model</dt><dd>${config.replicates}</dd></div><div><dt>Rounds</dt><dd>${config.generations??'Until manual stop'}</dd></div><div><dt>Conversations</dt><dd>${plan.sessions==null?'Until manual stop':fmt(plan.sessions)}</dd></div><div><dt>Evaluation fights</dt><dd>${plan.sessions==null?'Until manual stop':fmt(total)}</dd></div><div><dt>API spending limit</dt><dd>${plan.simulated?'$0 · built-in strategies':limit==null?'No limit':money(limit)}</dd></div></dl>
    <div class="benchmark-launch-models">${modelRows.map(model=>`<div><strong>${e(participantName(model.id))}</strong><span>${e(model.model||model.profile)}${model.parameters?.cli_tools===true?' · CLI tools allowed':''}</span></div>`).join('')}</div>
    ${plan.reused_models?.length?notice(`Reused preparations: ${plan.reused_models.map(e).join(', ')}. Only new requests count toward the spending limit.`):''}
    ${plan.simulated?'<p class="benchmark-charge-note">Mock participants, real matches. No LLM calls or API charges.</p>':plan.paid_calls?'<p class="benchmark-charge-note">Uses your configured API or subscription account. Calculated costs are estimates; subscription overages may incur charges.</p>':''}
    <details class="benchmark-launch-details"><summary>Schedule & connection details</summary>${planMarkup(plan)}${modelRows.filter(model=>model.provider!=='mock').map(model=>`<div class="info-row"><span>${e(model.id)}</span><span>${e(PROVIDER_NAMES[model.provider]||model.provider)}${model.api_key_env?` · Key: ${e(model.api_key_env)}`:''}${model.endpoint?`<small>${e(model.endpoint)}</small>`:''}<small>Reasoning: ${e(reasoningLabel(model.parameters))} · Seed: ${model.parameters?.seed??(model.provider==='anthropic'?'not available':'not set')}</small></span></div>`).join('')}</details>
    ${plan.paid_calls?`<label class="check benchmark-launch-consent"><input type="checkbox" name="confirm_paid" required>I authorize model calls (API or subscription) ${limit==null?'without an arena spending limit':'with a total spending limit of '+money(limit)}.</label>`:''}
    <div class="form-footer">${S.view==='editor'?btn('Back to settings','close-dialog'):btn('Edit settings','edit-draft',`data-id="${e(S.launch.draftId)}"`)}<button type="submit" class="button primary">Start benchmark</button></div>
  </form>`;
}
async function launchDialog(draftId = null, runId = null) {
  if (runId) {
    S.detail = await api("/api/run", {run:runId});
    const blocked = S.detail.sessions.filter(s => !s.withdrawn && s.reconciliation_required);
    if (blocked.length||S.detail.sessions.some(s=>!s.withdrawn&&s.status==='provider_unavailable'&&s.retry_allowed)) {
      billingRecoveryDialog();
      return;
    }
  }
  if (draftId) await refreshBoot();
  const draft=draftId?S.boot.drafts.find(d=>d.id===draftId):null;
  let config = draft ? draft.config : S.detail.metadata.config;
  const p = await api("/api/plan", { config, reasoning_overrides:draft?.reasoning_overrides, frozen: !!runId, run:runId }, true);
  config = p.config;
  S.launch = { draftId, runId, config, expectedHash: p.config_sha256 };
  openDialog(
    runId ? "Resume competition" : "Review benchmark",
    config.name,
    runId ? `<form data-form="launch">${runId ? notice("Retryable conversations will continue from their checkpoints. Saved strategies and completed matches are retained.") : ""}${runId ? resumeRecoveryMarkup(S.detail) : ""}${planMarkup(p)}${p.reused_models?.length?notice(`Reused: ${p.reused_models.join(", ")}. Their original resource metrics are included in results. Only new requests count toward the API spending limit.${p.fresh_api_models?.length?` Fresh API preparations: ${p.fresh_api_models.join(", ")}.`:""}`):""}${p.simulated ? notice("Mock participants, real matches. No LLM calls or API charges.") : p.paid_calls ? notice("Calls use configured API keys or subscription accounts. Subscription pricing assumes included quota; account overage settings may incur additional charges. Calculated costs are not confirmed provider bills.", "warn"):""}<div>${config.models.filter(m=>!p.active_models||p.active_models.includes(m.id)).map((m) => `<div class="info-row"><span>${e(m.id)}${SUBSCRIPTION_PROVIDERS.includes(m.provider) ? `<small>Local ${e(PROVIDER_NAMES[m.provider])} account</small>` : m.provider !== "mock" ? `<small>${e(m.endpoint || (m.provider === "anthropic" ? "https://api.anthropic.com/v1/messages" : m.provider === "gemini" ? "https://generativelanguage.googleapis.com/v1beta" : "https://api.openai.com/v1/chat/completions"))}<br>Key: ${e(m.api_key_env)}</small>` : ""}</span><strong>${e(m.model || m.profile)}${m.provider !== "mock" ? `<small>Reasoning: ${e(reasoningLabel(m.parameters))}<br>Seed: ${m.parameters?.seed ?? (m.provider === "anthropic" ? "not available" : "not set")}${m.parameters?.cli_tools === true ? "<br>CLI tools: allowed" : ""}</small>` : ""}</strong></div>`).join("")}</div>${p.paid_calls ? `<label class="check" style="margin-top:20px"><input type="checkbox" name="confirm_paid" required>I authorize model calls (API or subscription) ${config.spending.max_total_usd == null ? "without an arena spending limit" : "with a configured total spending limit of " + money(config.spending.max_total_usd)}.</label>` : ""}<div class="form-footer">${btn("Cancel", "close-dialog")}<button type="submit" class="button primary">${runId ? "Resume" : "Start competition"}</button></div></form>`: benchmarkLaunchReview(config,p),
  );
}
function retryButton(session) {
  if (!session || S.detail.archived) return '';
  const changeReasoning=session.retry_allowed&&!session.finalize_allowed&&session.reported_reasoning_efforts?.length;
  const manual=session.submission?'':btn(session.conversation_paused?'Conversation paused':'Pause conversation','pause-conversation',`data-session="${e(session.id)}" ${session.conversation_paused?'disabled':''}`)+btn(changeReasoning?'Change reasoning & resume':'Resume / send message','resume-conversation',`data-session="${e(session.id)}"`);
  const retryControl=manual+(session.submission?'':btn(session.automatic_retries_paused?'Enable automatic retries':'Pause automatic retries','toggle-automatic-retries',`data-session="${e(session.id)}" data-paused="${session.automatic_retries_paused?'false':'true'}"`));
  if (session.reconciliation_required && !activeJobs().some(j=>j.run===S.run))
    return retryControl+btn('Resolve billing','reconcile-session',`data-session="${e(session.id)}"`);
  if(session.finalize_allowed)return retryControl+btn('Finalize saved files','recover-conversation',`data-session="${e(session.id)}"`);
  if (!session.retry_allowed) return retryControl;
  return `${retryControl}${session.automatic_retries_paused?'<small>Automatic retries paused; manual continuation remains available.</small>':''}${session.automatic_retry_at?`<small>Automatic retry at ${new Date(session.automatic_retry_at*1000).toLocaleTimeString()}</small>`:''}${changeReasoning?'':btn('Continue now','recover-conversation',`data-session="${e(session.id)}"`)}${btn('Restart preparation','restart-conversation',`data-session="${e(session.id)}"`)}`;
}
function resumeConversationDialog(sid) {
  const session=S.detail.sessions.find(s=>s.id===sid);
  const efforts=session?.retry_allowed&&!session.finalize_allowed?session.reported_reasoning_efforts:[];
  const reasoning=efforts?.length?`<label>Reasoning effort<select name="reasoning_effort" required><option value="" disabled selected>Select a level</option>${efforts.map(level=>`<option value="${e(level)}">${e(level)}</option>`).join('')}<option value="provider-default">Provider default</option></select></label><small>The provider rejected the previous level. This change applies to this conversation.</small>`:'';
  openDialog('Resume conversation',strategyName(sid),`<form data-form="resume-conversation" data-session="${e(sid)}">${reasoning}<label>Optional continuation message<textarea name="message" maxlength="12000" placeholder="Continue from your saved files, use the tools, and submit your strategy."></textarea></label><p>Continues the same history and workspace within the remaining budgets. An active request finishes before the message is sent. Use Pause first to interrupt a stalled request.</p><div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button primary">Resume</button></div></form>`);
}
async function retryDialog(sid) {
  const session = S.detail.sessions.find((s) => s.id === sid),
    config = S.detail.metadata.config;
  if (!session?.retry_allowed)
    throw new Error(session?.retry_reason || "Conversation cannot be retried");
  const model = config.models.find((m) => m.id === session.model),
    paid = model.provider !== "mock";
  const reviewed = await api("/api/plan", { config, frozen: true, run:S.run }, true);
  S.launch = {
    draftId: null,
    runId: S.run,
    config,
    retrySession: sid,
    expectedHash: reviewed.config_sha256,
  };
  openDialog(
    "Retry conversation",
    strategyName(sid),
    `<form data-form="launch">${session.context_recovery_required ? notice("Context window exceeded. Retry starts a fresh request context with the original instructions and access to your saved files. Earlier exchanges remain visible here; usage and budgets are preserved.") : ""}<p>Continue this conversation from its saved files and history. Other models' submissions and completed matches are kept.</p><p>Usage counters and configured limits are preserved. If this recovers an initial strategy, its previously unavailable improvement branches can also run.</p><p>This competition keeps its saved settings. Editing a reusable participant does not change a retry. An effort change below is recorded for this conversation and inherited by its future improvement branches.</p>${reasoningField(model.provider, {...model.parameters, ...session.provider_parameter_overrides}, model.model || "")}<div class="info-row"><span>Model</span><strong>${e(model.id)} · ${e(model.model || model.profile)}</strong></div><div class="info-row"><span>Previous usage</span><strong>${session.completed_calls ?? session.calls} completed model calls · ${session.steps} tool calls</strong></div>${paid ? `<label class="check"><input type="checkbox" name="confirm_paid" required>I authorize API calls for this model${config.spending.max_total_usd == null ? " without an arena spending limit" : " within the existing competition limit of " + money(config.spending.max_total_usd)}.</label>` : ""}<div class="form-footer">${btn("Cancel", "close-dialog")}<button type="submit" class="button primary">Retry conversation</button></div></form>`,
  );
}
const TABS = [
  ["summary", "Summary"],
  ["activity", "Activity"],
  ["conversation", "Conversations"],
  ["code", "Code & versions"],
  ["matches", "Matches"],
  ["faults", "Errors"],
  ["files", "Files"],
  ["events", "Journal"],
  ["config", "Configuration"],
];
const RUN_APPEARANCES = [
  {id:'mineral', name:'Ink & copper', description:'Blue ink, warm paper and copper actions.'},
  {id:'forest', name:'Forest & chalk', description:'Deep green, chalk surfaces and sage selections.'},
  {id:'graphite', name:'Graphite & iris', description:'Graphite, cool paper and iris accents.'},
];
function runAppearance() {
  const saved=localStorage.getItem('arena-run-palette');
  return RUN_APPEARANCES.some(item=>item.id===saved)?saved:'mineral';
}
function runAppearanceDialog() {
  openDialog('Interface appearance','Preview a palette. Model colors and win / loss colors stay unchanged.',
    `<div class="run-appearance-options" role="group" aria-label="Benchmark palettes">${RUN_APPEARANCES.map(item=>`<button type="button" class="run-appearance-option" data-action="run-appearance" data-palette="${item.id}" aria-pressed="${runAppearance()===item.id}"><span class="palette-sample" data-palette="${item.id}" aria-hidden="true"><i></i><i></i><i></i></span><strong>${item.name}</strong><small>${item.description}</small><span class="palette-selection">${runAppearance()===item.id?'Selected':'Use palette'}</span></button>`).join('')}</div><div class="form-footer">${btn('Done','close-dialog')}</div>`);
}
function runScope() {
  S.runScopes ||= {};
  return S.runScopes[S.run] ||= {model:'',round:'',track:'',replicate:''};
}
function scopeActive() {return Object.values(runScope()).some(Boolean);}
function scopeAccept(item) {
  const scope=runScope();
  return (!scope.model||item.model===scope.model)&&(!scope.round||Number(item.generation||0)+1===Number(scope.round))&&
    (!scope.track||(item.condition||'initial')===scope.track)&&(!scope.replicate||Number(item.replicate||0)+1===Number(scope.replicate));
}
function scopeSessions(d=S.detail) {return d.sessions.filter(scopeAccept);}
function scopeURL() {return Object.fromEntries(Object.entries(runScope()).filter(([,value])=>value).map(([key,value])=>['filter_'+key,value]));}
function scopeEventArgs() {const scope=runScope();return {scope_round:scope.round||undefined,scope_track:scope.track||undefined,scope_replicate:scope.replicate||undefined};}
function runFilters(d) {
  const scope=runScope(),rounds=[...new Set(d.sessions.map(row=>Number(row.generation||0)+1))].sort((a,b)=>a-b);
  const repetitions=Math.max(1,d.metadata.config?.replicates||0,...d.sessions.map(row=>Number(row.replicate||0)+1));
  const showReferences=(S.tab==='summary' && overviewSettings().source==='references') ||
    (S.tab==='matches' && ['references','reference_strategies','evaluation','all'].includes(S.matchFilters?.kind));
  const models=runModels(d).map(model=>[model.id,savedParticipantName(model.id)||model.id]);
  for(const reference of d.reference_evaluation?.opponents||[]) {
    if(showReferences||scope.model===reference.id) models.push([reference.id,`${participantName(reference.id)} · evaluation`]);
  }
  const control=(label,key,options)=>`<label>${label}<select data-run-filter="${key}" aria-label="Competition ${label.toLowerCase()}">${options.map(([value,text])=>`<option value="${e(value)}" ${scope[key]===String(value)?'selected':''}>${e(text)}</option>`).join('')}</select></label>`;
  const extra=[scope.track?text(scope.track):'',scope.replicate?'Repetition '+scope.replicate:''].filter(Boolean).join(' · ');
  return `<section id="run-filters" class="run-filters" aria-label="Competition filters">${control('Model','model',[['','All models'],...models])}${control('Round','round',[['','All rounds'],...(rounds.length?rounds:[1]).map(round=>[String(round),'Round '+round])])}<details class="run-more-filters" id="run-filter-more"><summary class="button">${extra?e(extra):'More filters'}</summary><div>${control('Track','track',[['','All tracks'],['initial','Initial'],['control','No feedback'],['feedback','With feedback']])}${control('Repetition','replicate',[['','All repetitions'],...Array.from({length:repetitions},(_,i)=>[String(i+1),'Repetition '+(i+1)])])}<small>Shared across results, conversations, code, matches and journal.</small></div></details>${scopeActive()?btn('Reset','reset-run-filters'):''}${S.tab==='activity'||S.tab==='config'?'<small>Competition totals; exploration filters are kept.</small>':''}</section>`;
}
function competitionRecovery(d) {
  const active=activeJobs().some(job=>job.run===S.run);
  const problems = d.sessions.filter(s=>conversationNeedsAttention(s,active));
  const recovery = problems.length ? `<details class="recovery-panel" data-recovery-run="${e(S.run)}" ${S.tab==='activity'||S.recoveryOpen?.[S.run] ? "open" : ""}><summary><span class="recovery-count">${problems.length}</span><strong>Conversations need attention</strong><span>Review & recover</span></summary><div>${problems.map(s=>`<div class="recovery-row"><div><strong>${e(s.model)}</strong><small>${e(sessionLabel(s))}</small>${s.failure?.message ? `<small class="provider-error">${e(s.failure.message)}</small>` : `<small>${e(text(s.status))}</small>`}${!s.retry_allowed && !s.reconciliation_required && !active ? `<small>${e(s.retry_reason || "Retry unavailable")}</small>` : ""}</div><div class="actions">${btn("Open conversation","session-conversation",`data-session="${e(s.id)}"`)}${retryButton(s)}</div></div>`).join("")}</div></details>` : "";
  return recovery;
}
function engineSummary() {
  const engine=S.boot.engine||{},lock=engine.identity?.lock||{};
  return `<section class="panel engine-summary"><div class="panel-head"><h2>Game engine</h2>${btn('Recheck engine','refresh')}</div><p>${engine.ready?badge('Ready','green'):badge('Check failed','orange')} ${engine.ready?`Leek Wars generator <span class="mono">${e(String(lock.commit||'').slice(0,10))}</span> · LeekScript ${e(lock.language_version??'')} · Java ${e(lock.java_major??'')}`:e(engine.error||'')}</p></section>`;
}
// Compaction only converts fights recorded before the SQLite store existed,
// so the action appears only for competitions that still have such folders.
function storageMenuItem(d) {
  if(d.archived||!d.metadata.config)return '';
  if(S.storageStatus?.run!==S.run) {
    const run=S.run;
    runResource('/api/storage',{run}).then(value=>{
      S.storageStatus={run,value};
      if(value.needs_compaction&&run===S.run){const menu=$('.action-menu > div');if(menu&&!menu.querySelector('[data-action="compact-storage"]'))menu.insertAdjacentHTML('beforeend',storageMenuItem(S.detail));}
    }).catch(()=>{});
    return '';
  }
  return S.storageStatus.value.needs_compaction?btn('Compact older fight storage','compact-storage',activeJobs().some(job=>job.run===S.run)?'disabled title="Stop the competition first"':''):'';
}
function activityPage(d) {
  return '<div id="activity-page">'+competitionActivity()+competitionRecovery(d)+engineSummary()+
    (d.roster?`<details class="panel"><summary>Participant changes · revision ${d.roster.revision}</summary><p>${d.roster.active.length} active · ${d.roster.withdrawn.length} withdrawn</p>${btn('Edit participants','edit-run-participants')}</details>`:'')+'</div>';
}
function runHeader(d) {
  syncLiveMode();
  S.renderedJobState = S.boot.jobs.find((j) => j.run === S.run)?.status;
  const config = d.metadata.config || d.metadata.manifest,
    job = S.boot.jobs.find((j) => j.run === S.run),
    active = job && ["running", "stopping"].includes(job.status),
    experiment = !!d.metadata.config;
  return `<div class="run-heading">${d.comparison?`<a class="back-link" href="#${e(query({view:'group',id:d.comparison}))}">Back to the comparison</a>`:'<a class="back-link" href="#view=competitions">Back to benchmarks</a>'}` + head(config.name, [config.scenario?benchmarkScenarioName(config.scenario):'',config.models?countLabel(config.models.length,'participant'):'',config.replicates?countLabel(config.replicates,'repetition')+' / model':'',config.generations===null?'Until manual stop':config.generations?countLabel(config.generations,'round'):''].filter(Boolean).join(' · '), `${active ? btn(job.comparison ? "Stop all attempts" : "Stop", "stop-job", `data-id="${e(job.id)}"`) : experiment && !d.archived && !d.goal?.finished ? btn("Resume", "resume", "", true) : ""}<details class="action-menu"><summary class="button">More <svg class="menu-chevron" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></summary><div>${experiment && !d.archived ? btn("Edit participants","edit-run-participants")+btn("Reference strategies","run-reference-strategies")+btn("Execution & metrics","run-metric-collection")+btn("Chart settings","run-chart-colors")+(config.models?.some(model=>model.provider!=="mock")?btn("Recalculate costs","report-pricing"):"") : ""}${experiment&&d.sessions.some(s=>s.status==='needs_reconciliation'||s.status==='provider_unavailable')?btn('Provider recovery','billing-recovery'):''}${btn('Appearance','run-appearance-dialog')}${btn('Load diagnostics','load-diagnostics')}${experiment?btn('Engine performance','engine-performance')+btn('Copy scheduling diagnostics','copy-scheduling-diagnostics'):''}${btn("Move to workspace","move-workspace",`data-run="${e(S.run)}"`)}<a class="button" href="/api/results.csv?${query({run:S.run})}" download>Download results CSV</a><a class="button" href="/api/results.csv?${query({run:S.run,table:"fights"})}" download>Download match results CSV</a><a class="button" href="/api/results.csv?${query({run:S.run,table:"sessions"})}" download>Download sessions CSV</a>${experiment ? btn("Clone configuration", "clone-run") + (reusableCompetitionModels(d).length?btn("Clone with saved preparations","clone-run-reuse"):"") + btn("Export competition", "export-run") : ""}${storageMenuItem(d)}</div></details>`) +
    `<div class="toolbar run-toolbar">${job ? status(job.status === "failed" && d.report?.incomplete ? "incomplete" : job.status) : ""}${job?.mode==='retry_fights'?badge('Engine recovery · no model calls'):''}${config.models ? badge(config.models.every(m=>m.provider==="mock") ? "Built-in strategies" : "Model competition") : badge("Provided strategies")}${d.archived ? badge("Exported copy", "orange") : ""}<span class="run-id mono" title="Competition ID">${e(S.run)}</span><span class="spacer"></span><label class="check live-toggle"><input id="follow-live" type="checkbox" ${S.follow ? "checked" : ""}>Live</label>${job ? btn("Run log", "job-log", `data-id="${e(job.id)}"`) : ""}</div></div>` + (S.tab==='activity'?'':competitionActivity()) +
    `<nav class="tabs" aria-label="Competition views">${TABS.map(([key,label])=>`<button class="tab ${S.tab===key ? "active" : ""}" ${S.tab===key ? 'aria-current="page"' : ""} data-action="tab" data-tab="${key}">${label}</button>`).join("")}</nav>`;
}
function configurationView(d) {
  const c = d.metadata.config;
  if (!c) return `<section class="panel"><h2>Competition configuration</h2>${raw(d.metadata,"Full configuration")}</section>`;
  const activeModels=c.models.filter(model=>!d.roster?.withdrawn.includes(model.id));
  return `<div class="grid two"><section class="panel"><h2>Format</h2><dl class="configuration-facts"><div><dt>Rounds</dt><dd>${c.generations === null ? "Until manual stop" : c.generations || 1}</dd></div><div><dt>Competition type</dt><dd>${c.evolutionary ? `Evolutionary · ${c.evolutionary.replace} replacement(s) per model · ${c.evolutionary.parents === 1 ? "one parent, no crossover" : c.evolutionary.cross_models ? "cross-model parents" : "same-model parents"}` : "Standard improvement"}</dd><dt>Improvement tracks</dt><dd>${improvementTrackLabel(c)}</dd></div><div><dt>Repetitions per generated model</dt><dd>${c.replicates}</dd></div><div><dt>Repetitions per fixed reference</dt><dd>${d.metadata.fixed_reference_repetitions??c.replicates}</dd></div><div><dt>Learning-progress data</dt><dd>${(d.roster?.compare_previous_round??c.compare_previous_round)?"Extra previous-round comparisons":"Standard comparisons only"}</dd></div><div><dt>Parallel model requests</dt><dd>${d.roster?.parallel_requests??c.parallel_requests??1}</dd></div><div><dt>Request scheduling preference</dt><dd>${(d.roster?.request_order??c.request_order??"models")==="models"?"Different models first":"Repetitions first"}</dd></div><div><dt>Simultaneous fights</dt><dd>${d.execution_control?.parallel_fights??d.roster?.parallel_fights??c.parallel_fights??1}</dd></div><div><dt>Team size</dt><dd>${c.scenario.team_size}</dd></div><div><dt>Maximum turns</dt><dd>${fmt(c.scenario.max_turns)}</dd></div><div><dt>Stalemate draw</dt><dd>${c.scenario.stall_turns?`After ${fmt(c.scenario.stall_turns)} turns without life change`:"Off"}${(d.roster?.scenario_changes||[]).filter(change=>'stall_turns' in change).map(change=>`<small>From Round ${change.from_generation+1}: ${change.stall_turns?`after ${fmt(change.stall_turns)} turns`:'off'}</small>`).join('')}</dd></div><div><dt>Team selection</dt><dd>${c.scenario.team_selection ? "Chosen by each model" : "Shared roster"}</dd></div></dl></section><section class="panel"><h2>Participants (${activeModels.length} active)</h2><div class="configuration-models">${activeModels.map(m=>`<div><strong>${e(m.id)}</strong><small>${e(PROVIDER_NAMES[m.provider] || m.provider)} · ${e(m.model || m.profile)}</small></div>`).join("")}</div></section></div><section class="panel"><div class="panel-title"><div><h2>Saved settings</h2><p class="muted">Scenario and budgets remain fixed. Participant and metric-collection changes are audited; historical profiles remain in the full record.</p></div>${`<a class="button" href="/api/results.csv?${query({run:S.run})}" download>Download results CSV</a><a class="button" href="/api/results.csv?${query({run:S.run,table:"fights"})}" download>Download match results CSV</a><a class="button" href="/api/results.csv?${query({run:S.run,table:"sessions"})}" download>Download sessions CSV</a>`}${btn("Clone configuration", "clone-run")}</div>${raw(d.metadata,"Full JSON & provenance")}</section>`;
}
function runModels(d) {
  const configured = d.metadata?.config?.models || [];
  return [
    ...new Set([
      ...configured.map((m) => m.id),
      ...d.sessions.map((s) => s.model),
    ]),
  ]
    .filter(Boolean)
    .map((id) => {
      const spec = configured.find((m) => m.id === id);
      const exact = spec?.model || spec?.profile;
      const name=savedParticipantName(id);
      return { id, label: name ? `${name} · ${id}` : exact && exact !== id ? `${id} · ${exact}` : id };
    });
}
function modelPicker(d, journal = false) {
  return `<label for="conversation-model">Model</label><select id="conversation-model">${journal ? '<option value="">All models</option>' : ""}${runModels(
    d,
  )
    .map(
      (m) =>
        `<option value="${e(m.id)}" ${m.id === S.modelFilter ? "selected" : ""}>${e(m.label)}</option>`,
    )
    .join("")}</select>`;
}
function strategyName(id, {includeRound=true}={}) {
  const session=S.detail?.sessions.find(s=>s.id===id);
  const origin=S.detail?.metadata.manifest?.strategies?.find(s=>s.id===id)?.origin;
  if (!session && !origin && !/^(.*)-r\d+(?:-g\d+-(?:control|feedback))?$/.test(String(id || ""))) return id ? participantName(id) : "Competition";
  const item=overviewIdentity(id);
  const model=S.detail?.metadata.config?.models.find(model=>model.id===item.model);
  const fixed=model?.profile==='saved-strategy';
  const description=fixed?(model.strategy?.origin?.reference?'fixed reference · same code':'frozen strategy · same code'):model?.provider==='mock'?'scripted test fixture':item.generation?`revised ${item.condition==='feedback'?'with':'without'} feedback`:'initial strategy';
  return `${includeRound?`Round ${item.generation+1} · `:''}${participantName(item.model)} · repetition ${item.replicate+1} · ${description}${fixed&&item.generation?' · '+text(item.condition):''}`;
}
function sessionLabel(session) {
  const fixed=S.detail?.metadata.config?.models.find(model=>model.id===session.model)?.profile==='saved-strategy';
  return `Repetition ${Number(session.replicate || 0) + 1} · ${generationLabel(session.generation)}${session.generation ? " · " + text(session.condition) : ""} · ${fixed?"Fixed code · ":""}${session.withdrawn ? "Withdrawn" : session.manual_frozen ? "Manually frozen" : session.status==='budget_exhausted'&&session.submission ? "Submitted · preparation limit" : text(session.status)}`;
}
function canProbeProvider(d, sid) {
  const session = d.sessions.find(s => s.id === sid);
  const model = d.metadata.config?.models.find(m => m.id === session?.model);
  if (!model || !["openai","openai-compatible"].includes(model.provider) || session.status !== "provider_unavailable") return false;
  const parameters = {...model.parameters, ...session.provider_parameter_overrides};
  return (model.endpoint || "").replace(/\/$/, "").endsWith("/responses") ||
    (model.model.toLowerCase().startsWith("gpt-6") && parameters.reasoning_effort !== "none");
}
function sessionChooser(d) {
  const sessions=scopeSessions(d);
  if(!sessions.some(row=>row.id===S.session)){S.session=sessions[0]?.id||null;S.offset=0;}
  const selected=sessions.find(row=>row.id===S.session);S.modelFilter=selected?.model||null;
  const actions=selected?btn('Conversation journal','conversation-journal')+btn('Copy provider diagnostics','copy-provider-diagnostics',`data-session="${e(selected.id)}"`)+(canProbeProvider(d,selected.id)?btn('Test API','test-provider',`data-session="${e(selected.id)}"`):'')+retryButton(selected)+(selected.submission?btn('Save as participant','save-strategy',`data-session="${e(selected.id)}"`):''):'';
  return `<div id="session-toolbar" class="toolbar session-toolbar"><label for="session-choice">Conversation</label><select id="session-choice" ${sessions.length?'':'disabled'}>${sessions.map(row=>`<option value="${e(row.id)}" ${row.id===S.session?'selected':''}>${e(row.model)} · ${e(sessionLabel(row))}</option>`).join('')||'<option>No conversations match these filters</option>'}</select>${selected?status(selected.status):''}${actions?`<details class="action-menu"><summary class="button">Conversation actions</summary><div>${actions}</div></details>`:''}</div>`;
}
async function renderRun(epoch, liveUpdate=false) {
  document.body.dataset.runTab=S.tab;
  const d = S.detail;
  const explicit=d.sessions.find(row=>row.id===S.session);
  if(explicit&&!scopeAccept(explicit))Object.assign(runScope(),{model:explicit.model,round:String(Number(explicit.generation||0)+1),track:explicit.condition||'initial',replicate:String(Number(explicit.replicate||0)+1)});
  if(!$("#run-chrome"))$("#main").innerHTML='<div id="run-chrome">'+runHeader(d)+'</div>'+runFilters(d)+'<section id="run-content" class="panel" aria-busy="true">Loading…</section>';
  if(S.activityRun!==S.run) {
    await refreshCompetitionActivity(epoch);
    if(epoch!==S.epoch)return;
  }
  let body = "", sourceChanged=false, deferredErrors=null;
  if (S.tab === "activity") {
    body=activityPage(d);
  } else if (S.tab === "summary") {
    const refreshFaults=S.overviewFaultRun!==S.run || Date.now()-(S.overviewFaultTime||0)>10000 || !activeJobs().some(job=>job.run===S.run);
    const fights=await runResource('/api/fight-groups',{run:S.run});
    const statistics={training_matches:fights.training_matches||0};
    if (epoch !== S.epoch) return;
    const run=S.run;
    runResource('/api/fight-lengths',{run}).catch(error=>{
      if(error.name!=='AbortError'&&epoch===S.epoch)toast(error.message,true);
    });
    S.overviewMatches = expandFightGroups(fights);
    S.overviewIndexing = fights.indexing;
    S.overviewProgression=fights.progression||[];
    if(refreshFaults) {
      const run=S.run;
      if(S.overviewFaultRun!==run)S.overviewFaults={sessions:[],loading:true};
      deferredErrors=async()=>{
        try {
          const faults=await runResource('/api/faults',{run});
          if(epoch!==S.epoch||run!==S.run)return;
          S.overviewFaults=faults;S.overviewFaultRun=run;S.overviewFaultTime=Date.now();
          const resource=$('#overview-resource-chart')?.closest('.resource-chart');if(resource)LiveDOM.replace(resource,resourcePanel(overviewResourcePoints(S.detail,overviewData(S.detail)),'overview'));
          const chart=$('#overview-errors');if(chart)LiveDOM.replace(chart,overviewErrors(S.detail,overviewData(S.detail)));
        } catch(error) {if(error.name!=='AbortError'&&epoch===S.epoch){const chart=$('#overview-errors');if(chart)chart.innerHTML='<h2>Errors</h2><p class="muted">Error statistics could not be loaded. Refresh to retry.</p>';}}
      };
    }
    S.statistics = statistics;
    body = timedRender('Summary charts',()=>summary(d,statistics));
  } else if (S.tab === "config")
    body = configurationView(d);
  else if (S.tab === "conversation" || S.tab === "code") {
    const selectedSession=d.sessions.find(session=>session.id===S.session);
    const frozenNotice=selectedSession?.manual_frozen ? notice(`Manually frozen from ${e(selectedSession.manual_frozen.from_session)}. Evaluation uses the reused submission; workspace edits remain for audit. <a href="/api/file?${query({run:S.run,path:`sessions/${selectedSession.id}/submission/${selectedSession.submission.entrypoint}`})}" target="_blank" rel="noopener">View executed entrypoint</a>`) : '';
    const chooser = sessionChooser(d) + frozenNotice;
    if (d.sessions.length && !S.session)
      body =
        chooser +
        empty(
          "No conversations match these filters",
          "Choose another round, model or repetition, or reset the filters.",
        );
    else if (!d.sessions.length && S.tab === "code") {
      S.files = (await runResource("/api/files", {run:S.run,artifacts:S.showRawFiles?'1':'0'})).files.filter((f) =>
        f.path.endsWith(".leek"),
      );
      body =
        notice(
          "Frozen tournament sources. No generation or intermediate edits were recorded.",
        ) + filesPage();
    } else if (!d.sessions.length)
      body = empty(
        "No recorded conversation",
        "This tournament received .leek files directly and made no generation requests. Mock participants in the demo do have recorded conversations.",
      );
    else if (S.tab === "conversation") {
      let data = await api("/api/conversation", {
        lightweight:1,
        run: S.run,
        session: S.session,
        model: S.modelFilter,
        offset: S.offset,
        tail:S.explicitOffset?undefined:1,
      });
      if (epoch !== S.epoch) return;
      S.offset=data.offset;
      // Opening a conversation follows its tail; explicit page links retain history.
      if (!S.explicitOffset && data.offset+data.messages.length < data.total) {
        S.offset = Math.max(0, data.total - 25);
        data = await api("/api/conversation", {
        lightweight:1,
          run: S.run, session: S.session, offset: S.offset,
        });
        if (epoch !== S.epoch) return;
      }
      // Keep the selected conversation stable across reloads.
      const conversationURL = new URL(location.href);
      conversationURL.hash = query({view: "run", run: S.run, tab: "conversation",
        session: S.session, model: S.modelFilter,...scopeURL(),
        ...(S.explicitOffset ? {offset: S.offset} : {})});
      history.replaceState(null, "", conversationURL);
      S.liveConversation = {
        run: S.run,
        session: S.session,
        next: data.offset + data.messages.length,
        total: data.total,
        armed: !S.explicitOffset || data.offset + data.messages.length >= data.total,
      };
      body =
        chooser +
        '<section class="conversation-panel"><nav class="conversation-navigation" aria-label="Conversation navigation">' +
        btn('↑ First message', 'conversation-top')+btn('Expand messages','expand-messages')+btn('Collapse messages','collapse-messages')+chartFullScreenButton()+btn('↓ Latest message','conversation-bottom') +
        '</nav><div id="conversation-scroll" role="region" aria-label="Conversation messages" tabindex="0"><div id="conversation-transcript">' +
        conversation(data) +
        '</div></div><div id="conversation-live-status" aria-live="polite">' +
        conversationLiveStatus(S.liveConversation, false) + '</div></section>';
    } else {
      const previousVersion=S.version;
      const followLatest=liveUpdate && S.version===(S.versions?.versions?.length||0)-1 && S.previous==null &&
        !document.activeElement?.matches('#source-file,#source-previous');
      const previousCount=S.versions?.versions?.length||0;
      S.versions = await runResource("/api/versions", {
        run: S.run,
        session: S.session,
        model: S.modelFilter,
      });
      if(followLatest && S.versions.versions.length>previousCount)S.version=null;
      body = chooser + codePage(S.versions);
      sourceChanged=previousVersion!==S.version;
    }
  } else if (S.tab === "matches") {
    normalizeMatchFilters();
    S.matchPage = await runResource("/api/matches", matchPageArgs());
    if (epoch !== S.epoch) return;
    S.matches = S.matchPage.matches;
    body = matchesPage();
  } else if (S.tab === 'faults') {
    const data=await runResource('/api/faults',{run:S.run});
    if(epoch!==S.epoch)return;
    S.faults=data;
    body=faultsPage();
  } else if (S.tab === "files") {
    S.files = (await runResource("/api/files", {run:S.run,artifacts:S.showRawFiles?'1':'0'})).files.filter(file=>{
      const match=file.path.match(/^sessions\/([^/]+)\//);return !match||scopeAccept(overviewIdentity(match[1]));
    });
    body = filesPage();
  } else if (S.tab === "events") {
    if(S.session&&!scopeSessions(d).some(row=>row.id===S.session))S.session=null;
    S.events = await api("/api/events", {
      run: S.run,
      session: S.session || undefined,
      model: runScope().model||undefined,...scopeEventArgs(),
      offset: S.offset,
    });
    body = eventsPage(S.events);
  }
  if (epoch !== S.epoch) return;
  const html='<div id="run-chrome">'+runHeader(d)+'</div>'+runFilters(d)+'<div id="run-content">'+body+'</div>';
  if(liveUpdate) LiveDOM.update($('#main'),html);
  else $('#main').innerHTML=html;
  if(deferredErrors)deferredErrors();
  if(S.tab==='conversation')requestAnimationFrame(fitConversationPane);
  if(S.tab==='conversation')refreshConversationDiagnostics(epoch);
  if (S.tab === "conversation" && S.follow && !S.explicitOffset)
    animateConversationTail();
  if ((!liveUpdate || sourceChanged || !$("#source-content")?.liveLoaded) && S.tab === "code" && d.sessions.length && S.versions?.versions?.length)
    await loadSource(liveUpdate);
  if ((!liveUpdate || !$("#match-detail")?.liveLoaded) && S.tab === "matches" && S.matchPath) await loadMatch();
  if (
    (S.tab === "files" || (S.tab === "code" && !d.sessions.length)) &&
    S.files.length
  )
    await loadFile(
      S.files.find((f) => f.path === S.file)?.path ||
        S.files.find((f) => f.path === "report.md")?.path ||
        S.files[0].path, liveUpdate,
    );
}
function fitConversationPane() {
  const pane=$('#conversation-scroll');if(!pane)return;
  const expanded=pane.closest(':fullscreen, .chart-expanded');
  const footerHeight=expanded?0:($('.workspace > footer')?.offsetHeight||0);
  const height=Math.max(280,innerHeight-Math.max(0,pane.getBoundingClientRect().top)-($('#conversation-live-status')?.offsetHeight||0)-footerHeight-4);
  pane.style.setProperty('--conversation-height',height+'px');
}
window.addEventListener('resize',()=>{if(S.tab==='conversation')fitConversationPane();});
function measuredUsage(session) {
  const receipt = session.usage_receipts;
  if (receipt?.responses) return {
    ...receipt,
    complete: !receipt.missing_usage && session.token_usage_known!==false && !session.in_flight && session.status !== "needs_reconciliation",
  };
  return {
    input_tokens: session.input_tokens || 0,
    output_tokens: session.output_tokens || 0,
    cached_input_tokens: null,
    reasoning_tokens: null,
    complete: !!session.token_usage_known && !session.in_flight,
  };
}
function aggregateModelUsage(sessions) {
  const cost={value:null,partial:false},tokens={value:null,partial:false};
  for(const session of sessions) {
    const pending=session.in_flight||session.status==='needs_reconciliation'||Number(session.money_reserved||0)>0;
    const usage=measuredUsage(session);
    const input=usage.input_tokens||0,output=usage.output_tokens||0;
    const attempted=pending||session.calls||usage.responses||input||output;
    if(usage.complete||input||output||!attempted)tokens.value=(tokens.value??0)+input+output;
    if(pending||(attempted&&!usage.complete))tokens.partial=true;
    const recorded=session.cost_spent==null?null:Number(session.cost_spent);
    if(Number.isFinite(recorded)||!attempted)cost.value=(cost.value??0)+(recorded||0);
    if(pending||(attempted&&!Number.isFinite(recorded)))cost.partial=true;
  }
  return {cost,tokens};
}
function modelUsageCharts(d,scope) {
  const builtIns=new Set(d.metadata.config?.models.filter(model=>model.provider==='mock').map(model=>model.id));
  const groups=new Map();
  for(const session of d.sessions) {
    if(builtIns.has(session.model)||!overviewAccept(overviewIdentity(session.id),scope))continue;
    if(!groups.has(session.model))groups.set(session.model,[]);
    groups.get(session.model).push(session);
  }
  const usage=[...groups].map(([model,sessions])=>({model,...aggregateModelUsage(sessions)}));
  if(!usage.length)return '';
  return `<div class="overview-charts">${[
    ['cost','Total estimated API cost',chartMoney],['tokens','Total tokens',value=>fmt(value)],
  ].map(([metric,title,format])=>{
    const rows=usage.map(row=>({...row[metric],model:row.model,label:participantName(row.model)}))
      .sort((a,b)=>(b.value??-1)-(a.value??-1)||a.label.localeCompare(b.label));
    const max=Math.max(0,...rows.map(row=>row.value??0))||1;
    return `<section class="overview-card usage-chart" id="model-usage-${metric}" data-comparison-export-context="Selected preparations"><div class="overview-section-head"><div><h2>${title} - ${e(competitionDisplayName())}</h2><p class="chart-subtitle">Selected preparations</p></div>${chartActions()}</div>${metric==='cost'?`<div class="chart-toolbar">${chartPriceControl()}</div>`:''}<div class="workspace-bars">${rows.map(row=>{
      const value=row.value==null?'Unknown':format(row.value);
      return `<div class="workspace-bar" data-chart-model="${e(row.model)}" tabindex="0"><div><strong>${e(row.label)}</strong></div><div class="workspace-bar-track"><span style="width:${100*(row.value??0)/max}%;background:${overviewColor(row.model)}"></span></div><strong>${value}${row.partial&&row.value!=null?'<small>Partial</small>':''}</strong></div>`;
    }).join('')}</div></section>`;
  }).join('')}</div>`;
}
function faultRateBars(rows,metric='tools') {
  const numerator=metric==='tools'?'tool_errors':'failed_analyses',denominator=metric==='tools'?'tool_calls':'completed_analyses';
  const models=new Map();
  for(const row of rows) {const group=models.get(row.model)||{errors:0,attempts:0};group.errors+=row[numerator]||0;group.attempts+=row[denominator]||0;models.set(row.model,group);}
  return orderCandidates(models,([model])=>model,(a,b)=>(b[1].errors/(b[1].attempts||1))-(a[1].errors/(a[1].attempts||1))).map(([model,value])=>`<div class="error-rate-row"><strong title="${e(model)}">${e(participantName(model))}</strong><div class="workspace-bar-track"><span style="width:${100*value.errors/(value.attempts||1)}%;background:${metric==='tools'?'#bd5c52':'#b8863c'}"></span></div><span>${value.errors} / ${value.attempts} · ${value.attempts?pct(value.errors/value.attempts):'N/A'}</span></div>`).join('')||'<p class="muted">No observations for this selection.</p>';
}
function overviewErrors(d,data) {
  const sessions=new Set(data.sessions.map(session=>session.id));
  const rows=(S.overviewFaults?.sessions||[]).filter(row=>sessions.has(row.session)&&d.metadata.config?.models.find(model=>model.id===row.model)?.provider!=='mock');
  return `<section class="overview-card" id="overview-errors">${S.overviewFaults?.loading?'<p class="muted">Loading error statistics…</p>':''}<div class="overview-section-head"><h2>Errors</h2><div class="actions">${chartActions()}${btn('Details & incidents','open-errors')}</div></div><div class="error-rate-grid"><section><h3>Tool call errors</h3>${faultRateBars(rows,'tools')}</section><section><h3>Compilation failure rate</h3>${faultRateBars(rows,'compilation')}</section></div><p class="muted">Uses the overview model and round filters. Failed attempts / executed calls or compilation checks. API failures are separate; these rates are not a direct hallucination score.</p></section>`;
}
function faultsPage() {
  const data=S.faults || {sessions:[],incidents:[]};
  const rows=data.sessions.filter(row=>scopeAccept(overviewIdentity(row.session)));
  const selected=new Set(rows.map(row=>row.session));
  const total=key=>rows.reduce((sum,row)=>sum+(row[key]||0),0);
  const rateMetric=S.faultMetric||'tools';
  const bars=faultRateBars(rows,rateMetric);
  const incidents=[...data.incidents].reverse().filter(row=>selected.has(row.session));
  return `<section id="faults-content"><div class="collection-toolbar"><a class="button" href="/api/results.csv?${query({run:S.run,table:'errors'})}" download>Download errors CSV</a></div><div class="metrics">${metric('Tool errors',`${total('tool_errors')} / ${total('tool_calls')}`,total('tool_calls')?pct(total('tool_errors')/total('tool_calls')):'No executed tools')}${metric('Compilation failure rate',total('completed_analyses')?pct(total('failed_analyses')/total('completed_analyses')):'N/A',`${total('failed_analyses')} failed / ${total('completed_analyses')} completed checks · ${total('compiler_errors')} diagnostics · ${total('analysis_infrastructure_failures')} technical failures`)}${metric('Runtime errors',fmt(total('runtime_errors')),`${total('preparation_runtime_errors')} in preparation tests`)}${metric('Provider failures',fmt(total('provider_failures')),'Reported separately from authoring errors')}</div><section class="panel">${selectField('Failure rate','fault_metric',[['tools','Tool calls'],['compilation','Compilation checks']],rateMetric)}<div class="workspace-bars">${bars||'<p>No observations yet.</p>'}</div></section><section class="panel"><h2>By round and track</h2>${table(['Participant','Round / track','Tool errors','Unknown tools','Bad arguments','Failed compilation checks','Invalid teams','Runtime errors'],rows.map(row=>`<tr><td>${e(row.model)}${row.manual_frozen?'<small>Manually frozen</small>':''}</td><td>R${row.round} · ${e(text(row.condition))}</td><td>${row.tool_errors} / ${row.tool_calls}</td><td>${row.unknown_tools}</td><td>${row.invalid_arguments}</td><td>${row.completed_analyses?pct(row.failed_analyses/row.completed_analyses):'N/A'}<small>${row.failed_analyses} / ${row.completed_analyses??0} completed checks · ${row.compiler_errors} diagnostics</small></td><td>${row.invalid_teams}</td><td>${row.runtime_errors}</td></tr>`))}<p class="muted">Observed errors, not a hallucination score. Tool failures include unavailable files and other operational errors. Compiler warnings are excluded. Compilation failure rate divides failed checks by completed checks; engine timeouts are excluded from that denominator. Repeated attempts count separately. Runtime errors count recorded execution events across scored and reference fights; preparation is separate.</p></section><section class="panel"><h2>Recent incidents</h2><p>${data.incidents_total??data.incidents.length} recorded incidents; the most recent 200 are available here. Full receipts remain in the Journal.</p>${incidents.map(row=>`<details class="quiet-details" data-fault-event="${row.event}" data-fault-run="${e(S.run)}" ${S.faultOpen?.[S.run+'/'+row.event]?'open':''}><summary>${e(row.model)} · R${row.round} · ${e(text(row.category))}${row.tool?' · '+e(row.tool):''}</summary><p>${date(row.at)} · ${e(text(row.condition))} · Journal event ${row.event}</p><pre>${e(row.message)}</pre>${btn('Open conversation','session-conversation',`data-session="${e(row.session)}"`)}</details>`).join('')||'<p>No incidents in this selection.</p>'}</section></section>`;
}
function tokenLimitAccounting(d, sessions) {
  const models = d.metadata.config?.models || [];
  const rows = models.filter(model => model.provider !== "mock").flatMap(model => {
    const selected = sessions.filter(s => s.model === model.id && !s.manual_frozen);
    if (!selected.length) return [];
    const sum = key => selected.reduce((total,s) => total + (s.usage_receipts?.[key] ?? 0), 0);
    const known = sum("output_reasons_known"), responses = sum("preparation_responses");
    const stops = code => selected.filter(s => s.token_budget_stop?.includes(code)).length;
    const stopped = selected.filter(s => s.token_budget_stop?.length).length;
    return [`<tr><td>${e(model.id)}</td><td>${model.max_output_tokens == null ? "Provider default" : fmt(model.max_output_tokens)}</td><td>${known ? fmt(sum("output_cutoffs")) + " / " + fmt(known) : "—"}${known < responses ? `<small>${fmt(responses-known)} unknown</small>` : ""}</td><td>${fmt(stopped)} / ${fmt(selected.length)}</td><td>${fmt(stops("input_admission"))}</td><td>${fmt(stops("input_tokens"))}</td><td>${fmt(stops("output_tokens"))}</td></tr>`];
  });
  if (!rows.length) return "";
  return `<details class="overview-details"><summary>Token limits by model</summary><div class="overview-detail-body"><p>A provider may cut a response at its output token cap; preparation can continue on another call. A session budget stop ends preparation, even if Arena can freeze a strategy. Counts follow the competition filters and use the active attempt for each conversation.</p>${table(["Model", "Configured output cap / call", "Cut responses / reported reasons", "Stopped / conversations", "Input admission / call", "Session input", "Session output"], rows)}<p class="muted">The actual output cap on an individual call can be lower than the profile cap when the session budget is nearly spent. Stops count only known causes; older archives can be incomplete. One conversation can hit more than one limit.</p></div></details>`;
}
function usageAccounting(d) {
  const models = d.metadata.config?.models || [];
  const prices=d.report_pricing?.models||{};
  const rows = models.filter(m => m.provider !== "mock").map(model => {
    const sessions = d.sessions.filter(s => s.model === model.id);
    const usages = sessions.map(measuredUsage);
    const sum = key => usages.reduce((n, u) => n + (u[key] || 0), 0);
    const input = sum("input_tokens"), cached = sum("cached_input_tokens");
    const p = prices[model.id] || model.pricing || {};
    return `<tr><td>${e(model.id)}</td><td>${fmt(input)}</td><td>${fmt(sum("output_tokens"))}</td><td>${usages.some(u => u.cached_input_tokens == null || u.missing_cache_usage) ? "Unknown / partial" : `${fmt(cached)} (${input ? (100*cached/input).toFixed(1) : 0}%)`}</td><td>${usages.some(u=>u.cache_creation_input_tokens == null || u.missing_cache_creation_usage) ? "Not reported / partial" : fmt(sum("cache_creation_input_tokens"))}</td><td>${usages.some(u=>u.reasoning_tokens == null || u.missing_reasoning_usage) ? "Unknown / partial" : fmt(sum("reasoning_tokens"))}</td><td>${money(sessions.reduce((n,s) => n+Number(s.cost_spent || 0),0))}</td><td>${e([p.input_per_million, p.cached_input_per_million ?? p.input_per_million, p.output_per_million].join(" / "))}</td></tr>`;
  });
  const incomplete = d.sessions.some(s => s.calls && models.find(m=>m.id===s.model)?.provider !== "mock" && !measuredUsage(s).complete);
  const paid = d.sessions.filter(s=>models.find(m=>m.id===s.model)?.provider !== "mock");
  const totalTokens = paid.reduce((n,s)=>n+measuredUsage(s).input_tokens+measuredUsage(s).output_tokens,0);
  const totalCost = paid.reduce((n,s)=>n+Number(s.cost_spent || 0),0);
  const repriced=paid.reduce((n,s)=>n+(s.usage_receipts?.repriced_responses||0),0);
  const skipped=paid.reduce((n,s)=>n+(s.usage_receipts?.unrepriced_responses||0),0);
  const priceNote=Object.keys(prices).length?`<p class="muted">Updated catalog rates applied to ${fmt(repriced)} saved responses.${skipped?` ${fmt(skipped)} responses kept their recorded amounts because billing or token details were incomplete.`:''}</p>`:'';
  return `<h3>Whole competition API usage</h3>${btn("Copy usage diagnostics", "copy-usage-diagnostics")}<p><strong>${fmt(totalTokens)} tokens · ${money(totalCost)} estimated${incomplete || skipped ? " (partial)" : ""}</strong></p><p>All rounds, both tracks, retries and API diagnostics. ${incomplete ? "Partial: requests are in progress or usage is missing." : ""}</p>${priceNote}${table(["Model", "Input", "Output", "Cached input", "Cache writes", "Reasoning", "Estimated USD", "USD / 1M input / cached / output"], rows)}<p class="muted">Cached input is included in input; reasoning is included in output. Spending limits use the original prices. GPT-6.1 cache writes default to 1.25 times input price unless explicitly configured. Old receipts with recorded cache-write usage are repriced for this view; their original charges are preserved. These are calculated estimates, not the provider's invoice. Compare the same project, model and time range in the provider dashboard; other competitions are separate.</p>`;
}
function tokenDisplay(d) {
  const models = new Map(
    (d.metadata?.config?.models || []).map((m) => [m.id, m.provider]),
  );
  const real = d.sessions.filter(
    (s) => models.get(s.model) !== "mock" && (s.calls || s.token_usage_known),
  );
  if (d.report.simulated) return "N/A";
  if (!real.length)
    return d.report.input_tokens == null
      ? "Unavailable"
      : `${fmt(d.report.input_tokens)} / ${fmt(d.report.output_tokens)}`;
  const known = real.map(measuredUsage).filter((u) => u.input_tokens || u.output_tokens || u.complete);
  if (!known.length) return "Unavailable from provider";
  return `${fmt(known.reduce((n, s) => n + (s.input_tokens || 0), 0))} / ${fmt(known.reduce((n, s) => n + (s.output_tokens || 0), 0))}${known.length < real.length || known.some(u=>!u.complete) ? " (partial)" : ""}`;
}
// One scope drives every section of the competition overview.
function overviewSettings() {
  S.overviews ||= {};
  return (S.overviews[S.run] ||= {
    round: "all",
    model: "",
    source: S.detail?.id===S.run&&S.detail.reference_evaluation?.automatic&&S.detail.reference_evaluation.selected.length?'references':'competition',
    matrix: "models",
  });
}
let overviewIdentities={};
function overviewIdentityCache() {
  if(overviewIdentities.detail!==S.detail)overviewIdentities={detail:S.detail,values:new Map()};
  return overviewIdentities.values;
}
function conversationNeedsAttention(s, active=false) {
  if(s.withdrawn || s.planned_frozen)return false;
  if(s.reconciliation_required && (!active || s.status==='needs_reconciliation'))return true;
  if(s.status==='budget_exhausted')return false;
  return !s.submission && ['provider_unavailable','needs_reconciliation','generation_failed','no_submission'].includes(s.status);
}
function overviewIdentity(id) {
  const cache=overviewIdentityCache();
  if(cache.has(id))return cache.get(id);
  const session = S.detail?.sessions.find((s) => s.id === id);
  const origin = S.detail?.metadata.manifest?.strategies?.find(s=>s.id===id)?.origin;
  const parts = String(id || "").match(
    /^(.*)-r(\d+)(?:-g(\d+)-(control|feedback))?$/,
  );
  const identity = {
    id,
    model: session?.model || origin?.variant || parts?.[1] || id,
    condition: session?.condition || origin?.condition || parts?.[4] || "initial",
    generation: Number(session?.generation ?? (origin ? origin.round-1 : undefined) ?? parts?.[3] ?? 0),
    replicate: Number(session?.replicate ?? origin?.replicate ?? parts?.[2] ?? 0),
  };
  cache.set(id,identity);return identity;
}
const overviewRound = (condition, generation = 1) => {
  if (condition === "initial") return "R1 · Initial";
  if (String(condition).includes(":"))
    [generation, condition] = condition.split(":");
  return `R${Number(generation) + 1} · ${condition === "control" ? "No feedback" : "Feedback"}`;
};
const overviewRoundKey = (item) =>
  item.condition === "initial"
    ? "initial"
    : item.generation === 1
      ? item.condition
      : `${item.generation}:${item.condition}`;
function isReferenceEvaluation(match) {
  return match.kind==='evaluation' && match.stage.endsWith('-references-panel');
}
function overviewEntries(match, includeReference=false) {
  const candidateSide =
    match.candidate_side ??
    (match.candidate ? match.sides.indexOf(match.candidate) : -1);
  const sides=match.sides.map((id, side) => ({ ...overviewIdentity(id), side }));
  if(includeReference && isReferenceEvaluation(match) && candidateSide>=0) {
    if(sides.every(item=>referenceLabel(item.id)!==item.id)) {
      const generation=stageRound(match.stage);
      return sides.map(item=>({...item,generation,condition:generation?'reference':'initial'}));
    }
    const sample=sides[candidateSide];
    return sides.map(item=>item.side===candidateSide?item:{
      ...item,generation:sample.generation,condition:sample.condition,replicate:sample.replicate,
    });
  }
  return sides
    .filter(
      (item) =>
        !['evaluation','progression'].includes(match.kind) ||
        candidateSide < 0 ||
        item.side === candidateSide,
    );
}
function scoreOpponentId(id) { return referenceLabel(overviewIdentity(id).model); }
function scoreOpponentMatches(id,scope=overviewSettings()) {return !scope.scoreOpponent||scoreOpponentId(id)===scope.scoreOpponent;}
function scoreOpponentChoices(d=S.detail) {
  const found=new Map(),fixed=overviewReferenceLevels(d);
  for(const match of S.overviewMatches||[]) {
    if(match.kind==='training'||match.mirror||match.excluded_from_results)continue;
    for(const id of match.sides) {
      const key=scoreOpponentId(id),isReference=fixed.has(id)||fixed.has(overviewIdentity(id).model)||key!==id&&referenceLabel(id)!==id;
      if(!found.has(key))found.set(key,{id:key,label:participantName(key),reference:isReference});
    }
  }
  return [...found.values()].sort((a,b)=>a.label.localeCompare(b.label));
}
function scoreBasisLabel(scope=overviewSettings()) {return scope.scoreOpponent?'Against '+participantName(scope.scoreOpponent):'Overall · selected matches';}
function scoreOpponentSelector() {
  const value=overviewSettings().scoreOpponent||'',choices=scoreOpponentChoices();
  if(value&&!choices.some(row=>row.id===value))choices.unshift({id:value,label:participantName(value)+' (no recorded fights)',reference:false});
  return `<label class="score-opponent-control">Score<select data-overview-filter="scoreOpponent" aria-label="Score against"><option value="">Overall · selected matches</option>${[['Models',false],['Fixed references',true]].map(([label,reference])=>`<optgroup label="${label}">${choices.filter(row=>row.reference===reference).map(row=>`<option value="${e(row.id)}" ${row.id===value?'selected':''}>Against ${e(row.label)}</option>`).join('')}</optgroup>`).join('')}</select></label>`;
}
function selectScoreOpponent(value) {
  const scope=overviewSettings();
  if(scope.sourceBeforeScoreOpponent){scope.source=scope.sourceBeforeScoreOpponent;delete scope.sourceBeforeScoreOpponent;}
  scope.scoreOpponent=value;
  if(!value)return;
  const matches=(S.overviewMatches||[]).filter(match=>!match.mirror&&match.kind!=='training'&&match.sides.some(id=>scoreOpponentId(id)===value));
  if(!matches.some(match=>matchCategory(match,scope.source))&&matches.some(match=>match.kind==='evaluation')) {
    scope.sourceBeforeScoreOpponent=scope.source;
    scope.source=matches.some(isReferenceEvaluation)?'references':'evaluation';
  }
}
function overviewAccept(item,scope) {
  const run=runScope();
  return (!run.model||item.model===run.model)&&(!run.replicate||Number(item.replicate||0)+1===Number(run.replicate))&&
    (!run.track||(item.condition||'initial')===run.track||scope.includeInitial&&(item.condition||'initial')==='initial')&&
    (scope.ignoreRound||!run.round||Number(item.generation||0)+1===Number(run.round))&&
    (!scope.model||item.model===scope.model)&&(scope.ignoreRound||scope.round==='all'||scope.round?.startsWith('stage:')||overviewRoundKey(item)===scope.round);
}
// Fight groups from /api/fight-groups: one pseudo-fight per stored outcome, with a count.
function expandFightGroups(value) {
  const rows=[],{kinds,stages,ids}=value;
  for(const [index,row] of value.rows.entries()) {
    const [kind,stage,mirror,a,b,candidate,side,winsA,winsB,draws,failures,cached,previous,opsA,opsB,turns,measured,limitsA,limitsB]=row;
    const base={kind:kinds[kind],stage:stages[stage],mirror:!!mirror,sides:[ids[a],ids[b]],
      candidate:candidate>=0?ids[candidate]:null,candidate_side:side>=0?side:null,previous_round_comparison:!!previous,seeds:value.group_seeds?.[index],starting_sides:value.group_starting_sides?.[index]};
    const outcomes=[[winsA,{status:'completed',winner_side:0}],[winsB,{status:'completed',winner_side:1}],
      [draws,{status:'completed',winner_side:-1}],[failures,{status:'failed'}]];
    // Group-level engine operations ride on the first outcome only, so sums never double count.
    let operations=measured?{sides:[opsA,opsB],turns,fights:measured,limit_hits:[limitsA||0,limitsB||0]}:null;
    for(const [count,result] of outcomes)if(count){
      rows.push({...base,count,result:cached?{...result,reference_cache:{hit:true}}:result,...(operations?{operations}:{})});
      operations=null;
    }
  }
  return rows;
}
function indexingNotice(progress) {
  if(!progress)return '';
  return notice(`Indexing fight records for fast overviews${progress.stages?` (${progress.stages_done||0}/${progress.stages} folders)`:''}. Counts are partial until it finishes; this happens once per competition.`);
}
function fightCount(selected) {return selected.reduce((sum,value)=>sum+((value.match||value).count||1),0);}
function overviewData(d, scope=overviewSettings()) {
  const all = (S.overviewMatches || []).filter(
      (m) =>
        !m.mirror &&
        matchCategory(m,scope.source) &&
        (!scope.round.startsWith("stage:") || m.stage === scope.round.slice(6)),
    );
  const matrixSelected = all
    .map((match) => ({
      match,
      entries: overviewEntries(match,scope.source==='references').filter((item) =>
        overviewAccept(item, scope),
      ),
    }))
    .filter((v) => v.entries.length);
  const selected=matrixSelected.map(({match,entries})=>({match,entries:entries.filter(item=>scoreOpponentMatches(match.sides[1-item.side],scope))})).filter(row=>row.entries.length);
  const scoredSessions=new Set(selected.flatMap(row=>row.entries.map(item=>item.id)));
  const models = new Map(),
    matrix = new Map(),
    history = new Map(),
    complexity = new Map();
  const add = (row, match, side) => {
    const result = match.result, weight = match.count || 1;
    if (result.status !== "completed") row.failures += weight;
    else {
      const outcome =
        result.winner_side === -1
          ? "draws"
          : result.winner_side === side
            ? "wins"
            : "losses";
      row[outcome] += weight;
    }
  };
  const blank = () => ({ wins: 0, draws: 0, losses: 0, failures: 0 });
  for (const { match, entries } of selected)
    for (const item of entries) {
      if (match.operations) {
        // Engine work belongs to the strategy whatever the opponent, including same-model fights.
        const row = complexity.get(item.model) || {model:item.model,operations:0,turns:0,fights:0,limit_hits:0};
        row.operations += match.operations.sides[item.side];
        row.turns += match.operations.turns;
        row.fights += match.operations.fights;
        row.limit_hits += match.operations.limit_hits[item.side];
        complexity.set(item.model,row);
      }
      const withinModel=overviewIdentity(match.sides[1-item.side]).model===item.model;
      if (!withinModel || scope.source==='progression') {
        if (!models.has(item.model))
          models.set(item.model, { model: item.model, ...blank() });
        add(models.get(item.model), match, item.side);
        const key = JSON.stringify([item.model, item.generation, item.condition]);
        if (!history.has(key))
          history.set(key, {
            model: item.model,
            condition: item.condition,
            generation: item.generation,
            strategies: new Set(),
            ...blank(),
          });
        const row=history.get(key);
        if(match.result.status==='completed')row.strategies.add(item.id);
        add(row, match, item.side);
      }
    }
  // Matrix cells are already pairwise scores. Opponent targeting applies to the
  // other charts; hiding matrix models is an independent display preference.
  for(const {match,entries} of matrixSelected)for(const item of entries) {
      const who = scope.matrix === "versions" ? item.id : item.model;
      const other = scope.matrix === "versions" ? match.sides[1-item.side] : overviewIdentity(match.sides[1 - item.side]).model;
      if (scope.matrix !== "versions" && other === item.model && scope.source!=='progression') continue;
      const pair = JSON.stringify([who, other]);
      if (!matrix.has(pair))
        matrix.set(pair, {
          who,
          other,
          entrants: new Set(),
          opponents: new Set(),
          stages: new Set(),
          ...blank(),
        });
      const cell = matrix.get(pair);
      cell.entrants.add(item.id);
      cell.opponents.add(match.sides[1 - item.side]);
      cell.stages.add(match.stage);
      add(cell, match, item.side);
    }
  const finish = (row) => {
    row.completed = row.wins + row.draws + row.losses;
    row.score = row.completed
      ? (row.wins + 0.5 * row.draws) / row.completed
      : null;
    return row;
  };
  const sessions = d.sessions.filter((v) =>
    (!v.withdrawn || v.submission) && overviewAccept(overviewIdentity(v.id), scope)&&(!scope.scoreOpponent||scoredSessions.has(v.id)),
  );
  return {
    scope,
    selected,
    matrixSelected,
    sessions,
    models: [...models.values()]
      .map(finish)
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1)),
    matrix: [...matrix.values()].map(finish),
    history: [...history.values()].map(({strategies,...row})=>finish({...row,strategy_count:strategies.size})),
    complexity: overviewComplexityRows(complexity, sessions),
  };
}
const COMPLEXITY_MEASURES={
  operations_per_turn:{label:'Engine operations / turn',format:value=>compactCount(value)},
  operations_per_fight:{label:'Engine operations / fight',format:value=>compactCount(value)},
  lines:{label:'Lines of code',format:value=>fmt(value,0)},
  functions:{label:'Functions',format:value=>fmt(value,1)},
  limit_hits_per_fight:{label:'Operation-limit hits / fight',format:value=>fmt(value,2)},
};
function compactCount(value) {
  if(value==null||!Number.isFinite(value))return '—';
  const size=Math.abs(value);
  return size>=1e9?fmt(value/1e9,2)+'G':size>=1e6?fmt(value/1e6,2)+'M':size>=1e3?fmt(value/1e3,size>=1e5?0:1)+'k':fmt(value,0);
}
// Runtime work from fights plus static size of submitted code, one row per model.
function overviewComplexityRows(complexity, sessions) {
  const code=new Map();
  for(const session of sessions) {
    if(!session.submission||!session.code_metrics)continue;
    const rows=code.get(session.model)||[];
    rows.push(session.code_metrics);code.set(session.model,rows);
  }
  const mean=(rows,key)=>rows?.length?rows.reduce((sum,row)=>sum+row[key],0)/rows.length:null;
  return [...new Set([...complexity.keys(),...code.keys()])].map(model=>{
    const runtime=complexity.get(model),files=code.get(model);
    const lines=files?.map(row=>row.lines)||[];
    return {model,fights:runtime?.fights||0,
      operations_per_turn:runtime?.turns?runtime.operations/runtime.turns:null,
      operations_per_fight:runtime?.fights?runtime.operations/runtime.fights:null,
      limit_hits_per_fight:runtime?.fights?runtime.limit_hits/runtime.fights:null,
      strategies:files?.length||0,lines:mean(files,'lines'),functions:mean(files,'functions'),files:mean(files,'files'),
      lines_min:lines.length?Math.min(...lines):null,lines_max:lines.length?Math.max(...lines):null};
  });
}
function complexityScatter(data,metric,plotWidth=340) {
  const measure=COMPLEXITY_MEASURES[metric],scores=new Map(data.models.map(row=>[row.model,row.score]));
  const rows=orderCandidates(data.complexity.filter(row=>Number.isFinite(scores.get(row.model))&&Number.isFinite(row[metric])&&row[metric]>=0),row=>row.model);
  if(!rows.length)return '<div class="overview-empty">No models with both a score and this complexity measure in the selection.</div>';
  const W=plotWidth,H=330,L=70,R=W-24,T=38,B=270;
  const scale=niceChartScale(Math.max(...rows.map(row=>row[metric]))*1.05,4,{integer:['lines','functions','files'].includes(metric)}),maximum=scale.max;
  const x=score=>L+(R-L)*score,y=value=>B-(B-T)*value/maximum;
  const ticks=[0,.25,.5,.75,1];
  const tickLabel=value=>maximum<.0001?(value===0?'0':value.toExponential(1)):
    maximum>=1000?compactCount(value):fmt(value,scale.digits);
  const label=row=>`${participantName(row.model)} · score ${pct(scores.get(row.model))} · ${measure.label}: ${measure.format(row[metric])}`;
  return `<div class="evolution-scroll" role="region" aria-label="Score and AI complexity comparison" tabindex="0"><svg class="resource-scatter complexity-scatter" data-plot-width="${W}" style="width:${W}px;min-width:${W}px" viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(measure.label)} versus score; score on the horizontal axis">
    <text x="${L}" y="18">${e(measure.label)}</text>
    ${scale.ticks.map(tick=>`<line x1="${L}" x2="${R}" y1="${y(tick)}" y2="${y(tick)}" stroke="var(--border)"/><text x="${L-10}" y="${y(tick)+4}" text-anchor="end">${e(tickLabel(tick))}</text>`).join('')}
    ${ticks.map(tick=>`<text x="${x(tick)}" y="${B+22}" text-anchor="middle">${pct(tick)}</text>`).join('')}
    <text x="${(L+R)/2}" y="${H-10}" text-anchor="middle">Match score (%)</text>
    ${rows.map(row=>`<circle cx="${x(scores.get(row.model))}" cy="${y(row[metric])}" r="6" fill="${overviewColor(row.model)}" stroke="white" stroke-width="1.5" tabindex="0" aria-label="${e(label(row))}" data-chart-model="${e(row.model)}" data-chart-label="${e(label(row))}"/>`).join('')}</svg></div>
    <p class="chart-scroll-hint" hidden>Scroll horizontally to see the full score range.</p>
    <div class="chart-legend">${rows.map(row=>`<span tabindex="0" data-chart-model="${e(row.model)}" data-chart-label="${e(label(row))}"><i class="dot" style="background:${overviewColor(row.model)}"></i>${e(participantName(row.model))}</span>`).join('')}</div>
    ${rows.length<data.complexity.length?`<p class="chart-note">${countLabel(data.complexity.length-rows.length,'model')} with a missing score or measurement omitted from this chart.</p>`:''}`;
}
function aiComplexity(d,data) {
  const metric=COMPLEXITY_MEASURES[S.complexityMetric]?S.complexityMetric:'operations_per_turn';
  const measure=COMPLEXITY_MEASURES[metric];
  const scores=new Map(data.models.map(row=>[row.model,row.score]));
  const score=model=>pct(scores.get(model)??null);
  const rows=data.complexity.filter(row=>Number.isFinite(row[metric]))
    .sort((a,b)=>b[metric]-a[metric]||participantName(a.model).localeCompare(participantName(b.model)));
  const maximum=Math.max(0,...rows.map(row=>row[metric]))||1;
  const head=`<div class="overview-section-head"><div><h2>AI complexity - ${e(competitionDisplayName())}</h2><p class="chart-subtitle">${e(scoreBasisLabel())}</p></div>${chartActions()}</div><div class="chart-toolbar"><label class="field">Display<select data-complexity-view aria-label="AI complexity display"><option value="bars" ${S.complexityView!=='points'?'selected':''}>Bars</option><option value="points" ${S.complexityView==='points'?'selected':''}>XY · score on X</option></select></label><label class="field">Measure<select data-complexity-metric aria-label="AI complexity measure">${Object.entries(COMPLEXITY_MEASURES).map(([id,item])=>`<option value="${id}" ${id===metric?'selected':''}>${e(item.label)}</option>`).join('')}</select></label></div>`;
  if(!data.complexity.length)return `<section class="overview-card" id="ai-complexity" data-chart-key="complexity:${e(S.run)}">${head}<div class="overview-empty">No engine operations or submitted code in this selection yet.</div></section>`;
  const runtime=metric.startsWith('operations')||metric==='limit_hits_per_fight';
  const bars=rows.length?`<div class="complexity-bars" role="list">${rows.map(row=>{
    const color=overviewColor(row.model),value=measure.format(row[metric]);
    const detail=runtime?`${fmt(row.fights)} fights`:`${row.strategies} ${row.strategies===1?'strategy':'strategies'}${row.strategies>1&&metric==='lines'?` · ${row.lines_min}–${row.lines_max}`:''}`;
    const label=`${participantName(row.model)} · ${measure.label} ${value} · ${detail} · score ${score(row.model)}`;
    return `<div class="complexity-row" role="listitem" data-chart-model="${e(row.model)}" data-chart-label="${e(label)}" tabindex="0"><span class="complexity-name">${overviewSwatch(color)}${e(participantName(row.model))}</span><div class="workspace-bar-track"><span style="width:${100*row[metric]/maximum}%;background:${color}"></span></div><b>${e(value)}</b><small>${e(detail)} · score ${score(row.model)}</small></div>`;
  }).join('')}</div>`:'<div class="overview-empty">No measurement for this measure in the selection.</div>';
  const details=table(['Model','Score','Ops / turn','Ops / fight','Limit hits / fight','Measured fights','Lines of code','Functions','Files','Strategies'],
    [...data.complexity].sort((a,b)=>(scores.get(b.model)??-1)-(scores.get(a.model)??-1)).map(row=>`<tr><td title="${e(row.model)}">${e(participantName(row.model))}</td><td>${score(row.model)}</td><td>${compactCount(row.operations_per_turn)}</td><td>${compactCount(row.operations_per_fight)}</td><td>${row.limit_hits_per_fight==null?'—':fmt(row.limit_hits_per_fight,2)}</td><td>${fmt(row.fights)}</td><td>${row.lines==null?'—':fmt(row.lines,0)+(row.strategies>1?` <small>${row.lines_min}–${row.lines_max}</small>`:'')}</td><td>${row.functions==null?'—':fmt(row.functions,1)}</td><td>${row.files==null?'—':fmt(row.files,1)}</td><td>${row.strategies}</td></tr>`));
  const plot=S.complexityView==='points'?complexityScatter(data,metric,chartPlotWidth($('#complexity-plot'),340)):bars;
  return `<section class="overview-card" id="ai-complexity" data-chart-key="complexity:${e(S.run)}:${metric}">${head}<div id="complexity-plot">${plot}</div>${chartMethod(`<p>How much the submitted AIs compute and how large their code is. Engine operations are counted by the LeekScript engine for the whole team over the completed fights of this selection, then divided by fight turns or by fights. Lines of code exclude blank lines and comments and cover the entrypoint and the files it includes; values average each model's submitted strategies.</p>`,'Complexity measures')}<details class="overview-details"><summary>All complexity measures by model</summary>${details}</details><small class="muted">Operations also depend on the opponent and on fight length. Operation-limit hits count turns where an AI exhausted its per-turn budget. Fixed references have no LLM-written code, so only their operations appear.</small></section>`;
}
function overviewFilters(d,data) {
  const options=(rows,value)=>rows.map(([id,label])=>`<option value="${e(id)}" ${id===value?'selected':''}>${e(label)}</option>`).join('');
  const referenceView=data.scope.source==='references';
  const references=(d.reference_evaluation?.selected?.length||referenceView)
    ? `<label class="check"><input type="checkbox" data-overview-filter="referenceView" ${referenceView?'checked':''}>Include evaluation references</label>` : '';
  const source=referenceView?'competition':data.scope.source;
  return `<div class="overview-filters" role="group" aria-label="Chart options">${references}${scoreOpponentSelector()}<label>Matches<select data-overview-filter="source" aria-label="Overview matches" ${referenceView?'disabled':''}>${options([['competition','Tournament'],['evaluation','Fixed baseline (unscored)'],['progression','Previous-round comparisons (unscored)']],source)}</select></label><span class="overview-scope">${fmt(fightCount(data.selected))} fights · ${data.models.length} candidates</span></div>`;
}

function chartAction(label, action, path,disabled=false) {
  return `<button type="button" class="button chart-action" ${disabled?'disabled':''} data-action="${action}" aria-label="${e(label)}" title="${e(label)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">${path}</svg></button>`;
}
function chartFullScreenButton() {
  const label=document.fullscreenElement||$('.chart-expanded')?'Exit full screen':'Full screen';
  return chartAction(label,'expand-chart','<path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5"/>');
}
function chartActions(exportDisabled=false) {
  return `<div class="chart-actions" role="group" aria-label="Chart actions">${chartFullScreenButton()}${chartAction('Export PNG','export-chart','<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',exportDisabled)}</div>`;
}
function labelFullscreenButton(button,label) {
  button.setAttribute('aria-label',label);button.title=label;
}

function competitionChartContext(detail, run, {includeCoverage=true}={}) {
  const config=detail.metadata.config;
  const name=chartRunName(run)||config?.name||detail.metadata.manifest?.name;
  if(!config)return name?[name]:[];
  const observed=detail.sessions.reduce((latest,session)=>session.submission?Math.max(latest,(session.generation||0)+1):latest,0);
  const planned=config.generations;
  const rounds=observed&&planned>observed?`${observed}/${planned} rounds`:
    observed?`${observed} ${observed===1?'round':'rounds'}`:
    planned?`${planned} planned ${planned===1?'round':'rounds'}`:'';
  const teamSize=config.scenario?.team_size;
  const format=teamSize?(config.scenario.team_selection?`≤${teamSize} leeks/team`:`${teamSize}v${teamSize}`):'';
  return [name,...(includeCoverage?[rounds,config.replicates?`${config.replicates} ${config.replicates===1?'rep':'reps'}/model`:'']:[]),format].filter(Boolean);
}
async function downloadChart(node) {
  const chart=node.closest('.resource-chart,.overview-card,.comparison-chart,.workspace-chart');
  if(!chart)return;
  const heading=chart.querySelector('.overview-section-head h2,.overview-section-head h3,.panel-title h2,.panel-title h3')?.textContent.trim();
  let title=chart.classList.contains('comparison-chart')?`Scores across competitions · ${heading}`:
    chart.querySelector('#overview-evolution-chart')&&chart.id!=='results-progression'?'Scores by round':heading||'Arena chart';
  if(chart.classList.contains('workspace-chart'))title='Overall match score';
  if(chart.classList.contains('resource-chart')&&!chart.dataset.comparisonExportContext) {
    const metric=S.resourceMetric||'cost';
    title=chart.querySelector('.resource-bar-list')?`Match score per ${metric==='cost'?'US dollar':RESOURCE_UNITS[metric]}`:
      `Match score vs. ${RESOURCE_LABELS[metric].toLowerCase()}`;
  }
  const context=[];
  if(S.view==='run'&&S.detail) {
    const competition=competitionChartContext(S.detail,S.run,{includeCoverage:chart.id!=='results-confrontations'});
    if(['results-confrontations','results-ranking'].includes(chart.id)&&competition[0]===competitionDisplayName())competition.shift();
    context.push(...competition);
    if(overviewSettings().scoreOpponent&&chart.id!=='results-confrontations')context.push(scoreBasisLabel());
    const scope=runScope();
    if(scope.model)context.push(participantName(scope.model));
    if(scope.round)context.push(`Round ${scope.round}`);
    if(scope.track)context.push({initial:'Initial strategy',feedback:'With feedback',control:'Without feedback'}[scope.track]);
    if(scope.replicate)context.push(`Repetition ${scope.replicate}`);
    if(chart.querySelector('.overview-ranking,#overview-evolution-chart,.resource-scatter,.resource-bar-list')
      || chart.id==='fight-lengths' || (chart.id==='repetition-variance'&&(S.repetitionMetric||'score')==='score')
      || (chart.id==='learning-progress'&&overviewSettings().progressionMode==='score_change')) {
      const view=overviewSettings();
      context.push(chart.id==='results-progression'&&['reference_score','reference_gain'].includes(view.progressionMode)?'Fixed reference evaluations only':
        {competition:'Tournament',references:'Tournament + evaluation references',evaluation:'Fixed baseline',progression:'Previous-round comparison'}[view.source]);
    }
  } else if(S.view==='group') {
    context.push(S.group.name,S.group.groups.join(' against '));
  } else if(S.view==='workspaces') {
    const group=S.workspaceSummary?.groups[S.workspaceGroup||0];
    const run=group?.runs.length===1?group.runs[0]:null;
    context.push((run&&chartRunName(run))||workspaceName(S.workspace));
    if(group)context.push(workspaceStage(group.stage));
  }
  node.disabled=true;
  try {
    await exportChartPng(chart,{
      title,context:context.filter(Boolean),caption:chartExportCaption(chart),
      name:[title,context[0]].filter(Boolean).join(' - '),
    });
    toast('Chart exported as PNG.');
  } finally {
    node.disabled=false;
  }
}
function chartExportCaption(chart) {
  const score='Match score = (wins + ½ draws) ÷ fights.';
  if(chart.classList.contains('comparison-chart'))return 'Equal-weight mean of complete conversations against the same fixed opponents. Missing results are left blank.';
  if(chart.id==='ai-complexity')return chart.querySelector('.complexity-scatter')
    ?'X: match score (0–100%). Y: the selected complexity measure. One point per model, using the current match and strategy selection. Missing scores or measurements are omitted.'
    :'Selected complexity measure by model, using the current match and strategy selection.';
  if(chart.id==='cost-to-beat')return `${chart.dataset.goalMetric==='time'?'Summed preparation time':chart.dataset.goalMetric==='cost'?'Estimated API spend':'Cumulative preparation resources'} through the first successful round, all tracks/repetitions and recorded attempts. Unreached = total so far; + = partial.`;
  if(chart.id==='model-usage-cost')return 'Estimated preparation cost in USD.';
  if(chart.id==='model-usage-tokens')return 'Input + output tokens used during preparation.';
  if(chart.querySelector('.overview-matrix')) {
    return 'W = wins · D = draws · L = losses.';
  }
  if(chart.id==='results-progression') {
    const mode=overviewSettings().progressionMode||'match_score';
    if(mode==='reference_score')return 'Candidate score against fixed reference scripts only: (wins + ½ draws) ÷ completed fights. Frozen LLM versions and tournament opponents are excluded.';
    if(mode==='reference_gain')return 'Change in reference-only score, in percentage points, from the first complete comparable round (same reference versions, seeds, rules and repetitions). Incomplete rounds have no gain.';
    if(mode==='score_change')return 'Change in the selected match-category score from the previous round, in percentage points. Opponents may change.';
    if(mode!=='match_score')return `${PROGRESSION_MODES.find(([id])=>id===mode)?.[1]}. Net wins = (wins − losses) ÷ completed fights. Zero is parity.`;
  }
  if(chart.querySelector('.overview-ranking,.workspace-bars,#overview-evolution-chart'))return score;
  if(chart.querySelector('.resource-bar-list'))return resourceEfficiencyCaption(chart.querySelector('[data-resource-axis]')?.value);
  switch(chart.id) {
    case 'learning-progress': {
      const mode=chart.querySelector('[data-learning-mode]')?.value;
      const comparison={
        own_initial:'Against each model’s Round 1 strategies.',
        own_previous:'Against each model’s previous-round strategies.',
        previous_pool:'Against the previous-round model pool.',
      }[mode];
      return comparison?comparison+' Net wins = (wins − losses) ÷ fights.':
        'Change in match score from the previous round, in percentage points.';
    }
    case 'repetition-variance':
      return 'Dots = repetitions · Box = middle 50% · Line = range · Vertical bar = median · Diamond = mean.';
    case 'strategy-lineages': {
      const controls=chart.querySelector('.lineage-chart circle[fill="#fff"]:not(.chart-hidden)');
      return 'Each point is a strategy and lines connect it to its parents. '+score+
        (controls?' Hollow points mark strategies developed without feedback.':'');
    }
    case 'fight-lengths':
      return 'Distribution of fight lengths in turns.';
    case 'overview-errors':
      return 'Share of tool calls or compilation checks that failed.';
    default:
      return '';
  }
}
async function toggleChartFullScreen(node) {
  const chart=node.closest('.resource-chart,.overview-card,.comparison-chart,.workspace-chart,.conversation-panel');
  if(document.fullscreenElement){await document.exitFullscreen();return;}
  if(!chart)return;
  if(chart.classList.contains('chart-expanded')){chart.classList.remove('chart-expanded');document.body.classList.remove('chart-focus-open');labelFullscreenButton(node,'Full screen');requestAnimationFrame(applyChartVisibility);return;}
  try {if(chart.requestFullscreen){await chart.requestFullscreen();return;}} catch(error) { /* Use in-page focus when fullscreen is unavailable. */ }
  chart.classList.add('chart-expanded');document.body.classList.add('chart-focus-open');labelFullscreenButton(node,'Exit full screen');requestAnimationFrame(applyChartVisibility);
}
document.addEventListener('fullscreenchange',()=>{
  for(const button of $$('[data-action="expand-chart"]'))labelFullscreenButton(button,document.fullscreenElement?'Exit full screen':'Full screen');
  requestAnimationFrame(applyChartVisibility);
});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
  for(const chart of $$('.chart-expanded'))chart.classList.remove('chart-expanded');
  document.body.classList.remove('chart-focus-open');
  if(!document.fullscreenElement)for(const button of $$('[data-action="expand-chart"]'))labelFullscreenButton(button,'Full screen');
  requestAnimationFrame(applyChartVisibility);
});
function referenceLabel(id) {
  return String(id).replace(/@[a-f0-9]{12}$/, '');
}
function rankingModels(data) {return [...new Set(data.models.map(row=>referenceLabel(row.model)))];}
function rankingVisibleRows(data) {
  const hidden=new Set(overviewSettings().rankingHidden||[]);
  return data.models.filter(row=>!hidden.has(referenceLabel(row.model)));
}
function rankingVisibility(data) {
  const models=rankingModels(data),hidden=new Set(overviewSettings().rankingHidden||[]);
  return `<details class="matrix-visibility ranking-visibility"><summary class="button">Models · ${models.filter(id=>!hidden.has(id)).length} / ${models.length} shown</summary><div><div class="actions">${btn('Show all','ranking-show-all')}${btn('Hide all','ranking-hide-all')}</div><div class="matrix-model-list">${models.map(id=>`<label class="check"><input type="checkbox" name="ranking-model" value="${e(id)}" ${hidden.has(id)?'':'checked'}><span>${e(participantName(id))}</span></label>`).join('')}</div><small>Hides ranking rows and their PNG export. Rank numbers and scores stay unchanged.</small></div></details>`;
}
function rankingOpponentLabel(scope) {
  if(scope.scoreOpponent)return 'Against '+participantName(scope.scoreOpponent);
  return {competition:'Against other models',evaluation:'Against evaluation references',references:'Against models and evaluation references',progression:'Against previous-round strategies'}[scope.source]||'Against selected opponents';
}
function rankingPanel(data) {
  const shown=rankingVisibleRows(data),total=rankingModels(data).length,opponents=rankingOpponentLabel(data.scope);
  return `<section class="overview-card" id="results-ranking" data-ranking-export-context="${e(opponents)}"><div class="overview-section-head"><div><h2>Model ranking - ${e(competitionDisplayName())}</h2><p class="chart-subtitle">${e(opponents)}</p></div>${chartActions(!shown.length)}</div><div class="chart-toolbar">${total?rankingVisibility(data):''}<label class="check"><input type="checkbox" data-overview-filter="compactRanking" ${data.scope.compactRanking?'checked':''}>Compact</label></div>${overviewRanking(data)}</section>`;
}
function refreshRanking() {
  clearChartHover();LiveDOM.replace($('#results-ranking'),rankingPanel(overviewData(S.detail)));
  const hidden=new Set(overviewSettings().rankingHidden||[]);
  for(const input of $$('[name="ranking-model"]'))input.checked=!hidden.has(input.value);
}
function overviewRanking(data) {
  if (!data.models.length)return '<div class="overview-empty">No scored matches in this selection.</div>';
  const visible=rankingVisibleRows(data);
  if(!visible.length)return '<div class="overview-empty">All models are hidden. Open Models to show them again.</div>';
  const resultLink=(row,outcome,value)=>`<a href="#${query({view:'run',run:S.run,tab:'matches',...scopeURL(),kind:data.scope.source,entrant_model:row.model,opponent_model:data.scope.scoreOpponent||undefined,round:data.scope.round,outcome,scored:'1',exclude_same_model:data.scope.source==='progression'?undefined:'1'})}">${value}</a>`;
  const compact=data.scope.compactRanking;
  const methodology=`<p>${data.scope.scoreOpponent?'Only fights against '+e(participantName(data.scope.scoreOpponent))+' enter these scores. All recorded versions in the selected match category are pooled. ':''}${data.scope.source==='references'?'Scores combine tournament fights and fights against evaluation references.':data.scope.source==='progression'?'Against previous-round versions, including the same model.':'Against other models only.'} Click a result to inspect its fights. Counts are appearances across selected submitted versions: fixed references have fewer repetitions. Cache reuse counts as a completed scheduled fight. Score = (wins + ½ draws) ÷ completed fights.</p>`;
  return `<ol class="overview-ranking${compact?' compact':''}">${visible.map(r=>{
    const versions=new Set(data.selected.filter(v=>v.match.result.status==='completed').flatMap(v=>v.entries.filter(item=>item.model===r.model).map(item=>item.id))).size;
    const rank=r.score==null?'—':data.models.findIndex(row=>row.score===r.score)+1;
    return `<li data-rank="${rank}"><span class="overview-rank">${rank}</span><div class="overview-rank-body"><div><strong title="${e(r.model)}">${overviewSwatch(overviewColor(r.model))}${e(participantName(r.model))}</strong><span>${resultLink(r,'completed',pct(r.score))}</span></div><div class="overview-bar"><span style="width:${100*(r.score||0)}%;background:${overviewColor(r.model)}"></span></div><div class="rank-evidence"><span>${fmt(r.completed)} fights</span><span>${countLabel(versions,'strategy version')}</span></div><small class="rank-outcomes">${resultLink(r,'win',r.wins+'W')} · ${resultLink(r,'draw',r.draws+'D')} · ${resultLink(r,'loss',r.losses+'L')}${r.failures?` · ${resultLink(r,'failure',r.failures+' failed')}`:''}${data.selected.some(v=>v.entries.some(item=>item.model===r.model)&&v.match.result.reference_cache?.hit)?' · includes cached fights':''}</small></div></li>`;
  }).join('')}</ol><p class="chart-note">Small score gaps need context: compare fight counts and <button class="text-action" data-action="show-analysis" data-analysis="analysis-variability">repetition variability</button>.</p>${chartMethod(methodology,'Scoring & counting fights')}`;
}

// A fixed light-to-dark ladder, independent of measured scores and entrant order.
const REFERENCE_COLORS = new Map([
  ['passive','#93cda0'],
  ['evasive','#72b783'],
  ['turret','#52a065'],
  ['single-shot','#37864e'],
  ['rush','#236a3a'],
  ['human-weapon','#114d2b'],
]);
let overviewPalette={};
function overviewReferenceLevels(detail, includeUnclassified=false) {
  const levels=new Map([...REFERENCE_COLORS].map(([level])=>['fixed-'+level,level]));
  for(const row of [...(detail?.metadata.config?.models||[]), ...(detail?.metadata.manifest?.strategies||[])]) {
    const level=row.strategy?.origin?.reference||row.origin?.reference;
    if(level)levels.set(row.origin?.variant||row.id,level);
    else if(includeUnclassified&&row.provider==='mock')levels.set(row.id,'other');
  }
  for(const row of detail?.reference_evaluation?.opponents||[]) {
    const level=row.reference||S.boot?.participants?.find(model=>model.spec.id===row.label)?.spec.strategy?.origin?.reference;
    if(level||includeUnclassified)levels.set(row.id,level||'other');
  }
  return levels;
}
function orderCandidates(rows, modelOf, compare, {run=S.view==='run'?S.run:null,references=overviewReferenceLevels(S.view==='run'?S.detail:null,true)}={}) {
  const saved=run?S.boot?.chart_colors?.run_candidate_orders?.[run]||[]:[];
  const positions=new Map(saved.map((id,index)=>[id,index]));
  const levels=new Map([...REFERENCE_COLORS.keys()].map((level,index)=>[level,index+1]));
  const difficulty=id=>references.has(id)?levels.get(references.get(id))??levels.size+1:0;
  return [...rows].sort((a,b)=>{
    const left=modelOf(a),right=modelOf(b);
    return (positions.get(left)??saved.length)-(positions.get(right)??saved.length)||
      difficulty(left)-difficulty(right)||(compare?compare(a,b):participantName(left).localeCompare(participantName(right)))||
      left.localeCompare(right);
  });
}
function overviewColor(model) {
  const settings=S.boot?.chart_colors, providers=S.boot?.providers;
  if(!overviewPalette.colors || overviewPalette.matches!==S.overviewMatches || overviewPalette.detail!==S.detail ||
      overviewPalette.settings!==settings || overviewPalette.providers!==providers) {
    const references=overviewReferenceLevels(S.detail);
    const specs=new Map((S.detail?.metadata.config?.models||[]).map(model=>[model.id,model]));
    const catalog=new Map((S.boot?.participants||[]).map(({spec})=>[spec.id,spec]));
    const names=[...new Set([...specs.keys(),...(S.overviewMatches||[]).flatMap(m=>m.sides.map(id=>overviewIdentity(id).model))])].sort();
    const colors=new Map(names.filter(name=>!references.has(name)).map((name,i)=>[
      name,configuredChartColor(name,specs.get(name)||catalog.get(name),S.run)||seriesColor(i),
    ]));
    // The green ladder is for built-in references; each saved strategy gets its own color after the models.
    let next=colors.size;
    for(const [id,level] of references)colors.set(id,configuredChartColor(id,null,S.run)||REFERENCE_COLORS.get(level)||(level==='saved'?seriesColor(next++):REFERENCE_COLORS.get('turret')));
    overviewPalette={matches:S.overviewMatches,detail:S.detail,settings,providers,colors,references};
  }
  return overviewPalette.colors.get(model)||seriesColor(0);
}
function overviewSwatch(color) {
  return `<i class="overview-swatch" style="background:${color}" aria-hidden="true"></i>`;
}
function referenceSwatch(model) {
  const color=overviewColor(model);
  return overviewPalette.references?.has(model) ? overviewSwatch(color) : '';
}
function overviewEvolutionMode(data) {
  const selected=overviewSettings().evolution;
  if(selected==='bars'||selected==='lines')return selected;
  return new Set(data.history.map(row=>row.generation)).size>3||new Set(data.history.map(row=>row.model)).size>4?'lines':'bars';
}
function overviewEvolution(data) {
  const mode=overviewEvolutionMode(data);
  const matches={
    competition:'Tournament fights between different models. Fights between repetitions of the same model are excluded here.',
    references:'Tournament fights between different models plus fights against the selected evaluation references.',
    evaluation:'Fights against the fixed baseline.',
    progression:'Fights against previous-round strategies.',
  };
  return `<div class="evolution-view"><div id="overview-evolution-chart">${mode==='lines'?overviewEvolutionLines(data):overviewEvolutionBars(data)}</div>
    <p class="chart-note">${mode==='lines'?'Follow each model across rounds.':'Compare models within each round.'} ${data.scope.source==='competition'?'Opponents can change between rounds.':''}</p>${chartMethod(`<p>Each bar or point pools completed fights across the selected repetitions for one participant and feedback track, when applicable. Score = (wins + ½ draws) ÷ completed fights. ${e(matches[data.scope.source]||matches.competition)}</p>`,'Reading progression')}</div>`;
}
// Reference strategies never evolve: their two "tracks" are the same frozen
// code, so charts show one series combining both.
function isReferenceModel(model) {
  if(String(model).startsWith('fixed-')||referenceLabel(model)!==model)return true;
  return (S.detail?.metadata.config?.models||[]).some(row=>row.id===model&&row.provider==='mock');
}
function mergedReferenceRow(rows,model,round) {
  const parts=['control','feedback','reference'].map(condition=>rows.get(JSON.stringify([model,round,condition]))).filter(Boolean);
  if(!parts.length)return null;
  if(parts.length===1||parts.some(row=>row.wins===undefined))return {...parts[0],condition:'reference'};
  const sum=key=>parts.reduce((total,row)=>total+(row[key]||0),0);
  const wins=sum('wins'),draws=sum('draws'),losses=sum('losses'),completed=wins+draws+losses;
  return {...parts[0],condition:'reference',wins,draws,losses,failures:sum('failures'),completed,score:completed?(wins+.5*draws)/completed:null,tooltip:null};
}
function evolutionTrackNote(conditions, lines=false) {
  const feedback=conditions.has('feedback'), control=conditions.has('control');
  if(feedback&&control)return lines
    ? '<div class="evolution-track-key">Solid: with feedback · Dashed: without feedback</div>'
    : '<div class="evolution-track-key"><span><i class="track-swatch"></i>With feedback</span><span><i class="track-swatch pale"></i>Without feedback</span></div>';
  if(feedback||control)return `<small class="muted">${feedback?'With feedback':'Without feedback'}</small>`;
  return '';
}
function overviewEvolutionBars(data) {
  if(!data.history.some(row=>row.score!=null))return '<div class="overview-empty">Evolution appears as rounds finish.</div>';
  const models=orderCandidates(new Set(data.history.map(row=>row.model)),id=>id);
  const rounds=[...new Set(data.history.map(row=>row.generation))].sort((a,b)=>a-b);
  const gap=24,L=data.signed?70:42,R=12,T=20,B=210,H=255;
  const available=Math.max(320,Math.min(1200,$('#overview-evolution-chart')?.clientWidth||($('#main')?.clientWidth||innerWidth)-96));
  const band=Math.max(12,Math.min(22,Math.floor((available-L-R-rounds.length*gap)/(rounds.length*models.length))));
  const groupWidth=Math.max(60,models.length*band),W=Math.max(available,L+R+rounds.length*(groupWidth+gap));
  const step=(W-L-R)/rounds.length,min=data.signed?-1:0,max=1,y=score=>B-(B-T)*(score-min)/(max-min),origin=y(0);
  const ticks=data.signed?[-1,-.5,0,.5,1]:[0,.25,.5,.75,1];
  const rows=new Map(data.history.map(row=>[JSON.stringify([row.model,row.generation,row.condition]),row]));
  const tracks=['control','feedback'].filter(track=>data.history.some(row=>row.condition===track));
  const shownConditions=new Set();
  const marks=rounds.map((round,index)=>{
    const groups=models.map(model=>{
      const reference=round>0&&isReferenceModel(model)&&!data.signed;
      const conditions=round===0?['initial']:reference?['reference']:tracks;
      const bars=conditions.map(condition=>({condition,row:condition==='reference'
        ?mergedReferenceRow(rows,model,round):rows.get(JSON.stringify([model,round,condition]))}))
        .filter(({row})=>row?.score!=null);
      return {model,bars};
    }).filter(({bars})=>bars.length);
    const start=L+index*step+(step-groups.length*band)/2;
    return `<text data-bar-round-label="${round}" x="${L+(index+.5)*step}" y="${B+25}" text-anchor="middle">Round ${round+1}</text>`+groups.map(({model,bars},slot)=>{
      const color=overviewColor(model);
      return bars.map(({condition,row},barIndex)=>{
        shownConditions.add(condition);
        const {width,offset}=groupedBarSlot(band,bars.length,barIndex),x=start+slot*band+offset;
        const versions=condition!=='reference'&&row.strategy_count!=null?` · ${countLabel(row.strategy_count,'strategy version')}`:'';
        const label=row.tooltip||`${participantName(model)} · ${condition==='reference'?`Round ${round+1} · fixed reference`:overviewRound(condition,round)} · ${pct(row.score)} · ${row.wins}W / ${row.draws}D / ${row.losses}L · ${row.completed} fights${versions}`;
        return `<rect data-bar-round="${round}" data-bar-condition="${condition}" x="${x}" y="${Math.min(y(row.score),origin)-(row.score===0?2:0)}" width="${width}" height="${Math.max(2,Math.abs(origin-y(row.score)))}" fill="${color}" fill-opacity="${condition==='control'?.35:1}" stroke="${color}" stroke-width=".6" tabindex="0" aria-label="${e(label)}" data-chart-model="${e(model)}" data-chart-label="${e(label)}"/>`;
      }).join('');
    }).join('');
  }).join('');
  return `<div class="chart-filterable" data-chart-key="${e(data.chartKey||'evolution:'+S.run)}"><div class="evolution-scroll" role="region" aria-label="Evolution by round" tabindex="0"><svg data-bar-layout="grouped" data-bar-left="${L}" data-bar-right="${R}" data-bar-available="${available}" class="overview-evolution evolution-bars" style="min-width:${W}px" viewBox="0 0 ${W} ${H}" role="img" aria-label="Model scores grouped by round">${ticks.map(value=>`<line data-bar-grid x1="${L}" x2="${W-R}" y1="${y(value)}" y2="${y(value)}" stroke="#e0e7e4"/><text x="${L-7}" y="${y(value)+4}" text-anchor="end">${data.signed?(data.signedUnit==='net_wins'?progressionNet(value):progressionPoints(value)):pct(value)}</text>`).join('')}${data.parity?`<line data-bar-grid x1="${L}" x2="${W-R}" y1="${y(.5)}" y2="${y(.5)}" stroke="#6f8294" stroke-dasharray="4 4"/>`:''}${marks}</svg></div><div class="overview-legend">${models.map(model=>`<span tabindex="0" data-chart-model="${e(model)}"><i style="background:${overviewColor(model)}"></i>${e(participantName(model))}</span>`).join('')}</div>${evolutionTrackNote(shownConditions)}</div>`;
}
function overviewEvolutionLines(data) {
  if (!data.history.some(row=>row.score!=null))
    return '<div class="overview-empty">Evolution appears as rounds finish.</div>';
  const models = orderCandidates(new Set(data.history.map(row=>row.model)),id=>id);
  const conditions=new Set(data.history.filter(row=>row.score!=null&&(data.signed||!isReferenceModel(row.model)))
    .map(row=>row.condition));
  const generations = [...new Set(data.history.map((r) => r.generation))].sort(
    (a, b) => a - b,
  );
  const plotWidth=chartPlotWidth($('#overview-evolution-chart'));
  const width=Math.max(plotWidth,generations.length*48+76),height=260;
  const x = (g) =>
    (data.signed?75:45) +
    (generations.indexOf(g) * (width - (data.signed?115:80))) /
      Math.max(1, generations.length - 1);
  const y = (v) => 210 - ((v-(data.signed?-1:0))/(data.signed?2:1))*186;
  const ticks = generations.filter(
    (g, i) =>
      i === 0 ||
      i === generations.length - 1 ||
      i % Math.max(1, Math.ceil(generations.length / 8)) === 0,
  );
  return `<div class="chart-filterable" data-chart-key="${e(data.chartKey||'evolution:'+S.run)}"><div class="evolution-scroll" role="region" aria-label="Progression by round" tabindex="0"><svg class="overview-evolution" data-plot-width="${plotWidth}" style="width:${width}px;min-width:${width}px" viewBox="0 0 ${width} ${height}" role="img" aria-label="Model scores across strategy rounds">${(data.signed?[-1,-.5,0,.5,1]:[0,.25,.5,.75,1]).map((v) => `<line x1="${data.signed?68:38}" x2="${width - 25}" y1="${y(v)}" y2="${y(v)}" stroke="#e7ebf2"/><text x="0" y="${y(v) + 4}">${data.signed?(data.signedUnit==='net_wins'?progressionNet(v):progressionPoints(v)):pct(v)}</text>`).join("")}${ticks.map((g) => `<text x="${x(g)}" y="238" text-anchor="middle">R${g + 1}</text>`).join("")}${models
    .map((model) => {
      const rows = data.history.filter((r) => r.model === model),
        color = overviewColor(model);
      if (isReferenceModel(model) && !data.signed) {
        const indexed=new Map(rows.map(row=>[JSON.stringify([row.model,row.generation,row.condition]),row]));
        const track=[...new Set(rows.map(row=>row.generation))].sort((a,b)=>a-b)
          .map(round=>round===0?indexed.get(JSON.stringify([model,0,'initial'])):mergedReferenceRow(indexed,model,round)).filter(row=>row?.score!=null);
        return track.map((r,i)=>{const prev=track[i-1];const label=`${participantName(model)} · Round ${r.generation+1} · fixed reference · ${pct(r.score)} (${r.completed} appearances)`;
          return `${prev&&r.generation===prev.generation+1?`<path d="M${x(prev.generation)},${y(prev.score)} L${x(r.generation)},${y(r.score)}" fill="none" stroke="${color}" stroke-width="2" data-chart-model="${e(model)}" data-chart-label="${e(participantName(model))} · fixed reference"/>`:''}<circle cx="${x(r.generation)}" cy="${y(r.score)}" r="4" fill="${color}" tabindex="0" aria-label="${e(label)}" data-chart-model="${e(model)}" data-chart-label="${e(label)}"><title>${e(label)}</title></circle>`;}).join('');
      }
      return [...new Set(rows.filter(row=>row.condition!=="initial").map(row=>row.condition))].concat(rows.every(row=>row.condition==="initial")?["initial"]:[])
        .map((condition,trackIndex) => {
          const track = rows
            .filter(
              (r) => r.condition === "initial" || r.condition === condition,
            )
            .sort((a, b) => a.generation - b.generation);
          return track
            .map((r, i) => {
              if (r.score == null) return "";
              const prev = track[i - 1];
              const versions=r.strategy_count!=null?` · ${countLabel(r.strategy_count,'strategy version')}`:'';
              const label=r.tooltip||`${participantName(model)} · ${overviewRound(r.condition,r.generation)} · ${pct(r.score)} · ${r.completed} fights${versions}`;
              return `${prev?.score != null && r.generation===prev.generation+1 ? `<path d="M${x(prev.generation)},${y(prev.score)} L${x(r.generation)},${y(r.score)}" fill="none" stroke="${color}" stroke-width="2" data-chart-model="${e(model)}" data-chart-label="${e(participantName(model))} · ${condition==='control'?'No feedback':'With feedback'}" ${condition === "control" ? 'stroke-dasharray="4 4"' : ""}/>` : ""}${r.condition==='initial'&&trackIndex>0?'':`<circle cx="${x(r.generation)}" cy="${y(r.score)}" r="4" fill="${color}" tabindex="0" aria-label="${e(label)}" data-chart-model="${e(model)}" data-chart-label="${e(label)}"><title>${e(label)}</title></circle>`}`;
            })
            .join("");
        })
        .join("");
    })
    .join(
      "",
    )}</svg></div><div class="overview-legend">${models.map((model) => `<span tabindex="0" data-chart-model="${e(model)}"><i style="background:${overviewColor(model)}"></i>${e(participantName(model))}</span>`).join("")}</div>${evolutionTrackNote(conditions,true)}</div>`;
}
const PROGRESSION_MODES=[['match_score','Score by round · selected matches'],['reference_score','Score vs fixed references only'],['reference_gain','Gain vs fixed references · comparable baseline'],['own_initial','Against own Round 1'],['own_previous','Against own previous round'],['previous_pool','Against previous-round LLM pool'],['score_change','Score change in selected category']];
const progressionNet=value=>value==null?'N/A':`${value>0?'+':''}${fmt(value*100,1)}%`;
const progressionPoints=value=>value==null?'N/A':`${value>0?'+':''}${fmt(value*100,1)} pp`;
function progressionChartData(d) {
  const mode=overviewSettings().progressionMode||'match_score';
  return mode==='match_score'?overviewData(d):learningChartData(learningProgressionData(d,mode),mode);
}
function progressionComparisonLabel(scope,mode) {
  const label=PROGRESSION_MODES.find(([id])=>id===mode)?.[1]||PROGRESSION_MODES[0][1];
  return mode==='match_score'?`Score by round · ${rankingOpponentLabel(scope)}`:
    label+(scope.scoreOpponent?' · Against '+participantName(scope.scoreOpponent):'');
}
function progressionPanel(d,data) {
  const saved=overviewSettings().progressionMode;
  const mode=PROGRESSION_MODES.some(([id])=>id===saved)?saved:'match_score';
  const selectedMode=overviewSettings().evolution||'auto',view=overviewSettings().progressionView||'bars';
  const display=mode==='match_score'?`<label class="field">Display<select data-evolution-view aria-label="Evolution display"><option value="auto" ${selectedMode==='auto'?'selected':''}>Automatic</option><option value="bars" ${selectedMode==='bars'?'selected':''}>Grouped bars</option><option value="lines" ${selectedMode==='lines'?'selected':''}>Lines</option></select></label>`:`<label class="field">Display<select data-learning-view aria-label="Learning progress display">${[['bars','Grouped bars'],['lines','Lines'],['latest','Latest values']].map(([id,label])=>`<option value="${id}" ${view===id?'selected':''}>${label}</option>`).join('')}</select></label>`;
  return `<section class="overview-card" id="results-progression" data-comparison-export-context="${e(progressionComparisonLabel(data.scope,mode))}"><div class="overview-section-head"><div><h2>Progression - ${e(competitionDisplayName())}</h2><p class="chart-subtitle">${e(progressionComparisonLabel(data.scope,mode))}</p></div>${chartActions()}</div><div class="chart-toolbar"><label class="field progression-choice">Comparison<select data-learning-mode aria-label="Progression comparison">${PROGRESSION_MODES.map(([id,label])=>`<option value="${id}" ${mode===id?'selected':''}>${e(label)}</option>`).join('')}</select></label>${display}</div>${mode==='match_score'?overviewEvolution(data):learningProgression(d)}</section>`;
}
function learningChartData(data,mode) {
  if(['score_change','reference_score','reference_gain'].includes(mode))return data;
  return {...data,signed:true,signedUnit:'net_wins',parity:false,history:data.history.map(row=>({...row,score:row.score==null?null:2*row.score-1,tooltip:`${participantName(row.model)} · ${overviewRound(row.condition,row.generation)} · Net wins: ${progressionNet(row.score==null?null:2*row.score-1)} · ${row.wins} wins / ${row.draws} draws / ${row.losses} losses · ${row.completed} fights`}))};
}
function learningProgressionData(d,mode) {
  const scope=overviewSettings(),profiles=new Map((d.metadata.config?.models||[]).map(model=>[model.id,model]));
  let history;
  if(mode==='reference_score'||mode==='reference_gain') {
    history=ReferenceProgress.summarize(d,S.overviewMatches||[],{...runScope(),opponent:scope.scoreOpponent||''}).map(row=>({...row,currentScore:row.score,
      score:mode==='reference_gain'?row.gain:row.score,
      tooltip:`${participantName(row.model)} · ${overviewRound(row.condition,row.generation)} · Reference score: ${pct(row.score)} · ${progressionPoints(row.gain)} vs ${row.baselineGeneration==null?'no comparable baseline':'Round '+(row.baselineGeneration+1)} · ${row.completed} fights · ${row.complete?'complete panel':'partial reference coverage; no gain calculated'}`}));
  } else if(mode==='score_change') {
    const all=overviewData(d,{...scope,round:'all',ignoreRound:true,includeInitial:true}).history;
    const indexed=new Map(all.map(row=>[JSON.stringify([row.model,row.generation,row.condition]),row]));
    const comparisons=ReferenceProgress.historical(d,S.overviewMatches||[],{...runScope(),opponent:scope.scoreOpponent||''});
    const expected=comparisons.length?comparisons:all.filter(row=>row.generation>0&&profiles.get(row.model)?.provider!=='mock');
    history=expected.map(identity=>{
      const row=indexed.get(JSON.stringify([identity.model,identity.generation,identity.condition]))||{...identity,score:null,completed:0};
      const previous=indexed.get(JSON.stringify([row.model,row.generation-1,row.generation===1?'initial':row.condition]));
      const initial=indexed.get(JSON.stringify([row.model,0,'initial']));
      const delta=row.score!=null&&previous?.score!=null?row.score-previous.score:null;
      return {...row,score:delta,currentScore:row.score,previousScore:previous?.score??null,initialScore:initial?.score??null,
        totalDelta:row.score!=null&&initial?.score!=null?row.score-initial.score:null,
        relativeChange:row.score!=null&&initial?.score>0?(row.score-initial.score)/initial.score:null,
        tooltip:`${participantName(row.model)} · ${overviewRound(row.condition,row.generation)} · ${progressionPoints(delta)} vs previous round · ${pct(previous?.score)} → ${pct(row.score)} · ${row.completed} current fights`};
    });
  } else {
    history=ReferenceProgress.historical(d,S.overviewMatches||[],{...runScope(),opponent:scope.scoreOpponent||''}).map(row=>({...row,...row[mode],
      tooltip:`${participantName(row.model)} · ${overviewRound(row.condition,row.generation)} · ${pct(row[mode].score)} · ${row[mode].wins}W / ${row[mode].draws}D / ${row[mode].losses}L · ${row[mode].completed} fights against ${row[mode].opponent_versions} versions`}));
  }
  const visible=new Set(d.sessions.filter(session=>!session.withdrawn||session.submission).map(session=>JSON.stringify([session.model,session.generation||0,session.condition||'initial'])));
  history=history.filter(row=>visible.has(JSON.stringify([row.model,row.generation,row.condition]))&&overviewAccept(row,scope));
  if(scope.round.startsWith('stage:')) {
    const selected=new Set(overviewData(d).history.map(row=>JSON.stringify([row.model,row.generation,row.condition])));
    history=history.filter(row=>selected.has(JSON.stringify([row.model,row.generation,row.condition])));
  }
  return {history,chartKey:'learning:'+S.run+':'+mode,signed:mode==='score_change'||mode==='reference_gain',parity:!['score_change','reference_score','reference_gain'].includes(mode)};
}
function learningProgression(d) {
  const scope=overviewSettings(),mode=scope.progressionMode||'own_initial',view=scope.progressionView||'bars',data=learningProgressionData(d,mode);
  const reference=mode==='reference_score'||mode==='reference_gain';
  const descriptions={reference_score:'Completed evaluation fights against fixed reference scripts only. Frozen LLM Round 1 strategies, tournament fights, preparation tests and self-play are excluded.',
    reference_gain:'Reference-only score minus the first comparable round, in percentage points. The baseline uses the same reference versions, seeds, rules and repetitions, within the same feedback track (or the shared initial round). A complete panel on both starting sides is required; incomplete rounds have no gain.',
    own_initial:'Direct comparison with your frozen Round 1 strategy, paired by repetition. Positive bars favor the newer version; negative bars favor the earlier version.',
    own_previous:'Direct comparison with the same repetition and track from the previous round. Zero is parity.',
    previous_pool:'Available fights against previous-round LLM versions, including your own. Fixed reference scripts are excluded. Zero is parity.',
    score_change:'Score at round t minus score at t-1 in the category selected above, in percentage points. Opponent pools and evaluation seeds can change between rounds.'};
  const latest=new Map();for(const row of data.history) {const key=JSON.stringify([row.model,row.condition]);if(!latest.has(key)||latest.get(key).generation<row.generation)latest.set(key,row);}
  const rows=orderCandidates(latest.values(),row=>row.model,
    (a,b)=>participantName(a.model).localeCompare(participantName(b.model))||a.condition.localeCompare(b.condition));
  const measured=data.history.filter(row=>row.score!=null),missing=data.history.length-measured.length;
  const chartData=learningChartData(data,mode);
  const extra=mode==='own_previous'||mode==='previous_pool';
  const enabled=d.roster?.compare_previous_round??d.metadata.config?.compare_previous_round;
  const fixedTarget=scope.scoreOpponent&&scoreOpponentChoices(d).some(row=>row.id===scope.scoreOpponent&&row.reference);
  const needsExtra=extra&&!fixedTarget&&data.history.some(row=>row.generation>=2&&row.score==null&&(!scope.scoreOpponent||mode==='previous_pool'||row.model===scope.scoreOpponent));
  const emptyComparison=scope.scoreOpponent?'No completed comparison against '+participantName(scope.scoreOpponent)+' for this comparison. Change Comparison or clear the Score opponent to view other results.':'No completed comparison for the selected model and round yet.';
  const details=reference
    ?table(['Model','Track','Latest round','Reference-only score','Gain vs baseline','Baseline','Coverage','Completed fights'],rows.map(row=>`<tr><td>${e(participantName(row.model))}</td><td>${e(text(row.condition))}</td><td>R${row.generation+1}</td><td>${pct(row.currentScore)}</td><td>${progressionPoints(row.gain)}</td><td>${row.baselineGeneration==null?'—':'R'+(row.baselineGeneration+1)+' · '+pct(row.baselineScore)}</td><td>${row.complete?'Complete':'Partial / missing'}<small>${row.opponent_versions} references</small></td><td>${row.completed}${row.failures?` · ${row.failures} failed`:''}</td></tr>`))
    :mode==='score_change'
    ?table(['Model','Track','Latest round','Current score','Vs previous round','Since Round 1','Relative to Round 1'],rows.map(row=>`<tr><td title="${e(row.model)}">${e(participantName(row.model))}</td><td>${e(text(row.condition))}</td><td>R${row.generation+1}</td><td>${pct(row.currentScore)}</td><td>${progressionPoints(row.score)}</td><td>${progressionPoints(row.totalDelta)}<small>R1: ${pct(row.initialScore)}</small></td><td>${row.relativeChange==null?'N/A':(row.relativeChange>0?'+':'')+pct(row.relativeChange)}</td></tr>`))
    :table(['Model','Track','Latest round','Head-to-head score','Win / draw / loss','Opponent versions','Completed fights'],rows.map(row=>`<tr><td title="${e(row.model)}">${e(participantName(row.model))}</td><td>${e(text(row.condition))}</td><td>R${row.generation+1}</td><td>${pct(row.score)}</td><td>${row.wins} / ${row.draws} / ${row.losses}</td><td>${row.opponent_versions}</td><td>${row.completed}${row.failures?` · ${row.failures} failed`:''}</td></tr>`));
  return `<div id="learning-progress">${needsExtra&&enabled?'<p class="progression-availability">Previous-round metric collection is enabled. Missing engine fights run after preparation; resume a stopped run to fill gaps.</p>':''}${needsExtra&&!enabled?`<div class="progression-availability">Round 2 reuses existing Round 1 comparisons. To collect comparisons at every later round, including unlimited runs, enable <strong>Also collect current-vs-previous comparisons at every round</strong> in More → Execution & metrics, then resume. ${btn('Execution & metrics','run-metric-collection')}</div>`:''}${missing?`<p class="muted">${missing} round/track observations have no usable comparison yet. Missing values are not scored as zero.</p>`:''}<div id="overview-evolution-chart">${view==='latest'?details:measured.length?view==='lines'?overviewEvolutionLines(chartData):overviewEvolutionBars(chartData):`<div class="overview-empty">${e(emptyComparison)}</div>`}</div>${chartMethod(`<p>${descriptions[mode]} ${!['score_change','reference_score','reference_gain'].includes(mode)?'Net wins (%) = 100 × (wins − losses) / completed fights. For example, 6 wins and 4 losses gives +20%; 4 wins and 6 losses gives −20%. Draws contribute zero. Zero is parity.':''}</p><small class="muted">Completed fights only; model and round filters apply. ${reference?'Reference metrics are independent of the Matches category above; model, round, track and repetition filters still apply. Scores pool completed candidate-side fights; gain stays unknown until the reference panel is complete.':mode==='score_change'?'Changes describe the selected category; they do not establish improvement against fixed opponents.':'Historical comparisons are unscored diagnostics and are not sent as model feedback.'}</small>`, 'Comparison method')}${view!=='latest'&&rows.length?`<details class="overview-details"><summary>Latest values by model and track</summary>${details}</details>`:''}</div>`;
}

function overviewMatchLink(data, who, other, outcome, value, description) {
  const cell = data.matrix.find(
    (row) => row.who === who && row.other === other,
  );
  const ids = [...cell.entrants],
    opponents = [...cell.opponents],
    stages = [...cell.stages];
  // Keep compact, exact legacy links for individual strategies; grouped links retain model and round scope.
  if (
    ids.length === 1 &&
    opponents.length === 1 &&
    stages.length === 1 &&
    (ids[0] !== opponents[0] || data.scope.matrix === "versions")
  )
    return matrixLink(
      stages[0],
      ids[0],
      opponents[0],
      outcome,
      value,
      description,
      data.scope.source,
    );
  const href =
    "#" +
    query({
      view: "run",
      run: S.run,
      tab: "matches",...scopeURL(),
      kind: data.scope.source,
      entrant_model: who,
      opponent_model: other,
      round: data.scope.round,
      outcome,
      scored: "1",
    });
  return `<a href="${e(href)}" aria-label="${e(`${who} vs ${other}: ${description}`)}">${e(value)}</a>`;
}
function matrixModelId(id,data) {return data.scope.matrix==='versions'?scoreOpponentId(id):referenceLabel(id);}
function matrixModels(data) {
  return orderCandidates(new Set(data.matrix.flatMap(row=>[row.who,row.other]).map(id=>matrixModelId(id,data))),id=>id);
}
function matrixVisibility(data) {
  const models=matrixModels(data),hidden=new Set(overviewSettings().matrixHidden||[]);
  return `<details class="matrix-visibility"><summary class="button">Models · ${models.filter(id=>!hidden.has(id)).length} / ${models.length} shown</summary><div><div class="actions">${btn('Show all','matrix-show-all')}${btn('Hide all','matrix-hide-all')}</div><div class="matrix-model-list">${models.map(id=>`<label class="check"><input type="checkbox" name="matrix-model" value="${e(id)}" ${hidden.has(id)?'':'checked'}><span>${e(participantName(id))}</span></label>`).join('')}</div><small>Hides both axes and the PNG export. Scores in other charts stay unchanged.</small></div></details>`;
}
function matrixVisibleRows(data) {
  const hidden=new Set(overviewSettings().matrixHidden||[]);
  return data.matrix.filter(row=>!hidden.has(matrixModelId(row.who,data))&&!hidden.has(matrixModelId(row.other,data)));
}
function matrixCoverage(data) {
  if(!data.matrixSelected)return null;
  const pairs=new Set(matrixVisibleRows(data).map(row=>JSON.stringify([row.who,row.other])));
  const rounds=new Set(),seeds=new Set(),repetitions=new Map(),fixed=overviewReferenceLevels(S.detail);
  let fights=0,failed=0,unknownSeeds=false;
  for(const {match,entries} of data.matrixSelected) {
    const shown=entries.filter(item=>{
      const who=data.scope.matrix==='versions'?item.id:item.model;
      const other=data.scope.matrix==='versions'?match.sides[1-item.side]:overviewIdentity(match.sides[1-item.side]).model;
      return pairs.has(JSON.stringify([who,other]));
    });
    if(!shown.length)continue;
    // Both directions of a matrix pair refer to the same recorded fights.
    const count=match.count??1;fights+=count;
    if(match.result.status!=='completed')failed+=count;
    rounds.add(stageRound(match.stage));
    const observed=match.seeds??(match.seed==null?null:[match.seed]);
    if(!observed?.length)unknownSeeds=true;
    for(const seed of observed||[]) {if(seed==null)unknownSeeds=true;else seeds.add(String(seed));}
    for(const item of shown) {
      if(fixed.has(item.id)||fixed.has(item.model))continue;
      if(!repetitions.has(item.model))repetitions.set(item.model,new Set());
      repetitions.get(item.model).add(Number(item.replicate||0));
    }
  }
  return {fights,failed,rounds:rounds.size,seeds:seeds.size,unknownSeeds,repetitions:[...repetitions.values()].map(values=>values.size)};
}
function matrixCoverageText(data) {
  const coverage=matrixCoverage(data);
  if(!coverage)return 'Comparison results';
  return coverage.fights?`Results from ${countLabel(coverage.rounds,'round')}`:'No visible results';
}
function matrixCoverageDetails(data) {
  const coverage=matrixCoverage(data);
  if(!coverage?.fights)return '';
  const counts=coverage.repetitions,min=counts.length?Math.min(...counts):0,max=counts.length?Math.max(...counts):0;
  const reps=counts.length?(min===max?String(max):`${min}–${max}`):'Fixed strategies';
  const seeds=coverage.unknownSeeds?(coverage.seeds?`${coverage.seeds} known`:'Unavailable'):String(coverage.seeds);
  return `<dl class="matrix-coverage" data-matrix-coverage><div><dt>Repetitions per model</dt><dd>${reps}</dd></div><div><dt>Seeds tested</dt><dd>${seeds}</dd></div></dl>`;
}
function matrixFightTotal(data) {
  const coverage=matrixCoverage(data);
  return `<div class="matrix-total" data-matrix-total title="Recorded fights for visible models; each fight counts once."><strong>${coverage?countLabel(coverage.fights,'fight'):'Fight count unavailable'}</strong>${coverage?.failed?`<small>${coverage.failed} failed</small>`:''}</div>`;
}
function matrixExportContext(data) {
  const coverage=matrixCoverage(data);
  const source={competition:'Tournament results',evaluation:'Reference test results',references:'Tournament and reference results',progression:'Previous-round comparisons'}[data.scope.source]||'Comparison results';
  return source+(coverage?.rounds?` over ${countLabel(coverage.rounds,'round')}`:'');
}
function competitionDisplayName() {return chartRunName(S.run)||S.detail?.metadata.config?.name||S.detail?.metadata.manifest?.name||S.run;}
function refreshMatrix(data=overviewData(S.detail)) {
  clearChartHover();LiveDOM.replace($('#results-confrontations'),confrontationsPanel(data,S.statistics));
  const hidden=new Set(overviewSettings().matrixHidden||[]);
  for(const input of $$('[name="matrix-model"]'))input.checked=!hidden.has(input.value);
}
function syncOverviewControls() {
  const scope=overviewSettings();
  for(const node of $$('[data-overview-filter]')) {
    const key=node.dataset.overviewFilter;
    if(key==='referenceView')node.checked=scope.source==='references';
    else if(node.type==='checkbox')node.checked=!!scope[key];
    else node.value=key==='source'?(scope.source==='references'?'competition':scope.source):(scope[key]||'');
  }
}
function overviewMatrix(data) {
  const original=data.matrix;data={...data,matrix:matrixVisibleRows(data)};
  if(original.length&&!data.matrix.length)return '<div class="overview-empty">All matching pairs are hidden. Open Models to show them again.</div>';
  if (!data.matrix.length)
    return '<div class="overview-empty">Head-to-head results appear after opponents meet.</div>';
  const versionOrder=(a,b)=>{
    const left=overviewIdentity(a),right=overviewIdentity(b);
    return participantName(left.model).localeCompare(participantName(right.model))||
      left.generation-right.generation||left.condition.localeCompare(right.condition)||left.replicate-right.replicate;
  };
  const axisOrder=ids=>data.scope.matrix==='versions'
    ?orderCandidates(new Set(ids),id=>overviewIdentity(id).model,versionOrder)
    :orderCandidates(new Set(ids),id=>id);
  const names = axisOrder(data.matrix.map(r=>r.other));
  const rows = axisOrder(data.matrix.map(r=>r.who));
  const short = participantName;
  const label = (name) => {
    if (data.scope.matrix === "versions" && (S.detail.sessions.some(s=>s.id===name) || S.detail.metadata.manifest?.strategies?.some(s=>s.id===name && s.origin))) {
      const identity=overviewIdentity(name);
      return `<abbr title="${e(strategyName(name))}" tabindex="0">${overviewSwatch(overviewColor(identity.model))}${e(short(identity.model))}<small>${e(overviewRound(identity.condition,identity.generation))} · #${identity.replicate+1}</small></abbr>`;
    }
    return `<abbr title="${e(name)}" tabindex="0">${overviewSwatch(overviewColor(name))}${e(short(name))}</abbr>`;
  };
  const modelOf = (name) => data.scope.matrix === "versions" ? overviewIdentity(name).model : name;
  const head = (name, scope) => `<th scope="${scope}" style="--model-color:${overviewColor(modelOf(name))}">${label(name)}</th>`;
  return `<div class="overview-matrix-wrap" role="region" aria-label="Scrollable head-to-head results" tabindex="0"><table class="overview-matrix" style="min-width:calc(var(--matrix-label-width,148px) + ${names.length * 88}px)" aria-label="Head-to-head results by selected grouping"><thead><tr><th scope="col" class="matrix-axis">Row ↓ vs →</th>${names.map((name) => head(name, "col")).join("")}</tr></thead><tbody>${rows
    .map(
      (who) =>
        `<tr>${head(who, "row")}${names
          .map((other) => {
            const r = data.matrix.find(
              (row) => row.who === who && row.other === other,
            );
            if (!r) return '<td class="overview-no-match" aria-label="No selected matchup">—</td>';
            const relation=r.score==null?'No completed fights':r.score>.5?'Row leads':r.score<.5?'Column leads':'Even';
            const tint=r.score==null?'transparent':`rgba(${r.score>.5?'38,131,106':r.score<.5?'188,59,80':'113,123,145'},${.06+Math.abs((r.score??.5)-.5)*.6})`;
            return `<td style="background:${tint}" title="${e(relation)}" aria-label="${e(who)} against ${e(other)}: ${r.wins} wins, ${r.draws} draws, ${r.losses} losses for ${e(who)}"><div class="overview-cell-score">${overviewMatchLink(data, who, other, "completed", pct(r.score), countLabel(r.completed, "completed match", "completed matches"))}</div><div class="overview-cell-results">${overviewMatchLink(data, who, other, "win", r.wins+" W", `${who} beats ${other}: ${countLabel(r.wins, "win")}`)}<span> / </span>${overviewMatchLink(data, who, other, "draw", r.draws+" D", `${who} draws against ${other}: ${countLabel(r.draws, "draw")}`)}<span> / </span>${overviewMatchLink(data, who, other, "loss", r.losses+" L", `${who} loses against ${other}: ${countLabel(r.losses, "loss", "losses")}`)}</div>${r.failures ? `<small>${overviewMatchLink(data, who, other, "failure", r.failures + " failed", countLabel(r.failures, "failure"))}</small>` : ""}</td>`;
          })
          .join("")}</tr>`,
    )
    .join(
      "",
    )}</tbody></table></div><p class="chart-scroll-hint">Scroll horizontally to compare other opponents.</p><div class="matrix-footer">${matrixFightTotal(data)}<div class="matrix-legend" aria-label="Matrix color legend"><span><i class="matrix-key matrix-key-row" aria-hidden="true"></i>Green: row leads</span><span><i class="matrix-key matrix-key-column" aria-hidden="true"></i>Red: column leads</span><span><i class="matrix-key matrix-key-even" aria-hidden="true"></i>Grey: even (50%)</span></div></div>${chartMethod(`${matrixCoverageDetails(data)}<p>W = row wins, D = draws, L = row losses. Click a score or a result count to inspect its fights. Darker cell colors indicate a clearer lead. Names use each model’s chart color. ${data.scope.matrix === "versions" ? "Each entry is a frozen strategy, identified by round, track and repetition." : "Switch to strategy versions to inspect fights between rounds or feedback tracks of the same model."}</p>`,"Matrix details")}`;
}
function overviewConversations(data) {
  const attention = overviewSettings().conversations === "attention";
  const active = activeJobs().some(job => job.run === S.run);
  const sessions = attention ? data.sessions.filter(s => conversationNeedsAttention(s, active)) : data.sessions;
  return `<details class="overview-details" id="overview-conversations" ${attention ? "open" : ""}><summary>Conversations <span>${sessions.length}${attention ? " / " + data.sessions.length : ""}</span></summary><div class="overview-detail-body"><label>Conversations shown <select id="overview-conversation-filter" aria-label="Conversations shown"><option value="all" ${!attention ? "selected" : ""}>All conversations</option><option value="attention" ${attention ? "selected" : ""}>Needs attention</option></select></label>${
    sessions.length
      ? table(
          ["Model", "Version", "Status", "Calls", "Cost", ""],
          sessions.map(
            (s) =>
              `<tr><td>${e(s.model)}</td><td>${overviewRound(overviewIdentity(s.id).condition, s.generation)}<small>Repetition ${s.replicate + 1}</small></td><td>${status(s.status)}${s.failure?.message ? `<small class="provider-error">${e(s.failure.message)}</small>` : ""} ${s.validation_status && !["valid", "not_submitted"].includes(s.validation_status) ? badge(s.validation_status === "pending" ? "Validation pending" : "Validation: " + text(s.validation_status), s.validation_status === "pending" ? "blue" : "orange") : ""}</td><td>${fmt(s.calls)}</td><td>${money(s.cost_spent)}</td><td>${btn("Open", "session-conversation", `data-session="${e(s.id)}"`)}${btn("Diagnostics", "session-diagnostics", `data-session="${e(s.id)}"`)}${retryButton(s)}${s.submission ? btn("Save as participant","save-strategy",`data-session="${e(s.id)}"`) : ""}</td></tr>`,
          ),
        )
      : (attention ? "<p>No conversations need attention within the current filters.</p>" : "<p>No conversations recorded.</p>")
  }</div></details>`;
}
function populationOverview(d) {
  const selection = d.report?.evolution?.selections?.at(-1);
  if (!selection) return "";
  const link = id => btn(e(id), "session-conversation", `data-session="${e(id)}"`);
  const rows = selection.population.filter(row => row.replaces);
  return `<details class="overview-details"><summary>Evolutionary selection · Round ${fmt(selection.round)}</summary>
    <div class="overview-detail-body"><p class="muted">Lowest ranked slots are replaced; surviving strategies are carried forward. Parent scores use the frozen selection panel.</p>${
      table(["Child", "Replaced strategy", "Parents"], rows.map(row => `<tr><td>${link(`${row.model}-r${row.replicate}-g${selection.round-1}-feedback`)}</td><td>${link(row.replaces)}</td><td>${row.parents.map(id => `<div>${link(id)} · ${pct(selection.fitness[id]?.score)}</div>`).join("")}</td></tr>`))
    }</div></details>`;
}
function overviewDetails(d, data, statistics) {
  const recorded = (S.overviewMatches || []).filter(
    (m) => m.result.status === "completed",
  );
  const count = (predicate) => recorded.filter(predicate).reduce((sum, match) => sum + (match.count || 1), 0);

  const totals = new Map();
  for (const { match, entries } of data.selected)
    for (const item of entries) {
      const row = statistics?.match_totals?.[match.path]?.[item.side];
      if (!row) continue;
      if (!totals.has(item.model)) totals.set(item.model, { id: item.model });
      const total = totals.get(item.model);
      for (const key of [
        "actions",
        "cells_moved",
        "damage_dealt",
        "damage_taken",
        "operations",
        "errors",
      ])
        total[key] =
          row[key] == null || total[key] === null
            ? null
            : (total[key] || 0) + row[key];
    }
  return `<details class="overview-details"><summary>Detailed metrics</summary><div class="overview-detail-body">${table(
    ["Model", "Size (B)", "Score", "Score / B", "Wins", "Draws", "Losses", "Appearances", "Failures"],
    data.models.map(
      (r) =>
        `<tr><td title="${e(r.model)}">${e(participantName(r.model))}</td><td>${fmt(overviewModelSize(d,r.model),3)}</td><td>${pct(r.score)}</td><td>${fmt(r.score!=null && overviewModelSize(d,r.model)?r.score/overviewModelSize(d,r.model):null,4)}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td>${r.completed}</td><td>${r.failures}</td></tr>`,
    ),
  )}${
    totals.size
      ? `<h3>Combat totals</h3><p class="muted">Selected scored fights only. Per-turn details are available in Matches.</p>${table(
          [
            "Model",
            "Actions",
            "Movement",
            "Damage dealt",
            "Damage taken",
            "Operations",
            "Errors",
          ],
          [...totals.values()].map(
            (r) =>
              `<tr><td>${e(r.id)}</td>${["actions", "cells_moved", "damage_dealt", "damage_taken", "operations", "errors"].map((k) => `<td>${fmt(r[k])}</td>`).join("")}</tr>`,
          ),
        )}`
      : ""
  }</div></details>
  ${overviewConversations(data)}
  ${populationOverview(d)}
  ${tokenLimitAccounting(d, data.sessions)}
  <details class="overview-details"><summary>Usage & match accounting</summary><div class="overview-detail-body">${usageAccounting(d)}<h3>Selected versions</h3><p>Tokens: ${e(tokenDisplay({ ...d, sessions: data.sessions }))} · ${fmt(data.sessions.reduce((n, s) => n + (s.calls || 0), 0))} model calls · ${fmt(data.sessions.reduce((n, s) => n + (s.steps || 0), 0))} tool calls</p><h3>Whole competition</h3><dl class="overview-accounting"><div><dt>Completed evaluations (ranked + diagnostics)</dt><dd>${fmt(count((m) => m.kind !== "training"))}</dd></div><div><dt>Ranked fights · Round 1</dt><dd>${fmt(count((m) => m.kind === "competition" && !m.mirror && !/^g\d+-tournament$/.test(m.stage)))}</dd></div><div><dt>Ranked fights · Later rounds</dt><dd>${fmt(count((m) => m.kind === "competition" && !m.mirror && /^g\d+-tournament$/.test(m.stage)))}</dd></div><div><dt>Fixed-baseline evaluations (unscored)</dt><dd>${fmt(count((m) => m.kind === "evaluation"))}</dd></div><div><dt>Extra previous-round comparisons (unscored)</dt><dd>${fmt(count((m) => m.kind === "progression"))}</dd></div><div><dt>Preparation tests (unscored)</dt><dd>${fmt(statistics?.training_matches || 0)}</dd></div><div><dt>Of these: cached fixed-reference fights</dt><dd>${fmt(count(m=>!!m.result.reference_cache?.hit))}</dd></div><div><dt>Self-play diagnostics (unscored)</dt><dd><a href="#${query({view:'run',run:S.run,tab:'matches',kind:'selfplay'})}">${fmt(count((m) => m.mirror))} · View fights</a></dd></div></dl>${btn("View preparation tests", "show-training")}</div></details>
  <details class="overview-details"><summary>How to read these results</summary><div class="overview-detail-body"><p>Score = (wins + 0.5 × draws) / completed appearances. 50% can mean all draws. Failures do not earn points and remain visible separately.</p>${fightPurposeGuide()}<p>A vs B and B vs A are both included in standings. Self-play (A vs identical A) is unscored: counting both copies would always contribute 50%, which dilutes scores without comparing distinct strategies.</p><p>Filters apply to all charts, the matrix and details. The model filter selects the candidate; opponents remain visible. Self-play diagnostics and preparation tests are excluded from scored results. Tournament rankings and progress exclude fights against versions of the same model. The separate previous-round comparison view includes them. The strategy-version matrix retains these comparisons; fight counts include them. Other appearances can exceed the number of unique fights. Tournament diagonals are omitted.</p><p>Cost and tokens measure preparation of selected versions, independently of the match category. Unknown provider usage stays unknown. Zero configured prices still allow token measurement.</p></div></details>`;
}
function chartExplorer(id,views,selected,label='Analysis') {
  if(!views.some(view=>view.id===selected))selected=views[0]?.id;
  const groups=[...new Set(views.map(view=>view.group||''))];
  const options=group=>views.filter(view=>(view.group||'')===group).map(view=>`<option value="${view.id}" ${view.id===selected?'selected':''}>${e(view.label)}</option>`).join('');
  return `<section class="chart-explorer" data-chart-explorer="${id}"><div class="chart-explorer-nav"><label class="field">${e(label)}<select data-chart-explorer-select="${id}" aria-label="${e(label)}">${groups.map(group=>group?`<optgroup label="${e(group)}">${options(group)}</optgroup>`:options(group)).join('')}</select></label></div>${views.map(view=>`<div class="chart-explorer-pane" data-chart-pane="${view.id}" ${view.id!==selected?'hidden':''}>${view.content}</div>`).join('')}</section>`;
}
function selectChartExplorer(id,value,{focus=false}={}) {
  const explorer=$(`[data-chart-explorer="${id}"]`);if(!explorer)return;
  const panes=$$(':scope > [data-chart-pane]',explorer);
  if(!panes.some(pane=>pane.dataset.chartPane===value))return;
  if(id==='run-analysis')overviewSettings().analysisView=value;else S.workspaceChartView=value;
  for(const pane of panes)pane.hidden=pane.dataset.chartPane!==value;
  const select=$('[data-chart-explorer-select]',explorer);select.value=value;
  clearChartHover();requestAnimationFrame(applyChartVisibility);
  if(focus){select.focus();explorer.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
}
function overviewAnalyses(d,data) {
  const usage=modelUsageCharts(d,data.scope),template=document.createElement('template');template.innerHTML=usage;
  const usagePanel=id=>template.content.querySelector('#model-usage-'+id)?.outerHTML;
  const views=[
    {id:'goal',group:'Resources',label:'Resources to beat opponents',content:costToBeatPanel(d)},
    {id:'resources',group:'Resources',label:'Performance vs resources',content:resourcePanel(overviewResourcePoints(d,data),'overview')},
    ...['cost','tokens'].flatMap(id=>usagePanel(id)?[{id:'total-'+id,group:'Resources',label:id==='cost'?'Total API cost':'Total tokens',content:usagePanel(id)}]:[]),
    {id:'variability',group:'Consistency',label:'Repetition variability',content:repetitionVariance(d,data)},
    {id:'complexity',group:'Diagnostics',label:'AI complexity',content:aiComplexity(d,data)},
    {id:'lineages',group:'Diagnostics',label:'Strategy lineages',content:lineageChart(d,data)},
    {id:'length',group:'Diagnostics',label:'Fight length',content:fightLengthCard(data.scope)},
    {id:'errors',group:'Diagnostics',label:'Errors',content:overviewErrors(d,data)},
  ];
  return chartExplorer('run-analysis',views,data.scope.analysisView||'goal');
}
function confrontationsPanel(data,statistics=null) {return `<section class="overview-card overview-head-to-head" id="results-confrontations" data-matrix-export-context="${e(matrixExportContext(data))}"><div class="overview-section-head"><div><h2>${data.matrix.length?'Match matrix':'Head-to-head results'} - ${e(competitionDisplayName())}</h2><p class="chart-subtitle" data-matrix-summary>${e(matrixCoverageText(data))}</p></div>${data.matrix.length?chartActions(!matrixVisibleRows(data).length):''}</div><div class="chart-toolbar"><label class="field matrix-grouping">Grouping<select data-overview-filter="matrix" aria-label="Matrix grouping"><option value="models" ${data.scope.matrix!=='versions'?'selected':''}>By model</option><option value="versions" ${data.scope.matrix==='versions'?'selected':''}>By strategy version</option></select></label>${data.matrix.length?matrixVisibility(data):''}</div>${data.matrix.length?overviewMatrix(data):`<div class="overview-empty">${data.selected.length?"No head-to-head pairs in this selection.":`No ${data.scope.source==="competition"?"tournament":data.scope.source==='progression'?"previous-round comparison":"reference"} matches yet.`}${statistics?.training_matches?` ${statistics.training_matches} preparation tests recorded; excluded from standings. ${btn("View preparation tests","show-training")}`:''}</div>`}</section>`;}
function summary(d, statistics = null) {
  const data = overviewData(d),
    sessions = data.sessions;
  const failures = sessions.filter(s=>conversationNeedsAttention(s,activeJobs().some(job=>job.run===S.run)));
  const known = sessions.map(measuredUsage).filter((u) => u.input_tokens || u.output_tokens || u.complete),
    tokens = known.reduce(
      (n, s) => n + (s.input_tokens || 0) + (s.output_tokens || 0),
      0,
    );
  const real = sessions.filter(
    (s) =>
      d.metadata.config?.models.find((m) => m.id === s.model)?.provider !==
        "mock" && s.calls,
  );
  const costUnknown = sessions.some(
      (s) =>
        s.status === "needs_reconciliation" ||
        Number(s.money_reserved || 0) > 0,
    ),
    cost = sessions.reduce((n, s) => n + Number(s.cost_spent || 0), 0);
  return `<div class="competition-overview">${indexingNotice(S.overviewIndexing)}${overviewFilters(d, data)}${d.metadata.config?.reuse_preparations?notice(`Historical preparation metrics are included for: ${d.metadata.config.reuse_preparations.models.map(participantName).join(", ")}. Their strategies were reused from ${d.metadata.config.reuse_preparations.source}.`):""}${data.scope.source==='references'?notice('This view combines tournament fights and additional fights against evaluation references. The official ranking uses tournament fights.'):''}${data.scope.source==='progression'?notice('Unscored progression diagnostic: current LLM versions face the preceding round. This includes same-model historical opponents; results do not change tournament standings or model feedback.'):''}${failures.length ? `<div class="overview-alert">${failures.length} conversation${failures.length === 1 ? "" : "s"} need attention. <button class="table-button" data-action="overview-failures">Review & retry</button> <button class="table-button" data-action="billing-recovery">Provider recovery</button></div>` : ""}
  ${GoalProgress.card(d)}
  <div class="results-primary">${rankingPanel(data)}${progressionPanel(d,data)}</div>
  ${confrontationsPanel(data,statistics)}
  <section class="results-accounting" aria-label="Selection totals"><h2>Selection totals</h2><div class="overview-kpis"><div><span>Completed fights</span><strong>${fmt(fightCount(data.selected.filter((v) => v.match.result.status === "completed")))}</strong><small>${fmt(fightCount(data.selected.filter((v) => v.match.result.status !== "completed")))} failed</small></div><div><span>Submitted strategies</span><strong>${sessions.length ? sessions.filter((s) => s.submission || s.status === "submitted").length : d.metadata.manifest?.strategies?.filter(s=>overviewAccept(overviewIdentity(s.id),data.scope)).length ?? data.models.length}${sessions.length ? `<small> / ${sessions.length}</small>` : ""}</strong><small>${d.metadata.config ? d.metadata.config.models.filter(model=>!d.roster?.withdrawn.includes(model.id)&&(!data.scope.model||data.scope.model===model.id)).length : data.models.length} active participants</small></div><div><span>Estimated API cost</span><strong>${sessions.length ? (costUnknown ? "Unknown" : money(cost)) : "N/A"}</strong><small>Selected versions</small></div><div><span>Tokens · selected versions</span><strong>${known.length ? fmt(tokens) : real.length ? "Unknown" : "N/A"}</strong><small>${known.length ? (known.length < real.length || known.some(u=>!u.complete) ? "Partial reported usage" : "Input + output") : real.length ? "Not reported by provider" : "No measured LLM usage"}</small></div></div></section>
  <div class="results-analysis"><h2>Explore the results</h2>${overviewAnalyses(d,data)}</div>
  ${overviewDetails(d, data, statistics)}</div>`;
}
let conversationValues = [];
function conversationData(value, title) {
  const index = conversationValues.push(value) - 1;
  return `<details class="conversation-data" data-conversation-value="${index}"><summary>${e(title)}</summary><pre></pre></details>`;
}
function feedbackView(value) {
  if (!Array.isArray(value?.matches)) return "";
  return `<section class="game-brief"><strong>Tournament feedback supplied to the model</strong><p>Results are from this strategy's perspective. Opponents are anonymous. This historical run contains ${value.matches.length} match summaries${value.truncated ? " (truncated)" : ""}.</p>${table(
    ["Opponent", "Result", "Turns", "Operations", "Errors"],
    value.matches.map(
      (m) =>
        `<tr><td>${e(m.opponent)}</td><td>${e(m.status && m.status !== "completed" ? text(m.status) : m.winner === "self" ? "Win" : m.winner === "draw" ? "Draw" : "Loss")}</td><td>${fmt(m.turns)}</td><td>${fmt(m.operations)}</td><td>${fmt(m.errors)}</td></tr>`,
    ),
  )}</section>`;
}
function callPerformance(message) {
  if (message.role !== 'assistant' || message.elapsed_seconds == null) return '';
  const usage=message.usage || {}, metrics=message.request_metrics;
  return `<details class="quiet-details"><summary>Call performance · ${fmt(usage.input_tokens)} input tokens · ${fmt(message.elapsed_seconds,1)} s</summary><p>${fmt(usage.output_tokens)} output tokens${message.elapsed_seconds > 0 && usage.output_tokens != null ? ` · ${fmt(usage.output_tokens/message.elapsed_seconds,2)} output tokens/s across the full request` : ''}. This rate includes prompt processing and request time; it is not the provider's decode-only speed.</p>${metrics ? `<p>${fmt(metrics.history_messages)} context messages · ${fmt(metrics.request_characters)} request characters · ${fmt(metrics.request_setup_seconds,2)} s preparing the request.</p>` : ''}</details>`;
}
function providerOutput(message, index) {
  const blocks = (message.output_blocks || []).filter(
    (b) => !b.hidden && !(message.file_exchange && b.kind === "tool_result"),
  );
  let requestIndex = 0;
  const label = (block) => {
    if (block.kind !== "tool_call") return block.label;
    const call = message.call_summaries?.[requestIndex++];
    if (!call) return block.label;
    const args = call.arguments || {};
    return `Tool request: ${call.name}${args.path ? " · " + args.path : ""}${args.offset != null ? " · offset " + args.offset : ""}${args.limit != null ? " · limit " + args.limit : ""}`;
  };
  return (
    blocks
      .map(
        (block) =>
          `<details class="provider-output ${e(block.kind)}" data-output-block="${block.index}" data-output-message="${index}" data-record-run="${e(S.run)}" data-record-session="${e(S.session)}"><summary><span>${e(label(block))}</span><small>${block.kind === "reasoning" ? "Recorded reasoning" : block.kind === "tool_call" ? "Open request arguments" : fmt(block.characters) + " characters"}</small></summary><pre></pre></details>`,
      )
      .join("") +
    (Number(message.usage?.reasoning_tokens) > 0
      ? `<p class="output-coverage">${fmt(message.usage.reasoning_tokens)} reasoning tokens reported${blocks.some((b) => b.kind === "reasoning" && b.readable) ? "" : "; no readable reasoning text returned"}.</p>`
      : "")
  );
}
function sessionDiagnostics(data, full = false) {
  if (!data) return '<div data-session-diagnostics><small>Loading fight summary…</small></div>';
  const problems = data.problems || [],
    compilation = data.compilation || [];
  const validationProblems = problems.filter(
    (p) => p.phase !== "script execution",
  );
  const scriptProblems = problems.filter((p) => p.phase === "script execution");
  const validation =
    data.validation_status === "pending"
      ? "Validation pending"
      : data.validation_status === "not_submitted"
        ? "No submitted strategy"
        : data.validation_status === "valid"
          ? "Compilation passed"
          : "Validation: " + text(data.validation_status);
  const problem = (p) =>
    `<div><strong>${e(p.phase)} · ${e(text(p.status))}</strong><p>${e(p.message)}</p>${p.origin_session ? btn("Open original failure", "session-conversation", `data-session="${e(p.origin_session)}"`) : ""}${p.sides ? `<small>${e(p.sides.map(strategyName).join(" vs "))} · Seed ${e(p.seed)}</small>` : ""}${p.path ? `<small class="mono">${e(p.path)}</small>` : ""}</div>`;
  const errors = compilation.filter((row) => row.severity === "error").length;
  const warnings = compilation.filter(
    (row) => row.severity === "warning",
  ).length;
  return `<div class="notice ${problems.length ? "error" : ""}" data-session-diagnostics><strong>${data.has_submission ? "Strategy submitted" : e(text(data.generation_status))}</strong> · ${e(validation)}<p>${fmt(data.matches.completed)} completed fights across all categories · ${fmt(data.matches.failed)} engine failures</p><small>${fmt(data.matches.competition_completed)} scored tournament fights · ${fmt(data.matches.reference_completed)} fixed-baseline evaluations · ${fmt(data.matches.mirror_completed)} self-play diagnostics · ${fmt(data.matches.preparation_completed)} preparation fights</small>${validationProblems.map(problem).join("")}${
    compilation.length
      ? `<p><strong>${errors} compilation error${errors === 1 ? "" : "s"} · ${warnings} warning${warnings === 1 ? "" : "s"}</strong></p>${table(
          ["Severity", "Location", "Diagnostic"],
          compilation.map(
            (row) =>
              `<tr><td>${e(row.severity)}</td><td class="mono">${e(row.file)}:${e(row.line ?? "?")}:${e(row.column ?? "?")}</td><td>${e(row.message)}<small>Code ${e(row.code ?? "?")}${row.name ? " · " + e(row.name) : ""}</small></td></tr>`,
          ),
        )}`
      : ""
  }${scriptProblems.length ? `<details><summary>Script error events in ${scriptProblems.length} fights</summary><p>The same error can recur on many turns. These counts are error events, not distinct bugs. Completed fights can contain compilation or execution errors.</p>${scriptProblems.map(problem).join("")}</details>` : ""}${!problems.length ? "<p>No recorded validation or fight failure for this strategy.</p>" : ""}<small>${e(data.schedule_note)}</small>${data.assessment ? `<details><summary>Submission validation report</summary><pre>${e(pretty(data.assessment))}</pre></details>` : ""}${full ? `<details><summary>Diagnostic JSON</summary><pre id="session-diagnostic-json">${e(pretty(data))}</pre></details>` : ""}</div>`;
}

function fileExchange(message, index) {
  const info = message.file_exchange;
  if (!info) return "";
  const writing = info.name === "write_file";
  const label = writing
    ? `${info.saved ? "Saved" : "Attempted write"}: ${info.path} · ${fmt(info.characters)} characters`
    : `Read ${info.name === "read_docs" ? "documentation" : "source"}: ${info.path}`;
  return `<section class="file-exchange"><strong>${e(label)}</strong>${info.error ? `<p>Tool error: ${e(info.error)}</p>` : !writing ? `<p>Characters ${fmt(info.offset)}–${fmt(info.end_offset)}${info.total_characters != null ? " of " + fmt(info.total_characters) : " (total length not recorded)"} · ${info.truncated ? "Partial read; next offset " + fmt(info.next_offset) : "End of file reached"}</p>` : ""}<details data-file-exchange="${index}" data-record-run="${e(S.run)}" data-record-session="${e(S.session)}"><summary>${writing ? "Inspect written content and diff" : "Document excerpt actually sent to the model"}</summary><pre></pre></details></section>`;
}
let conversationAnimation;
function cancelConversationAnimation() {
  if (conversationAnimation != null)
    cancelAnimationFrame(conversationAnimation);
  conversationAnimation = null;
}
function animateConversationTail() {
  cancelConversationAnimation();
  const pane = $("#conversation-scroll");
  if (!pane) return;
  const target = Math.max(0, pane.scrollHeight - pane.clientHeight);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    pane.scrollTop = target;
    return;
  }
  const start = pane.scrollTop, started = performance.now();
  let expected = start;
  const tick = now => {
    if (pane !== $("#conversation-scroll") || Math.abs(pane.scrollTop - expected) > 2) {
      cancelConversationAnimation(); return;
    }
    const progress = Math.min(1, (now - started) / 320);
    pane.scrollTop = start + (target - start) * (1 - Math.pow(1 - progress, 3));
    expected = pane.scrollTop;
    conversationAnimation = progress < 1 ? requestAnimationFrame(tick) : null;
  };
  conversationAnimation = requestAnimationFrame(tick);
}
window.addEventListener(
  "wheel",
  (event) => {
    cancelConversationAnimation();
    if (event.deltaY < 0 && event.target.closest?.("#conversation-scroll") && S.tab === "conversation" && S.liveConversation)
      S.liveConversation.userPaused = true;
  },
  { passive: true },
);
window.addEventListener("touchstart", cancelConversationAnimation, {
  passive: true,
});
window.addEventListener("pointerdown", cancelConversationAnimation, {
  passive: true,
});
window.addEventListener("keydown", (event) => {
  if (
    ["ArrowUp", "PageUp", "Home"].includes(event.key) &&
    S.tab === "conversation" &&
    event.target.closest?.("#conversation-scroll") &&
    S.liveConversation
  )
    S.liveConversation.userPaused = true;
  if (
    [
      "ArrowUp",
      "ArrowDown",
      "PageUp",
      "PageDown",
      "Home",
      "End",
      "Escape",
    ].includes(event.key)
  )
    cancelConversationAnimation();
});
function nearConversationEnd() {
  const pane = $("#conversation-scroll");
  return !!pane && pane.scrollHeight - pane.scrollTop - pane.clientHeight < 100;
}
function conversationLiveStatus(live, following) {
  const remaining = Math.max(0, live.total - live.next);
  return remaining
    ? `${remaining} ${live.armed ? "new" : "later"} message${remaining === 1 ? "" : "s"} ${btn("Follow latest", "conversation-latest")}`
    : following
      ? "<small>Following new messages</small>"
      : "<small>Reading history. Return to the bottom to follow new messages.</small>";
}
document.addEventListener('click',event=>{if(event.target.closest('[data-action=retry-conversation-diagnostics]'))refreshConversationDiagnostics(S.epoch);});
function refreshConversationDiagnostics(epoch) {
  const run=S.run,session=S.session,key=run+'/'+session;
  S.conversationDiagnoses ||= {};
  const previous=S.conversationDiagnoses[key];
  if((previous?.pending && previous.epoch===epoch) || (previous?.data && Date.now()-previous.at<15000)) {
    const mount=$('[data-session-diagnostics]');
    if(previous?.data&&mount)LiveDOM.replace(mount,sessionDiagnostics(previous.data));
    return;
  }
  const entry={epoch,at:Date.now(),pending:true,data:previous?.data};S.conversationDiagnoses[key]=entry;
  if(Object.keys(S.conversationDiagnoses).length>8)for(const old of Object.keys(S.conversationDiagnoses).slice(0,-8))delete S.conversationDiagnoses[old];
  api('/api/session-diagnostics',{run,session}).then(data=>{
    entry.data=data;entry.at=Date.now();
    if(epoch!==S.epoch||run!==S.run||session!==S.session||S.tab!=='conversation')return;
    const mount=$('[data-session-diagnostics]');if(mount)LiveDOM.replace(mount,sessionDiagnostics(data));
  }).catch(error=>{
    if(epoch!==S.epoch||error.name==='AbortError')return;
    const mount=$('[data-session-diagnostics]');if(mount)mount.innerHTML='<small>Fight summary unavailable.</small>'+btn('Retry summary','retry-conversation-diagnostics');entry.at=0;
  }).finally(()=>{entry.pending=false;});
}
async function refreshLiveConversation(epoch, force = false) {
  const live = S.liveConversation,
    mount = $("#conversation-transcript");
  if (!live || !mount || live.run !== S.run || live.session !== S.session)
    return false;
  if (live.refreshing) return true;
  live.refreshing = true;
  try {
    if (force) {
      live.armed = true;
      live.userPaused = false;
      S.explicitOffset = false;
      const latestURL = new URL(location.href);
      const parameters = new URLSearchParams(latestURL.hash.slice(1));
      parameters.delete("offset");
      latestURL.hash = parameters.toString();
      history.replaceState(null, "", latestURL);
    }
    let following =
      force || (live.armed && !live.userPaused && nearConversationEnd() &&
        !$(".chat-message details[open], details[data-provider-event][open]"));
    let data = await api("/api/conversation", {
        lightweight:1,
      run: live.run,
      session: live.session,
      offset: live.next,
      limit: following ? 100 : 1,
    });
    if (
      (!S.follow && !force) ||
      epoch !== S.epoch ||
      live !== S.liveConversation ||
      S.tab !== "conversation" ||
      live.session !== S.session ||
      live.run !== S.run ||
      mount !== $("#conversation-transcript")
    )
      return true;
    if (!force && (live.userPaused || !nearConversationEnd() ||
        $(".chat-message details[open], details[data-provider-event][open]"))) following = false;
    // A resumed/replaced history can be shorter than the previously loaded one.
    // Rebuild that page instead of keeping messages that no longer exist.
    if (data.total < live.next) {
      S.offset = Math.max(0, data.total - 25);
      data = await api("/api/conversation", {
        lightweight:1,
        run: live.run, session: live.session, offset: S.offset,
      });
      if (epoch !== S.epoch || live !== S.liveConversation || mount !== $("#conversation-transcript")) return true;
      LiveDOM.update(mount,conversation(data));
      live.next = data.offset + data.messages.length;
      live.total = data.total;
      live.armed = true;
      const banner = $("#conversation-live-status");
      if (banner) LiveDOM.update(banner,conversationLiveStatus(live, following));
      return true;
    }
    const scrollWithMessages =
      following &&
      (force || nearConversationEnd()) &&
      (force || !$(".chat-message details[open]"));
    const pane = $("#conversation-scroll");
    const preservedScroll = pane.scrollTop;
    live.total = data.total;
    if (following && data.messages.length) {
      const template = document.createElement("template");
      template.innerHTML = conversation(data, true);
      const fragment = document.createDocumentFragment();
      template.content
        .querySelectorAll(".chat-message")
        .forEach((message, index) => {
          message.classList.add("message-arrival");
          message.style.animationDelay = Math.min(index, 4) * 50 + "ms";
          fragment.append(message);
        });
      mount.append(fragment);
      live.next = data.offset + data.messages.length;
      if (scrollWithMessages) {
        const messages = $$(".chat-message", mount);
        messages
          .slice(0, Math.max(0, messages.length - 200))
          .forEach((message) => message.remove());
        S.offset = Number(
          $(".chat-message", mount)?.id.replace("message-", "") || S.offset,
        );
      }
    }
    const diagnosis = $("[data-session-diagnostics]", mount);
    if (following && diagnosis && data.diagnostics && !diagnosis.querySelector("details[open]")) {
      const html = sessionDiagnostics(data.diagnostics);
      if (diagnosis.dataset.signature !== html) {
        const holder = document.createElement("template");
        holder.innerHTML = html;
        const replacement = holder.content.firstElementChild;
        replacement.dataset.signature = html;
        LiveDOM.replace(diagnosis,replacement.outerHTML);
      }
    }
    refreshConversationDiagnostics(epoch);
    const pager = $(".pager", mount),
      first = S.offset + 1;
    if (pager)
      LiveDOM.update(pager,`<span>${fmt(live.total)} messages · ${status(data.status)} · Showing ${first}–${live.next}</span><div class="actions">${btn("← Previous", "conversation-page", `data-offset="${Math.max(0, S.offset - 25)}" ${S.offset === 0 ? "disabled" : ""}`)}${btn("Next →", "conversation-page", `data-offset="${live.next}" ${live.next >= live.total ? "disabled" : ""}`)}</div>`);
    const banner = $("#conversation-live-status");
    if (banner) LiveDOM.update(banner,conversationLiveStatus(live, following));
    if (scrollWithMessages && data.messages.length) animateConversationTail();
    const chrome = $("#run-chrome");
    if (chrome) LiveDOM.update(chrome,runHeader(S.detail));
    if (!scrollWithMessages)
      pane.scrollTop = preservedScroll;
    return true;
  } finally {
    live.refreshing = false;
  }
}
let conversationScrollTimer;
document.addEventListener(
  "scroll",
  event => {
    if (event.target.id !== "conversation-scroll") return;
    const pane = event.target;
    const live = S.liveConversation;
    if (live) {
      if (conversationAnimation == null && pane.scrollTop < (live.lastScrollTop ?? pane.scrollTop) - 2)
        live.userPaused = true;
      live.lastScrollTop = pane.scrollTop;
    }
    clearTimeout(conversationScrollTimer);
    conversationScrollTimer = setTimeout(async () => {
      const live = S.liveConversation;
      if (
        live?.userPaused &&
        pane.scrollHeight - pane.scrollTop - pane.clientHeight < 4
      )
        live.userPaused = false;
      if (
        S.tab !== "conversation" ||
        !S.follow ||
        !live?.armed ||
        live.userPaused ||
        live.next >= live.total ||
        !nearConversationEnd() ||
        $(".chat-message details[open]")
      )
        return;
      try {
        await refreshLiveConversation(S.epoch);
      } catch (error) {
        /* Retry on the next live update. */
      }
    }, 150);
  },
  { passive: true, capture: true },
);

function conversation(data, append = false) {
  if (!append) conversationValues = [];
  const failure = data.failure;
  return (
    (failure
      ? notice(
          `<strong>${e(text(data.status))}</strong><p>${e(failure.message)}</p><small>${e(failure.phase)} · ${date(failure.at)}${failure.diagnostics?.endpoint ? " · " + e(failure.diagnostics.endpoint) : ""}${failure.diagnostics?.request_id ? " · Request ID: " + e(failure.diagnostics.request_id) : ""}${failure.retryable ? " · Retryable API error" : ""}${failure.uncertain ? " · Check billing before resuming" : ""}</small>`,
          "error",
        )
      : "") +
    (failure?.diagnostics ? `<details><summary>Provider error details</summary><pre>${e(pretty(failure.diagnostics))}</pre></details>` : "") +
    '<details class="conversation-session-info"><summary>Session status and fight diagnostics</summary>'+sessionDiagnostics(data.diagnostics)+'</details>' +
    (data.failure_event
      ? `<details class="provider-output" data-provider-event="${data.failure_event.id}" data-record-run="${e(S.run)}"><summary>Provider response or failure record</summary><pre></pre></details>`
      : "") +
    (data.generation > 0
      ? `<div class="toolbar">${badge(`Round ${data.generation + 1} · ` + text(data.condition), "blue")}${btn(`Round ${data.generation + 1} instruction`, "conversation-page", `data-offset="${data.instruction_index}"`)}${data.history_policy === "fresh-round" ? "" : btn("Initial history", "conversation-page", 'data-offset="0"')}</div>`
      : "") +
    `<div class="pager"><span>${fmt(data.total)} messages · ${status(data.status)}${data.offset + data.messages.length < data.total ? " · More messages on the next page" : ""}</span><div class="actions">${btn("← Previous", "conversation-page", `data-offset="${Math.max(0, S.offset - 25)}" ${S.offset === 0 ? "disabled" : ""}`)}<span>${data.total ? S.offset + 1 : 0}-${Math.min(data.total, S.offset + 25)}</span>${btn("Next →", "conversation-page", `data-offset="${S.offset + 25}" ${S.offset + 25 >= data.total ? "disabled" : ""}`)}</div></div>` +
    data.messages
      .map((m, index) => {
        const absolute = data.offset + index,
          native = m.native;
        const content =
          m.output_text ??
          (m.role === "user"
            ? m.model_text ?? m.content
            : m.role === "tool"
              ? pretty(m.result)
              : typeof native?.content === "string"
                ? native.content
                : Array.isArray(native?.content)
                  ? native.content
                      .filter((v) => v.type === "text")
                      .map((v) => v.text)
                      .join("\n")
                  : native?.parts
                    ? native.parts
                        .filter((v) => v.text && !v.thought)
                        .map((v) => v.text)
                        .join("\n")
                    : m.content || "");
        const direction =
          m.arena_finalization ? 'Arena · Preparation closed' : m.output_continuation ? 'Arena → Model · Continue output' :
          m.role === "user"
            ? `Arena → Model · ${generationLabel(m.generation ?? (absolute >= data.instruction_index ? data.generation : 0))}${m.condition ? " · " + text(m.condition) : ""}`
            : m.role === "tool"
              ? `Tool → Model · ${m.name}`
              : `${data.model || "Model"} → Arena`;
        const resultError =
          m.role === "tool" &&
          (m.tool_error || m.result?.error || m.result?.valid === false);
        const display = data.timeline?.[index] || {};
        const calls = (m.output_blocks ? [] : m.tool_calls || [])
          .map(
            (call, n) =>
              `<section class="tool-call" id="call-${absolute}-${n}"><strong>Model → Tool · ${e(call.name)}</strong><small>Call ${n + 1} in this response${call.id ? " · " + e(call.id) : ""}</small>${conversationData(call.arguments, "Tool arguments")}</section>`,
          )
          .join("");
        const snippet = String(content || "").slice(0, 1800);
        const description=m.file_exchange?`${m.file_exchange.saved?'Saved':'Read'} ${m.file_exchange.path}`:
          m.tool_calls?.length?m.tool_calls.map(call=>call.name).join(', '):
          m.output_blocks?.length?m.output_blocks.map(block=>block.kind==='tool_call'?'Tool call':block.kind==='reasoning'?'Reasoning':block.kind==='text'?'Answer':block.kind).filter((value,index,all)=>all.indexOf(value)===index).join(' · '):
          String(content||'').replace(/\s+/g,' ').trim().slice(0,120)
          || (m.role==='assistant'&&m.stop_reason?`No output · ${m.stop_reason}`:'');
        const stamp=data.times?.[index]?new Date(data.times[index]*1000).toLocaleTimeString():'';
        return `${data.generation > 0 && absolute === data.instruction_index ? `<div class="notice"><strong>Round ${data.generation + 1} starts here · ${e(text(data.condition))}</strong></div>` : ""}<article class="chat-message ${e(m.role)} ${resultError ? "tool-error" : ""}" id="message-${absolute}"><details class="message-shell" data-live-key="message-shell-${absolute}"><summary class="message-compact-head"><span class="message-number">${absolute+1}</span><strong>${e(direction)}</strong><span class="message-preview">${e(description)}</span>${resultError?'<span class="message-error">Error</span>':''}<time>${e(stamp)}</time></summary><div class="message-detail">${display.reply_to != null ? `<p class="message-reply">Result of tool request in message ${display.reply_to + 1}${display.reply_to >= S.offset && display.reply_to < S.offset + 25 ? ` · <a href="#message-${display.reply_to}" data-action="message-anchor" data-index="${display.reply_to}">Go to request</a>` : ""}${m.call_id ? " · " + e(m.call_id) : ""}</p>` : ""}${resultError ? badge("Tool error", "red") : ""}${callPerformance(m)}${snippet ? `<div class="message-content">${e(snippet)}${m.output_text_truncated || content.length > 1800 ? "\n[Preview truncated; open the full record below.]" : ""}</div>` : m.role === "assistant" && calls ? '<p class="muted">The model requested tools without a text response.</p>' : ""}${m.briefing && !m.model_text ? `<div class="game-brief"><strong>Game briefing sent to the model</strong><p>${e(m.briefing.game)}</p><p>${e(m.briefing.objective)}</p><p>${e(m.briefing.team_mode)}</p></div>` : ""}${m.role === "user" ? feedbackView(m.feedback) : ""}${calls}${fileExchange(m, absolute)}${providerOutput(m, absolute)}${m.model_text ? conversationData(m.model_text,m.briefing_readable_view ? "Complete readable briefing (historical raw request retained)" : "Complete gameplay briefing sent to the model") : m.role === "user" && !m.arena_finalization && !m.output_continuation ? conversationData(Object.fromEntries(Object.entries(m).filter(([key]) => !["role", "content", "request_recorded", "request_seed"].includes(key))), m.generation ? "Full improvement instruction and supplied feedback" : "Scenario, roster, ID guide and preparation rules sent to the model") : ""}${m.usage ? `<small>Input ${fmt(m.usage.input_tokens)} · Output ${fmt(m.usage.output_tokens)} · Cost ${money(m.cost_usd)} · Response took ${fmt(m.elapsed_seconds, 3)} s</small>` : ""}${m.request_metrics ? `<small>Context: ${fmt(m.request_metrics.history_messages)} messages · ${fmt(m.request_metrics.request_characters)} request characters · ${fmt(m.request_metrics.request_setup_seconds, 2)} s local request setup${m.usage?.output_tokens != null && m.elapsed_seconds > 0 ? ` · ${fmt(m.usage.output_tokens / m.elapsed_seconds, 2)} output tokens/s including input processing and API waits` : ""}</small>` : ""}${(m.adapter_notes || []).map(note => `<small>${e(note)}</small>`).join("")}${m.request_recorded ? `<p class="muted">Reasoning requested: ${e(reasoningLabel(m.request_reasoning))} · Sent seed: ${e(m.request_seed ?? "not set")}${m.stop_reason ? " · Stop reason: " + e(m.stop_reason) : ""}</p>` : ""}<details data-message-record="${absolute}" data-record-run="${e(S.run)}" data-record-session="${e(S.session)}"><summary>Full record: exact request, native response and metadata</summary><pre></pre></details></div></details></article>`;
      })
      .join("")
  );
}
document.addEventListener(
  "toggle",
  async (event) => {
    const node = event.target;
    if (
      !node.open ||
      node.dataset.loaded ||
      !node.matches(
        "details[data-conversation-value], details[data-message-record], details[data-output-block], details[data-provider-event], details[data-file-exchange]",
      )
    )
      return;
    node.dataset.loaded = "true";
    const output = $("pre", node);
    try {
      if (node.dataset.fileExchange != null) {
        const record = await api("/api/tool-exchange", {
          run: node.dataset.recordRun,
          session: node.dataset.recordSession,
          index: node.dataset.fileExchange,
        });
        if (record.name === "write_file") {
          const note = document.createElement("p");
          note.textContent = record.saved
            ? record.before_known
              ? "Changes compared with the previous saved version."
              : "No previous content was recorded. The diff below shows the captured write as added content."
            : "This write was rejected; the proposed content was not saved.";
          node.insertBefore(note, output);
          output.className = "code-diff";
          output.innerHTML = (record.diff || "No text changes.")
            .split("\n")
            .map(
              (line) =>
                `<span class="diff-line ${line.startsWith("+") && !line.startsWith("+++") ? "add" : line.startsWith("-") && !line.startsWith("---") ? "remove" : "meta"}">${e(line)}</span>`,
            )
            .join("\n");
          const complete = document.createElement("details"),
            title = document.createElement("summary"),
            pre = document.createElement("pre");
          title.textContent = "Complete written file";
          pre.textContent = record.after || "";
          complete.append(title, pre);
          node.append(complete);
        } else
          output.textContent =
            record.content ?? record.error ?? "No content was returned.";
      } else if (node.dataset.outputBlock != null) {
        output.textContent = "Loading recorded output...";
        const block = await api("/api/message-output", {
          run: node.dataset.recordRun,
          session: node.dataset.recordSession,
          index: node.dataset.outputMessage,
          block: node.dataset.outputBlock,
        });
        output.textContent =
          typeof block.value === "string" ? block.value : pretty(block.value);
      } else if (node.dataset.providerEvent != null) {
        const record = await api("/api/event", {
          run: node.dataset.recordRun,
          id: node.dataset.providerEvent,
        });
        output.textContent = pretty(record);
      } else if (node.dataset.messageRecord != null) {
        output.textContent = "Loading exact record...";
        const record = await api("/api/message", {
          run: node.dataset.recordRun,
          session: node.dataset.recordSession,
          index: node.dataset.messageRecord,
        });
        output.textContent = pretty(record.message);
      } else
        { const value=conversationValues[Number(node.dataset.conversationValue)];output.textContent=typeof value==='string'?value:pretty(value); }
    } catch (error) {
      output.textContent = error.message;
      delete node.dataset.loaded;
    }
  },
  true,
);
function codePage(data) {
  if (!data.versions.length)
    return empty(
      "No files written yet",
      "Versions appear after successful file writes. Frozen sources are also available under Files.",
    );
  S.version = Math.min(
    S.version ?? data.versions.length - 1,
    data.versions.length - 1,
  );
  const current = data.versions[S.version];
  S.file = current.files.includes(S.file) ? S.file : current.files[0];
  return (
    notice(
      "Each successful source write or team configuration creates a version in the journal. Improved versions include inherited initial history. Git is not required in participant folders.",
    ) +
    `<div class="code-grid"><section class="panel"><h3>File write history</h3><div class="version-list">${data.versions.map((v) => `<button class="version-button ${v.index === S.version ? "active" : ""}" data-action="version" data-version="${v.index}"><strong>Version ${v.index + 1} <span class="timeline-tag">${generationLabel(v.generation)}</span></strong>${e(v.path)}<small>${v.saved_strategy ? "Frozen saved strategy" : v.inherited_round ? `Inherited from Round ${v.inherited_round}` : `After message ${v.message + 1}`} · ${v.files.length} files</small></button>`).join("")}</div></section><section class="panel"><div class="toolbar"><select id="source-file" aria-label="File">${current.files.map((f) => `<option ${f === S.file ? "selected" : ""}>${e(f)}</option>`).join("")}</select><span class="spacer"></span>${current.message >= 0 ? btn("Open conversation", "version-message", `data-message="${current.message}"`) : badge(current.saved_strategy ? "Frozen saved strategy" : `Starting files · Round ${current.inherited_round}`)}</div><div class="toolbar"><label for="source-previous">Compare with</label><select id="source-previous"><option value="-1">Empty state</option>${data.versions
      .slice(0, S.version)
      .map(
        (v) =>
          `<option value="${v.index}" ${v.index === (S.previous ?? S.version - 1) ? "selected" : ""}>Version ${v.index + 1} · ${generationLabel(v.generation)}</option>`,
      )
      .join(
        "",
      )}</select></div><div id="source-content" data-live-preserve>Loading...</div></section></div>`
  );
}
async function loadSource(liveUpdate=false) {
  const epoch = S.epoch,
    v = S.version,
    filename = S.file,
    previous = S.previous;
  const d = await api("/api/source", {
    run: S.run,
    session: S.session,
    version: v,
    file: S.file,
    previous: S.previous ?? v - 1,
  });
  if (
    epoch !== S.epoch ||
    v !== S.version ||
    filename !== S.file ||
    previous !== S.previous ||
    !$("#source-content")
  )
    return;
  const sourceHTML =
    `<h3>Code at version ${v + 1}</h3><pre class="source">${e(d.after)}</pre><details open><summary>Changes from the selected version</summary><pre class="source">${
      d.diff
        ? d.diff
            .split("\n")
            .map(
              (l) =>
                `<span class="diff-line ${l.startsWith("+") && !l.startsWith("+++") ? "add" : l.startsWith("-") && !l.startsWith("---") ? "remove" : l.startsWith("@@") ? "meta" : ""}">${e(l)}</span>`,
            )
            .join("")
        : "No changes in this file."
    }</pre></details><small class="mono">SHA-256 : ${e(d.sha256)}</small>`;
  if(liveUpdate)LiveDOM.update($('#source-content'),sourceHTML);else $('#source-content').innerHTML=sourceHTML;
  $('#source-content').liveLoaded=true;
}
function filesPage() {
  const filter=$('#file-search')?.value?.toLowerCase()||'';
  return `<div class="files-grid"><section class="panel"><h3>Sources and reports</h3><label class="check"><input id="raw-files" type="checkbox" ${S.showRawFiles?'checked':''}>Include raw fight, tool and provider artifacts (large)</label><input id="file-search" type="search" placeholder="Filter paths..." aria-label="Filter files" style="width:100%;margin-bottom:12px"><label class="check"><input id="engine-files" type="checkbox">Include static engine data</label><small>${fmt(S.files.length)} available files</small><div id="file-list" class="file-list">${fileButtons(S.files.filter(file=>file.path.toLowerCase().includes(filter)))}</div></section><section class="panel"><div id="file-title" data-live-preserve class="panel-title"></div><div id="file-content" data-live-preserve>Select a file.</div></section></div>`;
}
function fileButtons(files) {
  if (!$("#engine-files")?.checked) files = files.filter((f) => !f.engine_data);
  return (
    files
      .slice(0, 1500)
      .map(
        (f) =>
          `<button class="file-button ${S.file === f.path ? "active" : ""}" data-action="file" data-path="${e(f.path)}">${e(f.path)} <small>· ${fmt(f.size / 1024, 1)} Ko</small></button>`,
      )
      .join("") +
    (files.length > 1500 ? "<small>Filter to find more files.</small>" : "")
  );
}
async function loadFile(path, liveUpdate=false) {
  S.file = path;
  const epoch = S.epoch;
  const titleHTML =
    `<h3 class="mono" style="overflow-wrap:anywhere">${e(path)}</h3>${/\.(md|json)$/i.test(path) ? `<div class="actions">${btn("Raw", "file-mode", 'data-mode="raw"')}${btn("Rendered", "file-mode", 'data-mode="rendered"')}</div>` : ""}<a class="button small" href="/api/file?${query({ run: S.run, path, download: 1 })}" download>Download</a>`;
  if(liveUpdate)LiveDOM.update($('#file-title'),titleHTML);else $('#file-title').innerHTML=titleHTML;
  const response = await fetch("/api/file?" + query({ run: S.run, path }));
  const content = await response.text();
  if (epoch !== S.epoch || S.file !== path) return;
  S.filePreview = {
    path,
    content: response.ok ? content : JSON.parse(content).error || content,
  };
  renderFileView(liveUpdate);
  $$(".file-button").forEach((n) =>
    n.classList.toggle("active", n.dataset.path === path),
  );
}
function eventsPage(data) {
  return `<section class="panel"><h2>Event log</h2><p class="muted">Calls, responses, reservations, tools and evaluations. Opening an event checks its artifact hash.</p><div class="toolbar"><label for="event-session">Conversation</label><select id="event-session"><option value="">All conversations</option>${S.detail.sessions
    .filter(scopeAccept)
    .map(
      (s) =>
        `<option value="${e(s.id)}" ${S.session === s.id ? "selected" : ""}>${e(s.model)} · ${e(sessionLabel(s))}</option>`,
    )
    .join(
      "",
    )}</select><span class="muted">${fmt(data.total)} events</span></div>${table(
    ["N°", "Timestamp", "Model / conversation", "Type", ""],
    data.events.map(
      (v) =>
        `<tr><td>${v.id}</td><td>${date(v.at)}</td><td>${e(S.detail.sessions.find((s) => s.id === v.session)?.model || "Competition")}<small>${e(strategyName(v.session))}</small></td><td><code>${e(v.kind)}</code></td><td>${btn("View artifact", "event", `data-id="${v.id}"`)}${S.detail.sessions.some((s) => s.id === v.session) ? btn("Open conversation", "session-conversation", `data-session="${e(v.session)}"`) : ""}</td></tr>`,
    ),
  )}<div class="pager"><span>Events ${data.total ? S.offset + 1 : 0}-${Math.min(data.total, S.offset + 100)}</span><div class="actions">${btn("← Previous", "event-page", `data-offset="${Math.max(0, S.offset - 100)}" ${S.offset === 0 ? "disabled" : ""}`)}${btn("Next →", "event-page", `data-offset="${S.offset + 100}" ${S.offset + 100 >= data.total ? "disabled" : ""}`)}</div></div></section>`;
}
function stageText(stage) {
  const references=String(stage).match(/^evaluations\/g(\d+)-references-panel$/);
  if(references)return `Round ${Number(references[1])+1}: selected reference opponents`;
  const previous=String(stage).match(/^evaluations\/g(\d+)-previous$/);
  if(previous)return `Round ${Number(previous[1])+1} vs Round ${Number(previous[1])} (unscored)`;
  const stageRound = String(stage).match(
    /^(?:g(\d+)-tournament|evaluations\/g(\d+)-panel)$/,
  );
  if (stageRound)
    return `Round ${Number(stageRound[1] ?? stageRound[2]) + 1}: ${stageRound[1] ? "tournament" : "reference evaluation"}`;
  return (
    {
      ".": "Tournament",
      tournament: "Round 1: tournament",
      "g1-tournament": "Round 2: tournament",
      "evaluations/g0-panel": "Round 1: reference evaluation",
      "evaluations/g1-panel": "Round 2: reference evaluation",
      préparation: "Preparation tests (unscored)",
      training: "Preparation tests (unscored)",
    }[stage] || stage
  );
}
function matchCategory(match,kind) {
  if(kind==='all')return true;
  if(kind==='selfplay')return !!match.mirror;
  if(!kind||kind==='competition')return match.kind==='competition'&&!match.mirror;
  if(kind==='reference_strategies')return !match.mirror&&isReferenceEvaluation(match);
  if(kind==='references')return !match.mirror&&(match.kind==='competition'||isReferenceEvaluation(match));
  if(kind==='progression')return match.kind==='progression'||match.previous_round_comparison;
  return match.kind===(kind||'competition');
}
// Fights are filtered and paginated by /api/matches?page=1 (same rules as before).
function matchPageArgs() {
  const f=S.matchFilters||{},scope=runScope();
  const args={run:S.run,page:'1'};
  for(const key of ['kind','stage','scored','exclude_same_model','entrant_model','opponent_model','round','track','entrant','opponent','search','outcome'])
    if(f[key])args[key]=f[key];
  for(const key of ['model','round','track','replicate'])if(scope[key])args['scope_'+key]=scope[key];
  return args;
}
function matchSubset() {return S.matchPage?.matches||[];}
function normalizeMatchFilters() {
  const f = S.matchFilters ||= {};
  if(String(f.round||'').startsWith('stage:')) {f.stage=f.round.slice(6);f.round='all';}
  // Preserve precise old matrix links, while exposing independent model/round filters.
  const oldRound=String(f.round||'').match(/^g(\d+)-(control|feedback)$/);
  if(oldRound) {f.round=String(Number(oldRound[1])+1);f.track=oldRound[2];}
  if(f.round==='initial')f.round='1';
  if(['control','feedback'].includes(f.round)) {f.track=f.round;f.round='2';}
  const branchRound=String(f.round||'').match(/^(\d+):(control|feedback)$/);
  if(branchRound) {f.round=String(Number(branchRound[1])+1);f.track=branchRound[2];}
  if(f.stage) {const stage=String(f.stage).match(/g(\d+)-(?:tournament|(?:references-)?panel)/);if(!f.round)f.round=stage?String(Number(stage[1])+1):'all';}
  if(f.entrant && !f.entrant_model) {const identity=overviewIdentity(f.entrant);f.entrant_model=identity.model;if(!f.round)f.round=String(identity.generation+1);}
  if(f.opponent && !f.opponent_model)f.opponent_model=overviewIdentity(f.opponent).model;
  if(f.opponent_model)f.opponent_model=referenceLabel(f.opponent_model);
  return f;
}
function matchesPage() {
  const f = normalizeMatchFilters();
  const page=S.matchPage||{matches:[],total:0,category_total:0,participants:[],rounds:[],training_matches:0};
  const participants=page.participants;
  const rows = matchSubset();
  const categoryTotal = page.category_total;
  const trainingCount = page.training_matches;
  const referenceCount = page.reference_matches || 0;
  S.matchPath =
    rows.find((m) => m.path === S.matchPath)?.path || rows[0]?.path || null;
  return `${indexingNotice(page.indexing)}<details class="fight-category-guide"><summary>Which fights count toward standings?</summary>${fightPurposeGuide()}<p>Self-play means the same strategy and team on both sides (A vs A); it is a diagnostic. Swapping two different strategies (A vs B, then B vs A) is standard tournament play and both fights count. Engine failures (process timeout, crash or unreadable output) are unscored and retried when the fight pool runs again, including Resume. Their logs are available in the fight details. Preparation tests are separate and unscored. Self-play outcome filters refer to the blue side.</p></details>${trainingCount ? `<p id="training-count">${trainingCount} preparation tests stored separately. ${btn("View preparation tests", "show-training")}</p>` : ""}${referenceCount && f.kind!=='reference_strategies' ? `<p id="reference-count">${fmt(referenceCount)} fights against the reference strategies, unscored and listed separately. ${btn("View reference fights", "show-reference-fights")}</p>` : ""}${selectField(
    "Match category",
    "match-kind",
    [
      ["competition", "Ranked tournament fights"],
      ["reference_strategies", "Fights against reference strategies (unscored)"],
      ["selfplay", "Self-play diagnostics (A vs A, unscored)"],
      ["training", "Preparation tests (unscored)"],
      ["evaluation", "Fixed-baseline evaluations (unscored)"],
      ["references", "Tournament + reference strategy fights"],
      ["progression", "Previous-round comparisons (unscored)"],
      ["all", "All fights"],
    ],
    f.kind || "competition",
  )}<div id="match-origin-scope">${f.stage ? notice('Stage selected from overview: '+e(stageText(f.stage))) : ''}${f.entrant || f.opponent ? notice(`Exact versions selected from the matrix: ${e(strategyName(f.entrant||'Any participant'))} vs ${e(strategyName(f.opponent||'Any opponent'))}. Changing the shared filters selects models across versions.`) : ''}</div><div class="match-filters">${field("Search", "match-search", f.search || "", "search", "", 'id="match-search"')}${selectField('Opponent model','match-opponent-model',[['','All opponents'],...[...new Set(participants.map(referenceLabel))].map(model=>[model,participantName(model)])],f.opponent_model||'')}${selectField(
    f.kind==='selfplay'?"Outcome for blue side":"Outcome for selected participant (otherwise blue side)",
    "match-outcome",
    [
      ["", "All outcomes"],
      ["win", "Wins"],
      ["draw", "Draws"],
      ["loss", "Losses"],
      ["failure", "Engine failures (unscored)"],
      ["completed", "Completed"],
    ],
    f.outcome || "",
  )}<div class="actions">${btn("Reset fight options", "clear-match-filters")}<span id="match-filter-count" class="muted">${matchCountText(page)}</span></div></div>${categoryTotal || rows.length ? `<div class="match-layout"><div id="match-list" class="match-list">${matchButtons(rows)}</div><section class="panel" id="match-detail" data-live-preserve>${rows.length ? "Loading match..." : !categoryTotal && f.kind==='selfplay'?empty("No self-play diagnostics", "No optional A-vs-A diagnostics were recorded for this competition.") : !categoryTotal && (!f.kind || f.kind === "competition") ? empty("No competition matches yet", "Models may still be preparing their strategies.", btn("View preparation tests", "show-training")) : empty("No matches found", "Change or clear the filters.")}</section></div>` : empty("No competition matches yet", "Models may still be preparing their strategies.", btn("View preparation tests", "show-training"))}`;
}
function matchButtons(rows) {
  return (
    rows
      .slice(0, 800)
      .map(
        (m) =>
          `<button class="match-card ${m.path === S.matchPath ? "active" : ""}" data-action="match" data-path="${e(m.path)}"><span class="badge ${m.stage.includes("panel") ? "blue" : ""}">${e(stageText(m.stage))}</span>${m.result.reference_cache?.hit?badge("Cached reference","green"):""}${m.excluded_from_results?badge("Excluded from results","orange"):m.mirror?badge("Self-play · unscored","orange"):m.kind==='evaluation'?badge("Fixed baseline · unscored","blue"):m.kind==='progression'?badge("Previous round · unscored","blue"):m.kind === "training" ? badge("Preparation · unscored", "orange") : ""}<strong>${e(strategyName(m.sides[0]))}<br><span class="muted">vs</span> ${e(strategyName(m.sides[1]))}</strong><small>Seed ${e(m.seed)} · ${m.result.status === "completed" ? (m.result.winner_side === -1 ? "Draw" : "Winner: " + (m.mirror?(m.result.winner_side===0?"Blue side":"Orange side"):e(strategyName(m.sides[m.result.winner_side])))) : e(text(m.result.status))}</small></button>`,
      )
      .join("") +
    ((S.matchPage?.total||rows.length) > rows.length ? `<small>Showing the first ${rows.length} of ${fmt(S.matchPage.total)} matches. Filter to find others.</small>` : "")
  );
}
async function matchSourceDialog(path,side) {
  const run=S.run,epoch=S.epoch;
  clearInterval(replayTimer);replayTimer=null;
  if($('#replay-play'))$('#replay-play').textContent='▷';
  const source=await api('/api/match/source',{run,path,side});
  if(epoch!==S.epoch||run!==S.run)return;
  const match=S.matches.find(match=>match.path===path);
  S.matchSource={path,side};
  openDialog('Executed code',`${side===0?'Blue':'Orange'} · ${strategyName(match?.sides[side]||'Unknown')}`,
    `<p>The archived files used in this fight, including preparation tests. Editing a current workspace does not change this snapshot.</p>${selectField('Source file','executed-source-file',source.files.map(file=>[file,file]),source.path)}<pre class="source" id="executed-source-content">${e(source.content)}</pre><small class="mono" id="executed-source-hash">SHA-256: ${e(source.sha256)}</small>`);
}
function fightTimingView(result, record={}) {
  const timing=result.timings||{};
  const rows=[['Scenario & source snapshots',timing.scenario_and_sources_seconds],['Engine data staging',timing.data_staging_seconds],['Java process',timing.java_process_seconds],['Reading & hashing result',timing.result_read_seconds],['Data cleanup',timing.data_cleanup_seconds],['Reference cache lookup & copy',timing.cache_reuse_seconds],['Worker pipeline',record.work_seconds??timing.fight_wall_seconds],['Artifact verification',record.verification_seconds],['Waiting for publication',record.publication_wait_seconds]].filter(([,value])=>Number.isFinite(value));
  if(!rows.length)return '';
  return `<details class="quiet-details"><summary>Execution timing</summary>${table(['Phase','Seconds'],rows.map(([name,value])=>`<tr><td>${e(name)}</td><td>${fmt(value,3)}</td></tr>`))}${timing.data_hardlinked_files!=null?`<small>${timing.data_hardlinked_files} engine data files linked · ${timing.data_copied_files||0} copied · ${fmt((timing.data_copied_bytes||0)/1048576,2)} MB copied</small>`:''}</details>`;
}
const REPLAY_SIDE_COLORS=['#5278e5','#c77749'];
// Model chart colors per side; blue/orange for self-play or when both sides would share a color.
function replayColors(row) {
  if(row?.mirror)return {colors:REPLAY_SIDE_COLORS,names:['Blue','Orange']};
  const colors=(row?.sides||[]).map((id,side)=>{
    const model=overviewIdentity(id).model,color=overviewColor(model);
    return overviewPalette.colors?.has(model)?color:REPLAY_SIDE_COLORS[side];
  });
  return colors.length===2&&colors[0].toLowerCase()!==colors[1].toLowerCase()
    ?{colors,names:['Side 1','Side 2']}:{colors:REPLAY_SIDE_COLORS,names:['Blue','Orange']};
}
const replayTeamColor=team=>(R?.colors||REPLAY_SIDE_COLORS)[team===1?0:1];
async function loadMatch() {
  clearInterval(replayTimer);
  replayTimer = null;
  const path = S.matchPath,
    epoch = S.epoch,
    data = await runResource("/api/match", { run: S.run, path });
  if (epoch !== S.epoch || S.matchPath !== path) return;
  const row = S.matches.find((m) => m.path === path),
    result = data.result;
  const palette=replayColors(row);
  const rounds=row.sides.map(id=>overviewIdentity(id).generation);
  const sharedRound=rounds.length>1&&rounds.every(round=>Number.isFinite(round)&&round===rounds[0]);
  const sources=(await api('/api/match/sources',{run:S.run,path})).sources;
  if(epoch!==S.epoch||S.matchPath!==path)return;
  $("#match-detail").innerHTML =
    `<div class="panel-title"><div><h2>${result.status === "completed" ? (result.winner_side === -1 ? "Draw" : "Winner: " + (row.mirror?palette.names[result.winner_side]+" side":e(strategyName(row.sides[result.winner_side])))) : e(text(result.status))}</h2><small>Seed ${e(row.seed)} · ${result.turns == null ? "N/A turns" : countLabel(result.turns, "turn")} · ${fmt(result.elapsed_seconds, 2)} s</small></div>${status(result.status)}</div>${row.excluded_from_results?notice("This fight is kept in history and excluded from the results."):""}${row.kind === "progression" ? notice('Previous-round comparison. Diagnostic only: no tournament points and not sent as model feedback.') : row.kind === "training" ? notice("Preparation test requested by the model. Editable scripts; excluded from competition standings and matrices.", "warn") : row.kind==='evaluation'?notice("Fixed-baseline evaluation: a submitted strategy faces frozen Round 1 opponents or fixed scripts. Used to measure progress; excluded from standings and model feedback."):row.mirror?'':notice("Frozen strategies: these scripts cannot change during this round.")}${result.reference_cache?.hit?notice("Cached fixed-reference fight: exact scripts, teams, scenario, seed and engine settings were reused. This occurrence did not execute the engine."):""}${row.mirror ? notice("Self-play diagnostic: identical strategy and team on both sides. Excluded from standings and model feedback; inspect the replay for side advantages and runtime behavior.") : ""}<div class="replay-sources">${row.sides.map((id,side)=>`<div><strong style="border-left:4px solid ${palette.colors[side]};padding-left:6px">${palette.names[side]} · ${e(strategyName(id))}</strong>${sources.find(source=>source.side===side)?.available?btn('View executed code','match-source',`data-side="${side}" data-path="${e(path)}"`):'<small>No archived source available</small>'}${S.detail.sessions.some(session=>session.id===id)?`<a class="button" href="#${query({view:'run',run:S.run,tab:'code',session:id})}">Code history</a>`:''}</div>`).join('')}</div>${
      data.replay
        ? `<div class="replay-legend">${Object.entries(row.sides)
            .map(
              ([side, id]) =>
                `<p style="border-left:3px solid ${palette.colors[side]};padding-left:6px"><strong>Side ${Number(side) + 1}${palette.names[side].startsWith('Side')?'':' · '+palette.names[side]}</strong>: ${e(strategyName(id,{includeRound:!sharedRound}))}</p>`,
            )
            .join(
              "",
            )}</div><svg id="replay-board" class="board" role="img" aria-label="Match map and entity positions"></svg><div class="replay-controls">${btn("▷", "replay-play", 'id="replay-play" aria-label="Play or pause"')}${btn("←", "replay-prev", 'aria-label="Previous action"')}<input id="replay-range" type="range" min="0" max="${data.replay.events.length}" value="0" aria-label="Replay position">${btn("→", "replay-next", 'aria-label="Next action"')}<select id="replay-speed" aria-label="Playback speed"><option value="400">× 1</option><option value="150">× 2</option><option value="50">× 4</option></select></div><div class="toolbar"><strong id="replay-label" style="font-size:11px"></strong><span class="spacer"></span><span id="replay-count" class="muted" style="font-size:10px"></span></div><div id="replay-entities" class="entity-list"></div><div id="replay-events" class="event-list"></div><p class="muted" style="font-size:10px;margin-top:13px">${e(data.replay.note)}${data.replay.unknown_codes.length ? " Actions not visualized: " + e(data.replay.unknown_codes.join(", ")) + "." : ""}</p>`
        : notice(
            e(result.error || "No replay is available for this match."),
            "warn",
          )
    }${data.statistics ? combatStatistics(data.statistics) : ""}${fightTimingView(result,S.matches.find(match=>match.path===path)?.timings||{})}${raw(result, "Full metrics: computation, errors and result")}${data.scenario ? raw(data.scenario, "Exact match scenario") : ""}${raw(data.provenance, "Strategies, hashes and provenance")}${data.outcome ? raw(data.outcome, "Full raw replay, actions and logs") : ""}`;
  $('#match-detail').liveLoaded=true;
  S.combatStatistics = data.statistics;
  $$(".match-card").forEach((n) =>
    n.classList.toggle("active", n.dataset.path === path),
  );
  if (data.replay) {
    R = {
      ...data.replay,
      fight: data.outcome.fight,
      colors: palette.colors,
      index: 0,
      cache: new Map(),
    };
    R.cellsById = new Map(R.cells.map((c) => [c.id, c]));
    R.initial = {
      entities: Object.fromEntries(
        R.fight.leeks.map((l) => [
          l.id,
          { ...l, maxLife: l.life, born: !l.summon, alive: !l.summon },
        ]),
      ),
      actor: null,
      turn: 1,
      last: null,
    };
    R.cache.set(0, structuredClone(R.initial));
    renderReplay(0);
  }
}
function replayState(index) {
  const checkpoint = Math.floor(index / 100) * 100,
    start = R.cache.has(checkpoint) ? checkpoint : 0;
  const state = structuredClone(R.cache.get(start) || R.initial),
    entity = (id) => state.entities[id];
  for (let i = start; i < index; i++) {
    const ev = R.events[i],
      a = ev.raw,
      code = a[0];
    state.last = ev;
    state.turn = ev.turn;
    if (code === 7) state.actor = a[1];
    if (code === 10 && entity(a[1])) entity(a[1]).cellPos = a[2];
    if ([101, 108, 109, 110, 111].includes(code) && entity(a[1])) {
      entity(a[1]).life = Math.max(0, entity(a[1]).life - a[2]);
      if (a[3]) entity(a[1]).maxLife = Math.max(0, entity(a[1]).maxLife - a[3]);
    }
    if (code === 107 && entity(a[1]))
      entity(a[1]).maxLife = Math.max(1, entity(a[1]).maxLife - a[2]);
    if (code === 103 && entity(a[1]))
      entity(a[1]).life = Math.min(
        entity(a[1]).maxLife,
        entity(a[1]).life + a[2],
      );
    if (code === 104 && entity(a[1])) {
      entity(a[1]).life += a[2];
      entity(a[1]).maxLife += a[2];
    }
    if (code === 112 && entity(a[1])) entity(a[1]).maxLife += a[2];
    if (code === 5 && entity(a[1])) {
      entity(a[1]).alive = false;
      entity(a[1]).life = 0;
    }
    if (code === 9 && entity(a[2]) && a[4] === 1) {
      entity(a[2]).cellPos = a[3];
      entity(a[2]).alive = true;
      entity(a[2]).born = true;
      entity(a[2]).summoner = a[1];
    }
    if (code === 105 && entity(a[2]))
      Object.assign(entity(a[2]), {
        cellPos: a[3],
        life: a[4],
        maxLife: a[5],
        alive: true,
        born: true,
      });
    if ((i + 1) % 100 === 0) R.cache.set(i + 1, structuredClone(state));
  }
  return state;
}
function replayEventText(value,entities) {
  const text=String(value||'');
  // Match complete numbered names, longest first, and escape every text segment.
  const labels=Object.values(entities).map(v=>({label:`${v.name} (#${v.id})`,team:v.team})).sort((a,b)=>b.label.length-a.label.length);
  let output='',offset=0;
  while(offset<text.length) {
    let next=null;
    for(const item of labels){const at=text.indexOf(item.label,offset);if(at>=0&&(!next||at<next.at))next={...item,at};}
    if(!next){output+=e(text.slice(offset));break;}
    output+=e(text.slice(offset,next.at))+`<strong class="replay-name" style="color:${replayTeamColor(next.team)}">${e(next.label)}</strong>`;
    offset=next.at+next.label.length;
  }
  return output;
}
function replayLeekGlyph(entity) {
  const leaves=entity.summon
    ? '<path class="leek-leaf-back" d="M0-8C-5-10-7-14-6-18C-1-17 1-13 0-8Z"/><path class="leek-leaf-front" d="M0-8C0-14 3-17 7-17C7-12 4-9 0-8Z"/>'
    : '<path class="leek-leaf-back" d="M-2-9C-8-12-10-18-9-24C-4-22 0-16 1-10Z"/><path class="leek-leaf-mid" d="M-1-9C-4-15-4-23-1-28C3-23 4-15 2-9Z"/><path class="leek-leaf-front" d="M0-9C1-17 6-22 11-23C10-16 6-11 2-9Z"/>';
  const body=entity.summon
    ? '<rect class="leek-stalk" x="-5.5" y="-9" width="11" height="12" rx="4"/>'
    : '<path class="leek-stalk" d="M-4-12Q0-10 4-12L3.5 0Q3 4 0 4Q-3 4-3.5 0Z"/><path class="leek-stalk-line" d="M0-9V0"/>';
  return `<g class="replay-leek ${entity.summon?'replay-leek-summon':''}" aria-hidden="true">${leaves}${body}<path class="leek-team-band" d="M-3.5-1Q0 1 3.5-1L3 1.5Q0 4-3 1.5Z"/><text class="entity-label leek-label" x="0" y="-5" style="font-size:${String(entity.id).length>2?3.5:5}px">${e(entity.id)}</text></g>`;
}
function renderReplay(index) {
  if (!R || !$("#replay-board")) return;
  index = Math.max(0, Math.min(R.events.length, index));
  R.index = index;
  const state = replayState(index),
    entities = Object.values(state.entities),
    obstacles = R.fight.map.obstacles || {};
  const xmax = Math.max(...R.cells.map((c) => c.x)),
    ymax = Math.max(...R.cells.map((c) => c.y));
  $("#replay-board").setAttribute(
    "viewBox",
    `-20 -42 ${xmax + 40} ${ymax + 66}`,
  );
  const shot =
      state.last && [12, 16].includes(state.last.code)
        ? R.cellsById.get(state.last.raw[state.last.code === 12 ? 2 : 1])
        : null,
    actor = state.entities[state.actor],
    origin = actor ? R.cellsById.get(actor.cellPos) : null;
  $("#replay-board").innerHTML =
    R.cells
      .map(
        (c) =>
          `<polygon class="tile ${obstacles[c.id] ? "obstacle" : ""}" points="${c.x - 12},${c.y} ${c.x},${c.y - 6} ${c.x + 12},${c.y} ${c.x},${c.y + 6}"><title>Cell ${c.id}${obstacles[c.id] ? " · obstacle" : ""}</title></polygon>`,
      )
      .join("") +
    (shot && origin
      ? `<line x1="${origin.x}" y1="${origin.y}" x2="${shot.x}" y2="${shot.y}" stroke="#df8f45" stroke-width="2" stroke-dasharray="3 2"/>`
      : "") +
    entities
      .filter((v) => v.born)
      .sort((a,b)=>(R.cellsById.get(a.cellPos)?.y||0)-(R.cellsById.get(b.cellPos)?.y||0)||
        (R.cellsById.get(a.cellPos)?.x||0)-(R.cellsById.get(b.cellPos)?.x||0))
      .map((v) => {
        const c = R.cellsById.get(v.cellPos);
        if (!c) return "";
        const color = replayTeamColor(v.team);
        return `<g data-entity="${v.id}" data-summon="${!!v.summon}" class="replay-unit ${v.alive ? "" : "dead"}" transform="translate(${c.x} ${c.y})" style="--entity-color:${color}"><ellipse class="leek-footprint" cx="0" cy="3" rx="9" ry="3.5" fill="${color}" opacity=".2"/>${state.actor === v.id ? `<ellipse class="replay-active-ring" cx="0" cy="3" rx="11" ry="5" fill="none" stroke="${color}" stroke-width="1.2"/>` : ""}${replayLeekGlyph(v)}<rect class="replay-hp-track" x="-9" y="-34" width="18" height="2" rx="1"/><rect class="replay-hp-value" x="-9" y="-34" width="${18 * Math.max(0, Math.min(1, v.life / (v.maxLife || 1)))}" height="2" rx="1" fill="${color}"/><title>${e(v.name)} · ${v.life}/${v.maxLife} HP · cell ${v.cellPos}</title></g>`;
      })
      .join("");
  $("#replay-range").value = index;
  $("#replay-label").textContent = state.last
    ? `Turn ${state.turn} · ${state.last.text}`
    : "Initial positions";
  $("#replay-count").textContent = `Action ${index} / ${R.events.length}`;
  // One column per side, leeks then summons, in engine order.
  const card = (v) => { const color = replayTeamColor(v.team);
    return `<div class="entity-card" style="border-left:3px solid ${color}"><strong style="color:${color}">${v.summon ? "◆ Summon · " : "● "}${e(v.name)} (#${v.id})</strong><span style="float:right">${v.life} / ${v.maxLife} HP</span><div class="hp-track"><div class="hp-fill" style="width:${Math.max(0, Math.min(100, (100 * v.life) / (v.maxLife || 1)))}%;background:${color}"></div></div></div>`; };
  const born = entities.filter((v) => v.born);
  $("#replay-entities").innerHTML = [...new Set(born.map((v) => v.team))].sort((a, b) => a - b)
    .map((team) => `<div class="entity-column">${born.filter((v) => v.team === team).sort((a, b) => !!a.summon - !!b.summon).map(card).join("")}</div>`)
    .join("");
  $("#replay-events").innerHTML = R.events
    .slice(Math.max(0, index - 20), Math.min(R.events.length, index + 30))
    .map(
      (ev, i) =>
        `<button class="event-line ${ev.index === index - 1 ? "active" : ""} ${state.entities[ev.actor]?'actor':''}"${state.entities[ev.actor]?` style="--actor:${replayTeamColor(state.entities[ev.actor].team)}"`:''} data-action="replay-step" data-index="${Math.max(0, index - 20) + i + 1}"><span class="mono">${ev.index + 1}</span> · T${ev.turn} · ${replayEventText(ev.text,state.entities)} <span class="muted mono">${e(pretty(ev.raw))}</span></button>`,
    )
    .join("");
  if (index === R.events.length) {
    clearInterval(replayTimer);
    replayTimer = null;
    $("#replay-play").textContent = "▷";
  }
}
function playReplay() {
  if (!R) return;
  if (replayTimer) {
    clearInterval(replayTimer);
    replayTimer = null;
    $("#replay-play").textContent = "▷";
    return;
  }
  if (R.index === R.events.length) renderReplay(0);
  $("#replay-play").textContent = "Ⅱ";
  replayTimer = setInterval(
    () => renderReplay(R.index + 1),
    Number($("#replay-speed").value),
  );
}
function comparisonRuns() {
  return listedRuns().filter(run=>!run.archived&&!run.error);
}
function comparisonRunName(id) {
  return chartRunName(id)||S.boot.runs.find(run=>run.id===id)?.name||id;
}
function comparisonSelectionChips(expanded=false) {
  const chips=(S.compareSelection||[]).map(id=>`<button type="button" class="compare-chip" data-action="compare-remove" data-run="${e(id)}" aria-label="Remove ${e(comparisonRunName(id))} (${e(id)})"><span>${e(comparisonRunName(id))}<small>${e(id)}</small></span><span aria-hidden="true">×</span></button>`);
  return chips.slice(0,4).join('')+(chips.length>4?`<details class="compare-more-selected" ${expanded?'open':''}><summary>${chips.length-4} more selected runs</summary><div>${chips.slice(4).join('')}</div></details>`:'');
}
function updateComparisonSelection() {
  const picker=$('#compare-picker');if(!picker)return;
  const selected=new Set(S.compareSelection||[]),term=(S.compareSearch||'').trim().toLowerCase(),mode=S.compareMode||'';
  let shown=0;
  for(const row of $$('.compare-run-row',picker)) {
    const matches=(!term||row.dataset.search.includes(term))&&(!mode||row.dataset.mode===mode);
    row.hidden=!matches;if(matches)shown++;
    const input=$('input',row);input.checked=selected.has(input.value);
    input.disabled=!!S.compareBusy||(selected.size>=200&&!input.checked);
  }
  $('#compare-selection-count').textContent=countLabel(selected.size,'run')+' selected';
  $('#compare-visible-count').textContent=`${shown} of ${comparisonRuns().length} runs shown`;
  $('#compare-no-runs').hidden=shown>0;
  $('#compare-selected').innerHTML=comparisonSelectionChips(!!$('.compare-more-selected')?.open);
  $('#compare-selected').hidden=!selected.size;
  $('[data-action="compare-selection"]',picker).disabled=!selected.size||S.compareBusy;
  $('[data-action="compare-selection"]',picker).textContent=S.compareBusy?'Comparing…':'Compare selected runs';
  $('[data-action="compare-clear"]',picker).disabled=!selected.size||S.compareBusy;
  $('[data-action="compare-select-shown"]',picker).disabled=!!S.compareBusy;
  for(const chip of $$('.compare-chip'))chip.disabled=!!S.compareBusy;
  $('#comparison-result').setAttribute('aria-busy',String(!!S.compareBusy));
  const stale=$('#comparison-stale');
  if(stale)stale.hidden=!S.comparison||JSON.stringify([...selected].sort())===JSON.stringify([...(S.compareApplied||[])].sort());
}
function comparePage() {
  const runs=comparisonRuns(),eligible=new Set(runs.map(run=>run.id));
  S.compareSelection=(S.compareSelection||[]).filter(id=>eligible.has(id));
  const selected=S.compareSelection;
  return head('Compare benchmarks','Choose runs, then compare their scores against the same fixed opponents.')+GroupComparison.tabs('compare')+
    `<details class="compare-picker" id="compare-picker" ${S.comparison?'':'open'}><summary><strong id="compare-selection-count">${countLabel(selected.length,'run')} selected</strong><span>Choose or change runs</span></summary><div class="compare-picker-body">
      <div id="compare-error" class="notice error" role="alert" tabindex="-1" hidden></div>
      <div class="compare-search"><input type="search" id="compare-search" aria-label="Search benchmark runs" placeholder="Find a run by name or ID" value="${e(S.compareSearch||'')}"><label>Type<select id="compare-mode" aria-label="Run type">${[['','All runs'],['api','API & subscription'],['mock','Built-in strategies'],['provided','Provided strategies']].map(([value,label])=>`<option value="${value}" ${S.compareMode===value?'selected':''}>${label}</option>`).join('')}</select></label></div>
      <div class="compare-list-toolbar"><span id="compare-visible-count" aria-live="polite">${runs.length} runs shown</span>${btn('Select shown','compare-select-shown')}${btn('Clear selection','compare-clear',selected.length?'':'disabled')}</div>
      <div class="comparison-select" role="group" aria-label="Benchmark runs">${runs.map(run=>{
        const mode=run.simulated===true?'mock':run.simulated===false?'api':'provided';
        return `<label class="compare-run-row" data-search="${e((run.name+' '+run.id+' '+chartRunName(run.id)).toLowerCase())}" data-mode="${mode}"><input type="checkbox" name="compare-run" value="${e(run.id)}" ${selected.includes(run.id)?'checked':''}><span class="compare-run-name"><strong>${e(comparisonRunName(run.id))}</strong><small>${e(run.id)}</small></span><span class="compare-run-meta">${date(run.created_at)}<small>${mode==='mock'?'Built-in strategies':mode==='api'?'API / subscription':'Provided strategies'} · ${countLabel(run.models||0,'participant')}</small></span></label>`;
      }).join('')}</div><p id="compare-no-runs" class="muted" ${runs.length?'hidden':''}>${runs.length?'No runs match these filters. Change the search or run type.':'No benchmark runs available. Run a benchmark to start comparing results.'}</p>
      <div class="compare-picker-footer"><small>Up to 200 runs. Exports are excluded from this list.</small>${btn('Compare selected runs','compare-selection',selected.length?'':'disabled',true)}</div>
    </div></details><div id="compare-selected" class="compare-selected" aria-label="Selected runs" ${selected.length?'':'hidden'}>${comparisonSelectionChips()}</div>
    <div id="comparison-stale" class="notice warn" role="status" hidden>Selection changed. Compare selected runs again to update these results.</div>
    <div id="comparison-result">${S.comparison?comparisonResult(S.comparison):`<div class="compare-intro"><h2>Start with the runs you want to compare</h2><p>Scores use complete conversations against fixed opponents. Runs with different rules or preparation settings stay in separate groups.</p></div>`}</div>`;
}
function comparisonRunScores(group) {
  const scores=new Map();
  for(const point of group.series) {
    const key=`${point.model}/${point.model_signature}/g${point.generation}/${point.condition}`;
    if(!scores.has(key))scores.set(key,new Map());
    const runs=scores.get(key);
    if(!runs.has(point.run))runs.set(point.run,{sum:0,count:0,excluded:0});
    const value=runs.get(point.run);
    if(Number.isFinite(point.score)&&!point.failed){value.sum+=point.score;value.count++;}
    else value.excluded++;
  }
  return scores;
}
function comparisonRunValues(scores,key,run) {
  const value=scores.get(key)?.get(run)||{sum:0,count:0,excluded:0};
  return {...value,score:value.count?value.sum/value.count:null};
}
function comparisonDifference(score,reference) {
  if(score==null)return '<span class="compare-delta unavailable">No complete score</span>';
  if(reference==null)return '<span class="compare-delta unavailable">No reference score</span>';
  const delta=(score-reference)*100,absolute=Math.abs(delta);
  if(absolute<1e-10)return '<span class="compare-delta">0 pp · unchanged</span>';
  return `<span class="compare-delta ${delta>0?'positive':'negative'}">${delta>0?'+':'−'}${absolute<.05?'&lt;0.1':fmt(absolute,1)} pp <small>${delta>0?'higher':'lower'}</small></span>`;
}
function comparisonGroup(group,index) {
  const times=new Map(group.series.map(point=>[point.run,point.created_at]));
  const runs=[...group.runs].sort((a,b)=>(times.get(a)||0)-(times.get(b)||0)||a.localeCompare(b));
  const saved=S.compareReferences?.[group.id],reference=runs.includes(saved)?saved:runs[0];
  const columns=[reference,...runs.filter(id=>id!==reference)];
  const rows=orderCandidates(group.models,model=>model.model,(a,b)=>a.generation-b.generation||a.condition.localeCompare(b.condition),{run:runs.length===1?runs[0]:null});
  const values=comparisonRunScores(group);
  const scores=rows.map(model=>{
    const base=comparisonRunValues(values,model.key,reference);
    return `<tr><th scope="row"><strong>${e(participantName(model.model))}</strong><small>${e(generationLabel(model.generation))} · ${e(text(model.condition))}</small><small>${e(model.participant?.model||model.participant?.profile||'')}</small>${raw(model.participant,'Settings')}</th>${columns.map(id=>{
      const value=comparisonRunValues(values,model.key,id);
      return `<td data-sort-value="${value.score==null?'':value.score}" ${id===reference?'class="compare-reference"':''}><strong class="compare-score">${value.score==null?'—':pct(value.score)}</strong>${id===reference?'<span class="compare-delta">Reference</span>':comparisonDifference(value.score,base.score)}<small class="compare-samples">${countLabel(value.count,'complete conversation')}${value.excluded?` · ${value.excluded} incomplete`:''}</small></td>`;
    }).join('')}</tr>`;
  }).join('');
  const pooled=table(['Model / round / track','Mean score','Complete conversations','Incomplete','Runs','API cost','Input / output','Errors','Size (B)'],group.models.map(model=>`<tr><td><strong>${e(participantName(model.model))}</strong><small>${generationLabel(model.generation)} · ${text(model.condition)}</small>${raw(model.participant,'Participant configuration')}</td><td>${pct(model.score)}</td><td>${model.conversations}</td><td>${model.excluded}</td><td>${model.runs}</td><td>${money(model.cost_usd)}</td><td>${fmt(model.input_tokens)} / ${fmt(model.output_tokens)}</td><td>${fmt(model.errors)}</td><td>${fmt(model.participant?.model_size_billion,3)}</td></tr>`));
  return `<section class="comparison-group" data-comparison-group="${e(group.id)}"><div class="comparison-group-head"><div><h2 tabindex="-1">Comparison group ${index+1}</h2><p>${countLabel(runs.length,'run')} · ${group.protocol.simulated?'built-in strategies':'API / subscription'} · same rules and fixed opponents</p></div><label class="compare-reference-control">Reference run<select data-comparison-reference="${e(group.id)}" aria-label="Reference run for comparison group ${index+1}">${runs.map(id=>`<option value="${e(id)}" ${id===reference?'selected':''}>${e(comparisonRunName(id))} · ${e(id)}</option>`).join('')}</select></label></div>
    <p class="compare-difference-note">Differences are in percentage points (pp), relative to the reference run. ${runs.length===1?'Add another compatible run to see differences.':'A higher score is not by itself evidence of a reliable improvement.'}</p>
    <div class="compare-score-scroll" role="region" aria-label="Scores for comparison group ${index+1}" tabindex="0"><table class="compare-scores"><thead><tr><th scope="col">Model / round / track</th>${columns.map(id=>`<th scope="col" ${id===reference?'class="compare-reference"':''}><button type="button" class="compare-sort" title="Sort by ${e(comparisonRunName(id))} (${e(id)})"><span>${e(comparisonRunName(id))} <span aria-hidden="true">↕</span></span><small>${e(id)}</small>${id===reference?'<span class="compare-reference-label">Reference</span>':''}</button></th>`).join('')}</tr></thead><tbody>${scores}</tbody></table></div>
    ${columns.length>1?'<p class="compare-scroll-hint">Scroll the scores sideways to see the other runs.</p>':''}
    <details class="comparison-disclosure"><summary>Score history & chart</summary><section class="comparison-chart"><div class="panel-title"><h3>Score history</h3>${chartActions()}</div>${lineChart(group)}</section></details>
    <details class="comparison-disclosure"><summary>Pooled scores & resource totals</summary>${pooled}</details>
    <details class="comparison-disclosure"><summary>Rules & included runs</summary><div class="compare-run-links">${runs.map(id=>`<a href="#${query({view:'run',run:id,tab:'summary'})}">${e(comparisonRunName(id))}<small>${e(id)}</small></a>`).join('')}</div>${raw(group.protocol,'Scenario, seeds, opponents and preparation settings')}${raw(group.series,'Individual conversation scores')}</details>
  </section>`;
}
function lineChart(group) {
  const runs = [
    ...new Map(group.series.map((p) => [p.run, p.created_at])).entries(),
  ].sort((a, b) => a[1] - b[1]);
  if (!runs.length) return "";
  const series = new Map(),
    labels = new Map(),
    colors = new Map(),
    candidates = new Map(),
    references = overviewReferenceLevels(null);
  for (const p of group.series) {
    if (p.score == null || p.failed) continue;
    const key = `${p.model_signature}/g${p.generation}/${p.condition}`;
    candidates.set(key,p.model);
    if(p.participant?.reference)references.set(p.model,p.participant.reference);
    labels.set(
      key,
      `${participantName(p.model)} · ${generationLabel(p.generation)} ${text(p.condition)}${savedParticipantName(p.model)?'':' · '+p.model_id}`,
    );
    if (!series.has(key)) series.set(key, new Map());
    if (!colors.has(key)) colors.set(key,comparisonChartColor(p.model,p.participant,runs.length===1?p.run:null)||seriesColor(colors.size));
    const data = series.get(key);
    if (!data.has(p.run)) data.set(p.run, []);
    data.get(p.run).push(p.score);
  }
  const keys=orderCandidates(series.keys(),key=>candidates.get(key),undefined,{run:runs.length===1?runs[0][0]:null,references});
  const W = 780,
    H = 260,
    L = 48,
    T = 20,
    B = 215,
    right = 745,
    X = (i) =>
      L +
      (runs.length === 1
        ? (right - L) / 2
        : (i * (right - L)) / (runs.length - 1)),
    Y = (v) => B - v * (B - T);
  const labelLimit=Math.min(24,Math.max(6,Math.floor((right-L)/runs.length/7)));
  const runLabel=(id,time)=>{
    const full=chartRunName(id)||id;
    const characters=Array.from(full);
    return characters.length>labelLimit?characters.slice(0,labelLimit-1).join('')+'…':full;
  };
  const chart = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Score history across competitions">${[0, 0.25, 0.5, 0.75, 1].map((v) => `<line x1="${L}" x2="${right}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e9edf5"/><text x="0" y="${Y(v) + 4}">${v * 100} %</text>`).join("")}${runs.map(([id, t], i) => `<text x="${X(i)}" y="240" text-anchor="middle">${e(runLabel(id,t))}<title>${e(chartRunName(id)||id)}</title></text>`).join("")}${[
    ...series,
  ]
    .map(([key, data]) => {
      const label = labels.get(key),
        points = runs.map(([id], i) => {
          const values = data.get(id);
          return values
            ? {
                id,
                x: X(i),
                y: Y(values.reduce((a, b) => a + b, 0) / values.length),
                v: values.reduce((a, b) => a + b, 0) / values.length,
              }
            : null;
        });
      const segments=[];let segment=[];
      for(const point of points){if(point)segment.push(point);else if(segment.length){segments.push(segment);segment=[];}}
      if(segment.length)segments.push(segment);
      return `${segments.filter(part=>part.length>1).map(part=>`<polyline points="${part.map(point=>`${point.x},${point.y}`).join(' ')}" fill="none" stroke="${colors.get(key)}" stroke-width="2" data-chart-model="${e(key)}" data-chart-label="${e(label)}"/>`).join('')}${points
        .filter(Boolean)
        .map(
          (p) =>
            `<circle cx="${p.x}" cy="${p.y}" r="4" fill="${colors.get(key)}" tabindex="0" data-chart-model="${e(key)}" data-chart-label="${e(label)} · ${e(chartRunName(p.id)||p.id)} · ${pct(p.v)}"><title>${e(label)} · ${e(chartRunName(p.id)||p.id)} : ${pct(p.v)}</title></circle>`,
        )
        .join("")}`;
    })
    .join("")}</svg>`;
  return (
    `<div class="chart-filterable" data-chart-key="history:${e(JSON.stringify(group.protocol))}"><div class="evolution-scroll">`+chart +'</div>'+
    `<div class="chart-legend">${keys.map(key => `<span tabindex="0" data-chart-model="${e(key)}" data-chart-label="${e(labels.get(key))}"><i class="dot" style="background:${colors.get(key)}"></i>${e(labels.get(key))}</span>`).join("")}</div></div>`
  );
}
function comparisonResult(data) {
  return `${data.groups.length>1?notice(`${data.groups.length} groups have different protocols. Scores are compared only within each group.`):''}${data.groups.map(comparisonGroup).join('')}${data.excluded.length?`<section class="comparison-excluded"><h2>${countLabel(data.excluded.length,'run')} not included</h2>${data.excluded.map(row=>`<div><strong>${e(comparisonRunName(row.run))}<small>${e(row.run)}</small></strong><span>${e(row.reason)}</span></div>`).join('')}</section>`:''}${!data.groups.length?empty('No comparable results yet','These runs need completed evaluations against the same fixed opponents. Adjust the selection to compare another set of runs.'):''}<details class="comparison-method"><summary>How these comparisons are calculated</summary><p>${e(data.explanation)}</p><p>Each run score is the equal-weight mean of its complete conversations for that model, round and track. Difference = run score − reference-run score, expressed in percentage points. Missing or incomplete results are never scored as zero.</p></details>`;
}
function helpPage() {
  return (
    head("Help", "Experiment design, scoring and recorded data.") +
    `<section class="panel"><h2>Documentation</h2><div class="actions">${btn("Interface guide", "reference", 'data-document="ui"')}${btn("API providers and pricing", "reference", 'data-document="providers"')}${btn("Strategy authoring", "reference", 'data-document="authoring"')}${btn("Game rules", "reference", 'data-document="rules"')}${btn("Realistic stats", "reference", 'data-document="stats"')}${btn("API usage guide", "reference", 'data-document="api-guide"')}${btn("LeekScript API reference", "reference", 'data-document="api"')}</div></section>` +
    `<div class="help-grid">${[
      [
        "Participants and conversations",
        "A profile selects a provider, exact model, parameters and prices. Each repetition starts an independent conversation and produces LeekScript 4 code.",
      ],
      [
        "Initial and improved strategies",
        "Later rounds continue two tracks from their submitted files. The feedback track can inspect previous tournament results; the no-feedback track cannot.",
      ],
      [
        "Scores and panels",
        "A win earns 1 point, a draw 0.5 and a loss 0. Scores average completed ranked matches; self-play is excluded. The full reference panel includes frozen initial strategies and fixed handwritten controls.",
      ],
      [
        "Mock participants",
        "Mocks follow predefined scripts. Compilation, diagnostics and Java matches are real, but the generated strategies do not measure LLM performance.",
      ],
      [
        "Preparation limits and quality benchmarks",
        "A model call is one API response; tool calls are the requested actions such as writing code or testing a team. New competitions have no arena preparation limits. Leave optional limits blank to compare final strategy quality and measure the resources each model actually uses. Existing configurations and demos retain their limits.",
      ],
      [
        "Team building and equipment",
        "Shared mode fixes the team and equipment for all participants. Participant mode lets each model choose up to the maximum team size, a script per member, weapons and chips. Members can have different stats; realistic mode validates each capital allocation. Allowlists, slots and member level restrict equipment. In realistic mode, RAM also sets chip capacity; weapon capacity is 2 below level 100, 3 below 200, then 4. Competition caps can only reduce these capacities. Successful configure_team calls create team.json versions, inherited by improvement branches. The item selector shows the pinned player equipment catalog; items above the leek level are locked in realistic mode. Weapon IDs use the catalog item field; chip IDs use catalog keys. Replay events use template IDs.",
      ],
      [
        "Costs and tokens",
        "Prices are dated USD rates per million tokens. Costs use reported usage. Missing usage stays unknown. Reservations are estimates, not confirmed provider bills.",
      ],
      [
        "File history",
        "Successful tool writes create versions. Failed proposals remain in the conversation but do not create versions. Submitted sources are frozen.",
      ],
      [
        "Match replay",
        "The schematic replay shows positions, attacks, HP, healing and deaths. Some effects are not animated. Raw engine events remain available.",
      ],
      [
        "Match matrix",
        "Click wins, draws, losses or failures to open matching fights. Scores link to completed fights. Filters include stage, participant, opponent and outcome. Wins and losses use the row participant as the reference, regardless of its match side.",
      ],
      [
        "Comparing competitions",
        "Scores against fixed opponents are averaged per complete conversation. Different scenarios, seeds, engines, budgets or mock/real modes form separate groups.",
      ],
      [
        "Stop and resume",
        "Stopping keeps checkpoints. Resume verifies code, engine, sources and settings. Calls with unknown outcomes require billing reconciliation. Clone a configuration to start a different run.",
      ],
      [
        "Model seeds",
        "OpenAI and Gemini accept seeds on supported models. Anthropic does not expose a seed. A seed does not guarantee identical output. Compare the full recorded request, not just the system prompt.",
      ],
      [
        "Local files and keys",
        "UI settings and logs are in .arena/ui; results are in runs. Keys entered in the UI stay in server memory until shutdown. Keys supplied through environment variables remain managed by your system.",
      ],
    ]
      .map(
        ([title, body]) =>
          `<section class="panel"><h2>${title}</h2><p class="muted">${body}</p></section>`,
      )
      .join("")}</div>`
  );
}
document.addEventListener("click", async (event) => {
  const node = event.target.closest("[data-action]");
  if (!node || node.disabled) return;
  event.preventDefault();
  const a = node.dataset.action;
  const busy = startBusy(node.matches('button')?node:null, {quiet:true});
  try {
    if (Object.hasOwn(GroupComparison.ACTIONS,a)) await GroupComparison.ACTIONS[a](node);
    else if (a === 'participant-groups' || a === 'new-participant-group') participantGroupDialog();
    else if (a === 'edit-participant-group') participantGroupDialog(node.dataset.id);
    else if (a === 'profile-groups') profileGroupsDialog(node.dataset.id);
    else if (a === 'delete-participant-group') {
      const group=S.boot.participant_groups.find(g=>g.id===node.dataset.id);
      openDialog('Delete group',group.name,`<p>Profiles and competition selections are kept.</p><form data-form="delete-participant-group" data-id="${e(group.id)}"><div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button primary">Delete group</button></div></form>`);
    } else if (a === 'group-select-visible' || a === 'group-clear-visible') {
      for(const row of $$('.group-member:not([hidden])'))$('input',row).checked=a==='group-select-visible';
    } else if (a === 'add-competition-group') {
      const id=$('[name=participant_group]', $('#competition-form')).value;
      const group=S.boot.participant_groups.find(g=>g.id===id);
      if(!group)throw Error('Choose a participant group first.');
      let added=0;
      for(const checkbox of $$('#competition-form input[name=participant]'))if(group.members.includes(checkbox.value)&&!checkbox.checked){checkbox.checked=true;added++;}
      updateCompetitionSelection();
      $('#group-selection-status').textContent=`${added} added from ${group.name}. ${$$('#competition-form input[name=participant]:checked').length} participants selected.`;
    } else if (a === 'clear-competition-participants') {
      for(const checkbox of $$('#competition-form input[name=participant]'))checkbox.checked=false;
      updateCompetitionSelection();
      $('#group-selection-status').textContent='No participants selected.';
    } else if (a === 'new-workspace') workspaceDialog();
    else if (a === 'edit-workspace') workspaceDialog(node.dataset.id);
    else if (a === 'open-workspace') await chooseWorkspace(node.dataset.id);
    else if (a === 'reload-workspace') await renderRoute();
    else if (a === 'workspace-members') workspaceMembers(node.dataset.id);
    else if (a === 'workspace-select-visible' || a === 'workspace-clear-visible') {
      for(const row of $$('.workspace-member:not([hidden])'))$('input',row).checked=a==='workspace-select-visible';
    }
    else if (a === 'move-workspace') {
      const row=S.boot.runs.find(r=>r.id===node.dataset.run);
      openDialog('Move competition',row.name,`<form data-form="move-workspace" data-run="${e(row.id)}">${selectField('Workspace','workspace_id',workspaceOptions(),row.workspace_id||'')}<button type="submit" class="button primary">Move</button></form>`);
    } else if (a === 'delete-workspace') {
      openDialog('Delete workspace',workspaceName(node.dataset.id),`<p>Competitions and configurations will become unassigned. Their files and results are kept.</p><form data-form="delete-workspace" data-id="${e(node.dataset.id)}"><div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button primary">Delete workspace</button></div></form>`);
    } else if (a === 'chart-colors' || a === 'run-chart-colors') chartColorsDialog(a==='run-chart-colors'?S.run:null);
    else if (['candidate-up','candidate-down','candidate-order-reset'].includes(a)) {
      const select=$('[data-candidate-order]',node.form),selected=select.options[select.selectedIndex];
      if(a==='candidate-order-reset') {
        const options=[...select.options].sort((left,right)=>Number(left.dataset.defaultIndex)-Number(right.dataset.defaultIndex));
        select.append(...options);
        select.dataset.orderChange='reset';
      } else {
        const neighbor=a==='candidate-up'?selected?.previousElementSibling:selected?.nextElementSibling;
        if(!neighbor)return;
        if(a==='candidate-up')neighbor.before(selected);else neighbor.after(selected);
        select.dataset.orderChange='custom';
      }
      if(selected)select.value=selected.value;
    }
    else if (a === 'report-pricing') await reportPricingDialog();
    else if (a === 'providers' || a === 'new-provider') providersDialog();
    else if (a === 'edit-provider') providersDialog(node.dataset.id);
    else if (a === 'provider-models') {node.disabled=true;try{await providerModels(node.dataset.id);}finally{node.disabled=false;}}
    else if (a === 'delete-provider') {await api('/api/provider/delete',{id:node.dataset.id},true);await refreshBoot();providersDialog();}
    else if (a === "go") navigate(node.dataset.view);
    else if (a === "character-tab") {
      $$("[data-member-build]").forEach((card) => {
        card.hidden = card.dataset.memberBuild !== node.dataset.index;
      });
      $$(".character-tabs button").forEach((button) => {
        const selected = button === node;
        button.setAttribute("aria-pressed", String(selected));
        button.classList.toggle("primary", selected);
      });
    } else if (a === "reference") {
      const document = await api("/api/reference", {
        document: node.dataset.document,
      });
      openDialog(
        document.title,
        "Repository documentation",
        `<div class="markdown">${markdownView(document.content)}</div>`,
      );
    } else if (a === "refresh") {
      runReadCache.clear();S.detailFetchedAt=0;
      await refreshBoot();
      await renderRoute();
      toast("Data refreshed.");
    } else if (a === "new-participant") participantDialog();
    else if (a === "list-models") {
      const form = node.closest("form"),
        f = new FormData(form);
      node.disabled = true;
      try {
        const data = await api(
          "/api/models",
          {
            provider: f.get("provider"),
            api_key_env: f.get("api_key_env"),
            secret: f.get("secret") || null,
            endpoint: f.get("endpoint") || null,
          },
          true,
        );
        if (!form.isConnected) return;
        S.catalogModels = data.models;
        $("#available-models").hidden = false;
        $("#model-search-field").hidden = false;
        $("#model-search").value = "";
        renderModelCatalog();
        const excluded = data.excluded || [];
        $("#excluded-models").hidden = !excluded.length;
        $("#excluded-model-list").innerHTML = excluded
          .map((m) => `<p><code>${e(m.id)}</code><br>${e(m.reason)}</p>`)
          .join("");
        $("#model-list-status").textContent =
          `${data.models.length} candidate models listed by this API key · ${excluded.length} incompatible models excluded${data.truncated ? " · partial catalog" : ""}. Catalog visibility does not guarantee chat/tool access; no generation request was made.`;
      } catch (error) {
        if (form.isConnected)
          $("#model-list-status").textContent =
            error.message + "; manual entry is available.";
      } finally {
        node.disabled = false;
      }
    } else if (a === "select-model") {
      node.closest("form").elements.model.value = node.dataset.model;
      $("#model-search").value = node.dataset.model;
      renderModelCatalog();
    } else if(a==='test-model') {
      openDialog('Test model',node.dataset.id,`<p>One small request per test. May use subscription quota or incur API charges; usage and cost are saved separately from competitions.</p><div class="actions">${btn('Connection · 16 output tokens','run-model-test',`data-id="${e(node.dataset.id)}" data-mode="text"`)}${btn('Tools · 128 output tokens','run-model-test',`data-id="${e(node.dataset.id)}" data-mode="tools"`)}</div><div id="model-test-result" role="status"></div>`);
    } else if(a==='run-model-test') {
      const buttons=$$('[data-action=run-model-test]');buttons.forEach(button=>button.disabled=true);
      const resultElement=$('#model-test-result');resultElement.textContent='Waiting for the provider…';
      try {
        const result=await api('/api/model-test',{id:node.dataset.id,mode:node.dataset.mode},true);
        if(resultElement.isConnected)resultElement.innerHTML=`<p><strong>${e(result.accepted?'API accepted the request':result.error)}</strong></p><p>${Number(result.seconds).toFixed(2)} s · Output cap ${result.output_cap} · Cost ${result.cost_usd==null?'unknown':'$'+e(result.cost_usd)}${result.mode==='tools'?' · '+(result.tool_call_returned?'Tool call received':'No tool call returned at this output cap'):''}</p><details><summary>Usage and diagnostics</summary><pre>${e(pretty(result))}</pre></details>`;
      } finally {buttons.forEach(button=>button.disabled=false);}
    } else if (a === "edit-participant") participantDialog(node.dataset.id);
    else if (a === 'use-as-reference') {
      const enabled=node.dataset.enabled==='yes';
      await api('/api/participant/use-as-reference',{id:node.dataset.id,enabled},true);
      $('#dialog').close();
      await refreshBoot();
      await renderRoute();
      toast(enabled?'Reference strategy added. Benchmarks with the same game rules can now be measured against it.':'No longer a reference strategy. Benchmarks that already use it keep it.');
    }
    else if (a === "delete-participant") {
      await api("/api/participant/delete", { id: node.dataset.id }, true);
      await refreshBoot();
      await renderRoute();
      toast("Profile removed. Existing competitions keep their settings.");
    } else if (a === "close-dialog") {
      $("#dialog").close();
      S.logJob = null;
    } else if(a==='run-appearance-dialog') {
      runAppearanceDialog();
    } else if(a==='run-appearance') {
      if(!RUN_APPEARANCES.some(item=>item.id===node.dataset.palette))return;
      localStorage.setItem('arena-run-palette',node.dataset.palette);
      document.body.dataset.runPalette=node.dataset.palette;
      for(const button of $$('#dialog [data-action="run-appearance"]')) {
        const selected=button===node;button.setAttribute('aria-pressed',String(selected));
        $('.palette-selection',button).textContent=selected?'Selected':'Use palette';
      }
    } else if(a==='benchmark-add-participant') {
      const form=$('#competition-form');
      S.editConfig=readCompetition(form);
      S.benchmarkWorkspace=form.elements.workspace_id.value;
      S.editReasoningOverrides=competitionReasoningOverrides(form);
      S.benchmarkAddingParticipant=true;
      participantDialog();
    } else if (a === "new-competition" || a === "new-demo") {
      if(node.dataset.workspace)setWorkspace(node.dataset.workspace);
      S.editDraft = null;
      S.benchmarkOpen = new Set();
      S.benchmarkWorkspace=S.workspace==='unassigned'?'':S.workspace;
      S.editReasoningOverrides = {};
      S.editReuse = null;
      S.editConfig =
        a === "new-demo" ? structuredClone(S.boot.demo_config) : freshConfig();
      S.savedScenario = null;
      navigate("editor");
      if (S.view === "editor") await renderRoute();
    } else if (
      a === "preset-simple" ||
      a === "preset-dream" ||
      a === "preset-dream-json" ||
      a === "preset-dream-refresh" ||
      a === "preset-llm"
    ) {
      const form=$("#competition-form"),config=readCompetition(form);
      const reasoningOverrides=competitionReasoningOverrides(form);
      node.disabled = true;
      try {
        if (a === "preset-simple")
          config.scenario = structuredClone(S.boot.default_config.scenario);
        else if (a === "preset-llm")
          config.scenario = structuredClone(S.boot.participant_scenario);
        else {
          $("#preset-status").textContent =
            a === "preset-dream-refresh"
              ? "Refreshing the saved public team…"
              : "Loading the saved Dream team preset…";
          const args =
            a === "preset-dream-json"
              ? { snapshot: JSON.parse($("#dream-snapshot").value) }
              : a === "preset-dream-refresh"
                ? { refresh: true }
                : {};
          config.scenario = (await api("/api/dream-team", args, true)).scenario;
        }
        S.editConfig = config;
        S.savedScenario = null;
        S.editReasoningOverrides = reasoningOverrides;
        await renderRoute();
      } catch (error) {
        $("#preset-status").textContent =
          error.message + ". The current roster was kept.";
        throw error;
      } finally {
        node.disabled = false;
      }
    } else if (a === "edit-draft") {
      $("#dialog").close();
      const d = S.boot.drafts.find((d) => d.id === node.dataset.id);
      S.editDraft = d.id;
      S.benchmarkWorkspace=d.workspace_id||'';
      S.editConfig = structuredClone(d.config);
      S.savedScenario = d.config.scenario;
      S.editReasoningOverrides = d.reasoning_overrides||{};
      const reuse=d.config.reuse_preparations;
      S.editReuse=reuse?{source:reuse.source,eligible:reuse.models}:null;
      if(reuse) {
        try {
          const source=await api('/api/run',{run:reuse.source});
          S.editReuse.eligible=reusableCompetitionModels(source);
        } catch(error) {
          toast(error.message,true);
        }
      }
      navigate("editor");
    } else if(a==='expand-messages'||a==='collapse-messages') {
      for(const message of $$('.message-shell'))message.open=a==='expand-messages';
    } else if(a==='reset-run-filters') {
      Object.assign(runScope(),{model:'',round:'',track:'',replicate:''});S.session=null;S.offset=0;
      overviewSettings().round='all';overviewSettings().model='';
      navigate('run',{run:S.run,tab:S.tab});
    } else if(a==='show-analysis') {
      selectChartExplorer('run-analysis',node.dataset.analysis.replace('analysis-',''),{focus:true});
    } else if(a==='expand-chart') {await toggleChartFullScreen(node);
    } else if(a==='export-chart') {await downloadChart(node);
    } else if (a === 'expand-activity') {
      const details=$('#competition-activity-details');
      if(details){details.open=true;$('summary',details).focus();}
    } else if (a === "delete-draft") {
      const draft=S.boot.drafts.find(d=>d.id===node.dataset.id);
      if(!draft)throw new Error('Saved configuration no longer exists.');
      openDialog('Delete competition configuration?',draft.config.name,
        `<p>This permanently deletes this saved configuration and its settings. Existing runs, conversations, strategies and match results are kept.</p><form data-form="delete-draft" data-id="${e(draft.id)}"><div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button danger">Delete configuration</button></div></form>`);
      $('#dialog .form-footer [data-action="close-dialog"]').focus();
    } else if (a === "clone-run" || a === 'clone-run-reuse') {
      S.editDraft = null;
      S.benchmarkOpen = new Set();
      S.benchmarkWorkspace=S.workspace==='unassigned'?'':S.workspace;
      S.editConfig = structuredClone(S.detail.metadata.config);
      S.savedScenario = S.detail.metadata.config.scenario;
      S.editReasoningOverrides = {};
      delete S.editConfig.reuse_preparations;
      S.editReuse=null;
      if(a==='clone-run-reuse') {
        const eligible=reusableCompetitionModels(S.detail);
        if(!eligible.length)throw Error('No API participant has a settled submission for every round, repetition and feedback track.');
        S.editReuse={source:S.run,eligible};
        S.editConfig.reuse_preparations={source:S.run,models:eligible};
      }
      S.editConfig.name += " (copy)";
      navigate("editor");
    } else if (a === "preview-plan") {
      const form=$("#competition-form"),config=readCompetition(form),
        p = await api("/api/plan", { config, start_from:roundOneSource(form), reasoning_overrides:competitionReasoningOverrides(form) }, true);
      $("#plan-preview").innerHTML = planMarkup(p);
    } else if (a === "import-config") {
      const config = JSON.parse($("#import-config").value);
      await api("/api/plan", { config }, true);
      S.editConfig = config;
      S.savedScenario = config.scenario;
      S.editReasoningOverrides = {};
      S.editReuse=config.reuse_preparations?{source:config.reuse_preparations.source,eligible:config.reuse_preparations.models}:null;
      $("#main").innerHTML = competitionEditor();
      updateStatPreviews();
      updateCompetitionSelection();
      toast("Configuration imported. Review before saving.");
    } else if (a === "show-training")
      navigate("run", { run: S.run, tab: "matches", kind: "training" });
    else if (a === "show-reference-fights")
      navigate("run", { run: S.run, tab: "matches", kind: "reference_strategies" });
    else if (a === 'show-engine-failures')
      navigate('run',{run:S.run,tab:'matches',kind:'all',stage:node.dataset.stage,outcome:'failure'});
    else if (a === "launch") await launchDialog(node.dataset.id);
    else if (a === "edit-run-participants") await runParticipantsDialog();
    else if (a === "run-reference-strategies") referenceEvaluationDialog();
    else if (a === "run-metric-collection") runMetricCollectionDialog();
    else if (a === 'live-fight-workers') {
      const workers=S.activity?.requested_parallel_fights??S.detail.execution_control?.parallel_fights??S.detail.roster?.parallel_fights??S.detail.metadata.config?.parallel_fights??1;
      openDialog('Fight workers','Apply during execution, without Stop / Resume.',`<form data-form="live-fight-workers">${field('Simultaneous fights','parallel_fights',workers,'number','Lowering this value lets current fights finish; new jobs use the new limit. No upper cap.','required min="1" step="1"')}<div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button primary">Apply now</button></div></form>`);
    }
    else if (a === 'run-remaining-fights') {
      await api('/api/run/run-fights',{run:S.run},true);toast('Remaining fights requested from frozen submissions. No model requests will be sent.');await refreshBoot();
    }
    else if (a === 'compact-storage') {
      if(!confirm('Fights recorded before the compact store still use one folder each. Move them into the compressed store (about 20x smaller)? Each file is checked before its folder is deleted. Newer fights are already stored compactly. Keep the competition stopped until this finishes: it can take hours on large runs.'))return;
      await api('/api/run/compact-storage',{run:S.run},true);toast('Storage compaction started. Follow it in the run log.');await refreshBoot();
    }
    else if (a === 'retry-failed-fights') {
      await api('/api/run/retry-fights',{run:S.run},true);toast('Engine fight retries requested. Model conversations are not restarted.');await refreshBoot();
    }
    else if(a==='provider-limits') {
      const data=await api('/api/run/provider-limits',{run:S.run});
      S.providerLimitEndpoints=data.endpoints;
      openDialog('Provider concurrency','Applies while this competition runs',`<form data-form="provider-limits"><p>Maximum simultaneous API requests per endpoint, shared by all its models and repetitions. Local endpoints default to one. Blank means only the competition-wide limit applies. Existing requests finish normally.</p>${data.endpoints.map((item,index)=>field(item.endpoint,'endpoint-'+index,item.limit??'','number',item.models.join(', '),'min="1" step="1"')).join('')}<div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button primary">Save limits</button></div></form>`);
    }
    else if(a==='toggle-automatic-retries') {
      const paused=node.dataset.paused==='true';
      await api('/api/conversation/retry-policy',{run:S.run,session:node.dataset.session,paused},true);
      toast(paused?'Automatic retries paused. Any current request can finish.':'Automatic retries enabled. Continue now to retry immediately.');
      await renderRoute();
    }
    else if (a === "resume") await launchDialog(null, S.run);
    else if (a === 'billing-recovery'||a==='reconcile-session') {
      const detail=await api('/api/run',{run:S.run});
      billingRecoveryDialog(detail,node.dataset.session);
    } else if (a === 'billing-fill-zero') {
      for(const input of node.form.querySelectorAll('[data-billing-session]'))if(!input.value)input.value='0';
    }
    else if (a === 'pause-conversation') {
      await api('/api/conversation/recover',{run:S.run,session:node.dataset.session,action:'pause'},true);
      toast('Pause requested. Saved files and history are retained.');await refreshBoot();
    }
    else if (a === 'resume-conversation') {
      resumeConversationDialog(node.dataset.session);
    }
    else if (a === 'recover-conversation' || a === 'restart-conversation') {
      if (a==='restart-conversation') {
        openDialog('Restart preparation',strategyName(node.dataset.session),`<p>Start a fresh conversation with an empty workspace for this round. Previous exchanges and files are archived. Active preparation statistics and session limits start afresh. Previous attempts remain archived; their API charges still count toward the shared spending limit. Other participants and completed competition fights are kept.</p><form data-form="restart-conversation" data-session="${e(node.dataset.session)}"><div class="form-footer">${btn('Cancel','close-dialog')}<button type="submit" class="button primary">Restart preparation</button></div></form>`);
      } else {
        await api('/api/conversation/recover',{run:S.run,session:node.dataset.session,action:'continue'},true);
        toast(node.textContent.includes('Finalize')?'Finalization queued. No further request will be sent for this preparation.':'Continuation queued. Other conversations keep running.');await refreshBoot();
      }
    }
    else if (a === "retry-session") await retryDialog(node.dataset.session);
    else if (a === "open-run") navigate("run", { run: node.dataset.run });
    else if (a === "tab")
      navigate("run", {
        run: S.run,
        tab: node.dataset.tab,
        session: S.session,
        model: S.modelFilter,
      });
    else if (a === "conversation-journal")
      navigate("run", {
        run: S.run,
        tab: "events",
        model: S.modelFilter,
        session: S.session,
      });
    else if (a === "test-provider") {
      openDialog("Test provider API", "One billed request; returned tools are never executed.",
        `<form data-form="provider-probe" data-session="${e(node.dataset.session)}"><label>Request<select name="mode"><option value="minimal">Minimal prompt + one simple tool</option><option value="current">Current prompt + full arena tool set</option></select></label><p>Stop the competition first if it is running. Uses this conversation's saved model and reasoning settings. Output is capped at 1,024 tokens. Usage and charges count toward the existing limits; files, history and submitted strategies are preserved.</p><label class="check"><input type="checkbox" name="confirm_paid" required>I authorize this billed API diagnostic.</label><div class="form-footer">${btn("Cancel", "close-dialog")}<button class="button primary" type="submit">Run API test</button></div></form>`);
    }
    else if(a==='engine-performance') {
      let data;
      try{data=await api('/api/fight-performance',{run:S.run});}
      catch(error){if(!/route not found|404/i.test(error.message))throw error;openDialog('Engine performance','Restart the updated arena backend','<p>This running server does not expose engine telemetry. Stop the competition, restart the updated server, then resume the saved run.</p>');return;}
      S.enginePerformance=data;
      const capacity=data.latest.cpu_capacity||{};
      openDialog('Engine performance','Recent measurements, without rereading fight artifacts',`<p>${e(data.units)}</p><p>Python GIL: ${capacity.python_gil_enabled==null?'unknown':capacity.python_gil_enabled?'enabled':'disabled'} · Process affinity: ${capacity.process_affinity_cpus??'unknown'} logical CPUs · Host: ${capacity.host_logical_cpus??'unknown'} logical CPUs</p>${data.samples.length?table(['Time','Engine fights/min','Working / waiting to publish','Python / scheduler cores','Publication / reports','Windows replace waits'],data.samples.slice(-36).reverse().map(row=>`<tr><td>${new Date(row.observed_at*1000).toLocaleTimeString()}</td><td>${fmt(row.throughput.engine_per_minute)}</td><td>${row.computing_workers} / ${row.publication_queue}<small>${row.parallel_fights} configured</small></td><td>${fmt(row.python_cpu_cores,2)} / ${fmt(row.coordinator_cpu_cores,2)}</td><td>${fmt(row.publication_seconds_delta,3)} s / ${fmt(row.phase_seconds_delta.report_publication_seconds||0,3)} s<small>over ${fmt(row.interval_seconds,1)} s</small></td><td>${row.io_delta.windows_replace_backoff_calls||0} · ${fmt(row.io_delta.windows_replace_backoff_seconds||0,3)} s</td></tr>`)):'<p>No samples yet. Measurements are recorded by the updated worker when fights run.</p>'}<p>Publication includes report updates, verification-cache writes and result records. Working threads can be preparing, running Java or verifying; they are not necessarily using a CPU core continuously.</p><h3>Slowest fights in this batch</h3><p>Java and script durations are wall time; Java CPU is actual process CPU time. Script time is included in Java time. Use the artifact directory to inspect the exact frozen sources and replay.</p>${table(['Participants','Seed','Java / CPU / script (s)','Status / artifacts'],(data.latest.slow_fights||[]).map(row=>`<tr><td>${row.participants.map(e).join(' vs ')}</td><td>${row.seed}</td><td>${fmt(row.java_seconds,2)} / ${row.java_cpu_seconds==null?'unknown':fmt(row.java_cpu_seconds,2)} / ${fmt(row.script_seconds,2)}</td><td>${e(row.status)}<small>${e(row.artifact_dir)}</small></td></tr>`))}${btn('Copy engine performance','copy-engine-performance')}`);
    }
    else if(a==='copy-engine-performance') {
      const content=pretty(S.enginePerformance);
      try{await navigator.clipboard.writeText(content);toast('Engine performance copied.');}
      catch{openDialog('Engine performance','Copy measurements',`<textarea readonly rows="20">${e(content)}</textarea>`);}
    }
    else if(a==='load-diagnostics') {
      let server;
      try {server=await api('/api/performance');}
      catch(error) {
        if(!/route not found|404/i.test(error.message))throw error;
        S.loadDiagnostics={server_unavailable:true,browser:[...loadTimings]};
        openDialog('Load diagnostics','The running backend does not expose this diagnostic route',`<p>The interface has been updated, but this server does not provide the matching diagnostics API. Stop the competition, restart the arena server after updating the repository, then resume the saved competition.</p><p>Browser timings can still be copied below.</p>${btn('Copy diagnostics','copy-load-diagnostics')}`);return;
      }
      S.loadDiagnostics={server,browser:[...loadTimings],note:'Stage times are inclusive and can overlap. Thread CPU measures only the request thread; wall time includes waiting. No prompts or credentials are included.'};
      openDialog('Load diagnostics','Recent server requests and browser work',`<p>Stage times include nested work. A large wall time with little thread CPU indicates waiting; store_lock_wait identifies time waiting for the shared data lock.</p>${table(['Request','Elapsed','Thread CPU','Response size','Slowest stages'],[...server.active,...server.recent].slice(0,30).map(row=>`<tr><td>${e(row.route)}${row.finished?'':'<small>In progress: '+e(row.active_stage||'request')+'</small>'}</td><td>${fmt(row.seconds,3)} s</td><td>${row.thread_cpu_seconds==null?'In progress':fmt(row.thread_cpu_seconds,3)+' s'}</td><td>${fmt(row.response_bytes/1024,1)} KB</td><td>${Object.entries(row.stages).sort((a,b)=>b[1].seconds-a[1].seconds).slice(0,5).map(([name,value])=>e(name)+': '+fmt(value.seconds,3)+' s ('+value.calls+')').join('<br>')}</td></tr>`))}${btn('Copy diagnostics','copy-load-diagnostics')}`);
    }
    else if(a==='copy-load-diagnostics') {
      await navigator.clipboard.writeText(pretty(S.loadDiagnostics));toast('Load diagnostics copied.');
    }
    else if (a === 'copy-scheduling-diagnostics') {
      const data=await api('/api/schedule-audit',{run:S.run,generation:S.activity?.round?S.activity.round-1:undefined});
      const content=pretty(data);
      try {await navigator.clipboard.writeText(content);toast('Scheduling diagnostics copied.');}
      catch {openDialog('Scheduling diagnostics','Submitted strategies, scheduled fights and saved results.',`<textarea readonly class="mono" rows="18">${e(content)}</textarea>`);}
    }
    else if (a === "copy-provider-diagnostics" || a === "copy-usage-diagnostics") {
      const data = a === "copy-usage-diagnostics" ? {
        run: S.run,
        models: (S.detail.metadata.config?.models || []).map(m=>({id:m.id,provider:m.provider,model:m.model,pricing:m.pricing})),
        sessions: S.detail.sessions.map(s=>({id:s.id,model:s.model,status:s.status,calls:s.calls,
          input_tokens:s.input_tokens,output_tokens:s.output_tokens,token_usage_known:s.token_usage_known,
          cost_spent:s.cost_spent,money_reserved:s.money_reserved,in_flight:s.in_flight,usage_receipts:s.usage_receipts})),
      } : await api("/api/provider-diagnostics", {run:S.run, session:node.dataset.session});
      const content = pretty(data);
      let copied = false;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(content);
          copied = true;
        }
      } catch (_) { /* Offer selectable text when clipboard access is denied. */ }
      if (copied) toast("Diagnostics copied. No keys or prompt contents included.");
      else openDialog("Provider diagnostics", "No keys or prompt contents included", `<textarea readonly rows="18">${e(content)}</textarea>`);
    }
    else if (a === "editor-section") {
      const section = document.getElementById(node.dataset.section);
      if (section?.tagName === "DETAILS") section.open = true;
      section?.scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block:"start"});
      section?.setAttribute("tabindex", "-1");
      section?.focus({preventScroll:true});
    }
    else if (a === "conversation-top") {
      cancelConversationAnimation();
      if (S.offset > 0) {
        S.offset = 0; S.explicitOffset = true;
        const url = new URL(location.href), q = new URLSearchParams(url.hash.slice(1));
        q.set("offset", "0"); url.hash = q.toString(); history.replaceState(null, "", url);
        await renderRun(S.epoch);
      }
      if (S.liveConversation) S.liveConversation.userPaused = true;
      $("#conversation-scroll")?.scrollTo({top:0, behavior:matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"});
    }
    else if (a === "conversation-bottom") {
      if (S.liveConversation?.next < S.liveConversation?.total) {
        S.offset = 0; S.explicitOffset = false;
        await renderRun(S.epoch);
      }
      if (S.liveConversation) { S.liveConversation.armed = true; S.liveConversation.userPaused = false; }
      animateConversationTail();
    }
    else if (a === "conversation-latest") {
      await refreshLiveConversation(S.epoch, true);
    } else if (a === "session-diagnostics") {
      const data = await api("/api/session-diagnostics", {
        run: S.run,
        session: node.dataset.session,
      });
      openDialog(
        "Strategy diagnostics",
        strategyName(node.dataset.session),
        sessionDiagnostics(data, true),
      );
    } else if (a === 'saved-source') {
      $('#dialog').close(); navigate('run',{run:node.dataset.run,tab:'code',session:node.dataset.session});
    } else if (a === 'add-reference') {
      const catalog=await api('/api/reference-strategies');
      const saved=S.boot.participants.map(row=>row.spec).filter(model=>savedStrategy(model)&&!model.strategy.origin?.reference);
      openDialog('Add reference strategy','Fixed opponents that make no model calls',`<section class="form-section"><h3>Your saved strategies</h3>
        <p class="muted">${saved.length?'They keep the game rules and team they were written for.':'Open a conversation, then Conversation actions → Save as participant, to use one of your strategies here.'}</p>
        ${saved.map(model=>`<div class="reference-choice"><span><strong>${e(participantName(model.id))}</strong><small class="muted"> · ${e(savedStrategySource(model))}</small></span>${referenceButton(model)}</div>`).join('')}</section>
        <form data-form="reference-strategy"><section class="form-section"><h3>Built-in weapon scripts</h3>${selectField('Reference','reference',catalog.strategies.map(row=>[row.id,row.name]),'passive')}${field('Participant ID','id','reference-passive','text','','required pattern="[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,39}"')}<p>Adapts to the competition scenario when added. Weapon scripts use its supplied equipment; they do not implement chip or summon tactics. These are practical baselines, not certified difficulty levels.</p>${catalog.strategies.map(row=>`<p><strong>${e(row.name)}</strong>: ${e(row.description)} ${row.source ? `<a href="${e(row.source)}" target="_blank" rel="noreferrer">Source (${e(row.license)})</a>` : ''}</p>`).join('')}<button type="submit" class="button primary">Add participant</button></section></form>`);
    } else if (a === "save-strategy") {
      const sid=node.dataset.session;
      openDialog('Save strategy as participant',strategyName(sid),`<form data-form="saved-strategy" data-session="${e(sid)}">${field('Participant ID','id',sid.slice(0,30)+'-fixed','text','Frozen submitted files and team; no LLM calls. Requires the original scenario.','required pattern="[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,39}"')}<label class="check"><input type="checkbox" name="reference">Also use it as a reference strategy</label><button type="submit" class="button primary">Save participant</button></form>`);
    } else if (a === "session-conversation")
      navigate("run", {
        run: S.run,
        tab: "conversation",
        session: node.dataset.session,
      });
    else if (a === "conversation-page" || a === "event-page")
      navigate("run", {
        run: S.run,
        tab: S.tab,
        session: S.session,
        model: S.modelFilter,
        offset: node.dataset.offset,
      });
    else if (a === "version") {
      S.version = Number(node.dataset.version);
      S.previous = null;
      await renderRun(S.epoch);
    } else if (a === "version-message")
      navigate("run", {
        run: S.run,
        tab: "conversation",
        session: S.session,
        model: S.modelFilter,
        offset: Math.floor(Number(node.dataset.message) / 25) * 25,
      });
    else if (a === "file-mode") {
      S.fileMode = node.dataset.mode;
      renderFileView();
    } else if (a === "file") await loadFile(node.dataset.path);
    else if (a === 'open-errors') navigate('run',{run:S.run,tab:'faults'});
    else if (a === 'match-source') await matchSourceDialog(node.dataset.path,Number(node.dataset.side));
    else if (a === "clear-match-filters")
      navigate("run", { run: S.run, tab: "matches" });
    else if (a === "overview-failures") {
      overviewSettings().conversations = "attention";
      $("#overview-conversations").outerHTML = overviewConversations(overviewData(S.detail));
      const detail = $("#overview-conversations");
      detail.open = true;
      detail.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (a === "match") {
      S.matchPath = node.dataset.path;
      await loadMatch();
    } else if(a==='cost-goal-references'||a==='cost-goal-clear') {
      overviewSettings().costGoalTargets=a==='cost-goal-clear'?[]:scoreOpponentChoices().filter(row=>row.reference).map(row=>row.id);refreshCostToBeat();
    } else if(a==='ranking-show-all'||a==='ranking-hide-all') {
      const state=overviewSettings();state.rankingHidden=a==='ranking-hide-all'?[...new Set([...(state.rankingHidden||[]),...rankingModels(overviewData(S.detail))])]:[];
      refreshRanking();
    } else if(a==='matrix-show-all'||a==='matrix-hide-all') {
      const data=overviewData(S.detail);overviewSettings().matrixHidden=a==='matrix-hide-all'?matrixModels(data):[];
      refreshMatrix(data);
    } else if (a === "replay-play") playReplay();
    else if (a === "replay-prev") renderReplay(R.index - 1);
    else if (a === "replay-next") renderReplay(R.index + 1);
    else if (a === "replay-step") renderReplay(Number(node.dataset.index));
    else if (a === 'compare-remove'||a === 'compare-clear'||a === 'compare-select-shown') {
      const selected=new Set(S.compareSelection||[]);
      if(a==='compare-clear')selected.clear();
      else if(a==='compare-remove')selected.delete(node.dataset.run);
      else for(const row of $$('.compare-run-row:not([hidden])')) {
        if(selected.size>=200)break;selected.add($('input',row).value);
      }
      S.compareSelection=[...selected];$('#compare-picker').open=true;updateComparisonSelection();
      if(a==='compare-remove')($$('.compare-chip').find(chip=>chip.checkVisibility())||$('#compare-picker > summary')).focus();
    } else if (a === "compare-selection") {
      if(S.compareBusy)return;
      const runs=[...(S.compareSelection||[])],epoch=S.epoch;
      if(!runs.length)return;
      S.compareBusy=true;updateComparisonSelection();$('#compare-error').hidden=true;
      try {
        const comparison=await api('/api/aggregate',{runs},true);
        if(S.view!=='compare'||epoch!==S.epoch)return;
        S.comparison=comparison;S.compareApplied=runs;
        $('#comparison-result').innerHTML=comparisonResult(comparison);
        $('#compare-picker').open=false;updateComparisonSelection();
        const heading=$('#comparison-result h2');
        if(heading){heading.tabIndex=-1;heading.focus();}
        applyChartVisibility();
      } catch(error) {
        if(S.view==='compare'&&epoch===S.epoch) {
          const output=$('#compare-error');output.textContent=error.message;output.hidden=false;$('#compare-picker').open=true;output.focus();
        }
      } finally {S.compareBusy=false;if(S.view==='compare')updateComparisonSelection();}
    } else if (a === "event") {
      const data = await api("/api/event", { run: S.run, id: node.dataset.id });
      openDialog(
        "Event " + node.dataset.id,
        "Artifact SHA-256 verified.",
        `<pre>${e(pretty(data))}</pre>`,
      );
    } else if (a === "export-run") {
      node.disabled = true;
      const result = await api("/api/export", { run: S.run }, true);
      await refreshBoot();
      toast("Export created: " + result.run);
    } else if (a === "stop-job") {
      await api("/api/stop", { id: node.dataset.id }, true);
      toast("Stop requested. Checkpoints are kept.");
    } else if (a === "copy-log") {
      const content = $("#job-log-live").textContent;
      if (navigator.clipboard?.writeText)
        await navigator.clipboard.writeText(content);
      else {
        const input = document.createElement("textarea");
        input.value = content;
        $("#dialog").append(input);
        input.select();
        const copied = document.execCommand("copy");
        input.remove();
        if (!copied)
          throw new Error(
            "Clipboard unavailable; select and copy the log text.",
          );
      }
      toast("Log copied");
    } else if (a === "message-anchor") {
      event.preventDefault();
      const message = $("#message-" + node.dataset.index), pane = $("#conversation-scroll");
      const shell=message?.querySelector('.message-shell');if(shell)shell.open=true;
      if (message && pane) {
        if (S.liveConversation) S.liveConversation.userPaused = true;
        pane.scrollTo({top:pane.scrollTop + message.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight/2,
          behavior:matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"});
      }
    } else if (a === "job-log") {
      S.logJob = node.dataset.id;
      const data = await api("/api/job", { id: S.logJob });
      openDialog(
        "Run log",
        `${data.job.name} · ${text(data.job.status)}`,
        `${btn("Copy log", "copy-log")}<pre id="job-log-live" class="run-log">${e(data.content || "Initialization...")}</pre><small>Last 128 KB of the log.</small>`,
      );
    }
  } catch (error) {
    showError(error);
  } finally {
    busy();
    node.disabled = false;
  }
});
document.addEventListener("submit", async (event) => {
  if(event.target.dataset.form==='resume-conversation') {
    event.preventDefault();
    try {
      const form=new FormData(event.target);
      await api('/api/conversation/recover',{run:S.run,session:event.target.dataset.session,action:'continue',message:form.get('message'),reasoning_effort:form.get('reasoning_effort')},true);
      $('#dialog').close();toast('Continuation queued.');await refreshBoot();
    } catch(error) {toast(error.message,true);}
    return;
  }
  if(event.target.dataset.form==='restart-conversation') {
    event.preventDefault();
    try {
      await api('/api/conversation/recover',{run:S.run,session:event.target.dataset.session,action:'restart'},true);
      $('#dialog').close();toast('Restart queued. Earlier files and usage are preserved.');await refreshBoot();
    } catch(error) {toast(error.message,true);}
    return;
  }

  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  const submit = event.submitter || $("button[type=submit]", form);
  if (submit) submit.disabled = true;
  const busy = startBusy(submit);
  try {
    const f = new FormData(form),
      type = form.dataset.form;
    if(Object.hasOwn(GroupComparison.FORMS,type)) await GroupComparison.FORMS[type](form);
    else if(type === 'report-pricing') {
      const action=submit?.value;
      await api('/api/run/report-pricing',{run:form.dataset.run,action},true);
      $('#dialog').close();
      runReadCache.clear();S.detailFetchedAt=0;
      await refreshBoot();
      await renderRoute();
      toast(action==='reset'?'Original cost estimates restored.':'Cost estimates recalculated.');
    } else if(type === 'chart-colors') {
      const changes={providers:[],models:[]};
      for(const row of form.querySelectorAll('[data-chart-color]')) {
        const color=$('[data-color-custom]',row).checked?$('[data-color-picker]',row).value:null;
        changes[row.dataset.chartColor].push([row.dataset.colorKey,color]);
      }
      const run=form.dataset.run;
      const models=Object.fromEntries(changes.models);
      const order=$('[data-candidate-order]',form);
      const candidate_order=order?.dataset.orderChange==='custom'?[...order.options].map(option=>option.value):
        order?.dataset.orderChange==='reset'?[]:undefined;
      S.boot.chart_colors=await api('/api/chart-colors',run?{run,models,display_name:f.get('display_name'),candidate_order}:{models,providers:Object.fromEntries(changes.providers)},true);
      $('#dialog').close();
      await renderRoute();
      toast(run?'Chart settings saved.':'Chart colors saved.');
    } else if(type === 'participant-group') {
      const saved=await api('/api/participant-group',{id:form.dataset.id||null,name:f.get('name'),members:f.getAll('member')},true);
      await refreshBoot();await renderRoute();participantGroupDialog(saved.id);toast('Group saved.');
    } else if(type === 'profile-groups') {
      await api('/api/participant/groups',{participant:form.dataset.id,groups:f.getAll('group')},true);
      $('#dialog').close();await refreshBoot();await renderRoute();toast('Memberships saved.');
    } else if(type === 'delete-participant-group') {
      await api('/api/participant-group/delete',{id:form.dataset.id},true);
      await refreshBoot();await renderRoute();participantGroupDialog();toast('Group deleted. Profiles are kept.');
    } else if(type === 'workspace') {
      const saved=await api('/api/workspace',{id:form.dataset.id||null,name:f.get('name'),description:f.get('description')},true);
      $('#dialog').close();await refreshBoot();await chooseWorkspace(saved.id);toast('Workspace saved.');
    } else if(type === 'delete-draft') {
      await api('/api/competition/delete',{id:form.dataset.id},true);
      $('#dialog').close();await refreshBoot();await renderRoute();
      toast('Configuration removed. Runs were kept.');
    } else if(type === 'delete-workspace') {
      await api('/api/workspace/delete',{id:form.dataset.id},true);
      $('#dialog').close();setWorkspace('');await refreshBoot();await chooseWorkspace('');toast('Workspace deleted. Competitions are kept.');
    } else if(type === 'workspace-members') {
      await api('/api/workspace/members',{workspace_id:form.dataset.id,runs:f.getAll('runs'),drafts:f.getAll('drafts'),replace:true},true);
      $('#dialog').close();await refreshBoot();await renderRoute();toast('Workspace updated.');
    } else if(type === 'move-workspace') {
      await api('/api/workspace/members',{workspace_id:f.get('workspace_id')||null,runs:[form.dataset.run]},true);
      $('#dialog').close();await refreshBoot();await renderRoute();toast('Competition moved.');
    } else if (type === 'provider') {
      const spec={id:f.get('id'),provider:f.get('provider'),api_key_env:f.get('api_key_env')};
      if(f.get('endpoint'))spec.endpoint=f.get('endpoint');
      const previous = S.boot.providers?.find(row => row.spec.id === spec.id)?.spec;
      if (spec.provider === 'openai' && previous?.provider === 'openai' &&
          /^https:\/\/api\.openai\.com\/v1\/responses\/?$/.test(previous.endpoint || ''))
        spec.endpoint = previous.endpoint;
      await api('/api/provider',{spec,secret:f.get('secret')||null},true);
      await refreshBoot();providersDialog(spec.id);
    } else if (type === 'provider-participants') {
      const models=f.getAll('selected').map(index=>{
        const input=f.get('input-'+index),output=f.get('output-'+index);
        if(input===''||output==='')throw Error('Enter input and output prices for every selected model. Use 0 for free/local models.');
        const row={id:f.get('id-'+index),model:S.providerModelCatalog[Number(index)].id,pricing:{currency:'USD',date:new Date().toISOString().slice(0,10),input_per_million:input,output_per_million:output}};
        if(f.has('max-'+index))row.max_output_tokens=Number(f.get('max-'+index));
        if(f.get('size-'+index))row.model_size_billion=Number(f.get('size-'+index));
        return row;
      });
      const result=await api('/api/provider/participants',{id:form.dataset.provider,models},true);
      await refreshBoot();$('#dialog').close();await renderRoute();toast(result.created.length+' participants created.');
    } else if (type === 'reference-strategy') {
      await api('/api/participant/reference',{reference:f.get('reference'),id:f.get('id')},true);
      await refreshBoot(); $('#dialog').close(); await renderRoute(); toast('Reference participant created');
    } else if (type === 'saved-strategy') {
      await api('/api/participant/import',{run:S.run,session:form.dataset.session,id:f.get('id'),reference:f.has('reference')},true);
      await refreshBoot(); $('#dialog').close(); toast(f.has('reference')?'Reference strategy created':'Saved strategy participant created');
    } else if (type === 'participant-name') {
      await api('/api/participant/name',{id:form.dataset.id,display_name:f.get('display_name')},true);
      $('#dialog').close();
      await refreshBoot();
      await renderRoute();
      toast('Display name saved.');
    } else if (type === "participant") {
      const fromBenchmark=S.benchmarkAddingParticipant&&S.view==='editor';
      const provider = f.get("provider"),
        spec = { id: f.get("id"), provider };
      if (provider === "mock") spec.profile = f.get("profile");
      else if (SUBSCRIPTION_PROVIDERS.includes(provider)) {
        Object.assign(spec, {model:f.get('model'), api_key_env:'ARENA_SUBSCRIPTION_UNUSED',
          timeout_seconds:Number(f.get('timeout_seconds')), max_retries:0,
          parameters:{...(f.get('reasoning_effort')?{reasoning_effort:f.get('reasoning_effort')}:{}),...(f.get('cli_tools')?{cli_tools:true}:{})},
          pricing:{date:new Date().toISOString().slice(0,10),currency:'USD',input_per_million:'0',output_per_million:'0'}});
        if (f.get('model_size_billion')) spec.model_size_billion=Number(f.get('model_size_billion'));
      } else {
        Object.assign(spec, {
          model: f.get("model"),
          api_key_env: f.get("api_key_env"),
          timeout_seconds: Number(f.get("timeout_seconds")),
          inactivity_timeout_seconds: Number(f.get("inactivity_timeout_seconds")),
          max_retries: Number(f.get("max_retries")),
          parameters: JSON.parse(f.get("parameters") || "{}"),
          pricing: {
            date: f.get("pricing_date"),
            currency: "USD",
            input_per_million: f.get("input_price"),
            output_per_million: f.get("output_price"),
          },
        });
        for (const key of ["max_input_tokens_per_call", "max_output_tokens", "model_size_billion"]) {
          if (String(f.get(key) || "").trim()) spec[key] = Number(f.get(key));
        }
        const effortField = form.elements.namedItem("reasoning_effort");
        if (effortField) {
          if (provider === "anthropic") {
            if (effortField.value) spec.parameters.output_config = { effort: effortField.value };
            else delete spec.parameters.output_config;
          } else if (effortField.value) spec.parameters.reasoning_effort = effortField.value;
          else delete spec.parameters.reasoning_effort;
        }
        if (f.has("model_seed")) {
          if (f.get("model_seed") !== "")
            spec.parameters.seed = Number(f.get("model_seed"));
          else delete spec.parameters.seed;
        }
        if (f.get("endpoint")) spec.endpoint = f.get("endpoint");
        const previous = S.boot.participants.find(row => row.spec.id === S.editParticipant)?.spec;
        if (provider === "openai" && previous?.provider === "openai" &&
            /^https:\/\/api\.openai\.com\/v1\/responses\/?$/.test(previous.endpoint || ""))
          spec.endpoint = previous.endpoint;
        if (f.get("cached_price") !== "")
          spec.pricing.cached_input_per_million = f.get("cached_price");
        if (f.get("creation_price") !== "")
          spec.pricing.cache_creation_per_million = f.get("creation_price");
      }
      await api(
        "/api/participant",
        { spec, secret: f.get("secret") || null, display_name: f.get("display_name") },
        true,
      );
      $("#dialog").close();
      await refreshBoot();
      if(fromBenchmark) {
        const profile=S.boot.participants.find(row=>row.spec.id===spec.id)?.spec;
        if(profile&&!S.editConfig.models.some(model=>model.id===profile.id)) {
          if(profile.provider!=='mock'&&S.editConfig.models.every(model=>model.provider==='mock'))S.editConfig.spending={allow_paid_calls:false};
          S.editConfig.models.push(structuredClone(profile));
        }
      }
      await renderRoute();
      toast("Participant saved.");
    } else if (type === "competition") {
      const config = readCompetition(form), review=submit?.value==='review';
      const saved=await api("/api/competition", { config, start_from:roundOneSource(form), id: S.editDraft, workspace_id:f.get("workspace_id")||null,
        reasoning_overrides:competitionReasoningOverrides(form) }, true);
      S.editDraft=saved.id;
      S.editConfig=structuredClone(saved.config);
      S.editRoundOne=null;
      if(S.workspace)setWorkspace(f.get('workspace_id')||'unassigned');
      await refreshBoot();
      if(review)await launchDialog(saved.id);
      else {navigate("competitions");toast("Configuration saved.");}
    } else if (type === "provider-probe") {
      const result = await api("/api/provider-probe", {run:S.run,session:form.dataset.session,
        mode:f.get("mode"),confirm_paid:f.has("confirm_paid")},true);
      openDialog("API test result", result.accepted ? "Request accepted" : "Request rejected",
        `<textarea readonly rows="20">${e(pretty(result))}</textarea>`);
    } else if(type==='reconcile-batch') {
      const amounts=Object.fromEntries([...form.querySelectorAll('[data-billing-session]')]
        .filter(input=>input.value!=='').map(input=>[input.dataset.billingSession,input.value]));
      const result=await api('/api/reconcile-batch',{run:S.run,amounts,note:f.get('note')||'',
        resume:event.submitter?.value==='retry'},true);
      $('#dialog').close();
      await refreshBoot();await renderRoute();
      if(result.resume_error)toast(`Billing updated. Resume failed. ${result.resume_error}`,true);
      else toast(result.resumed?'Competition resuming.':result.queued?'Recovery queued.':'Billing updated.');
    } else if(type==='reference-evaluation') {
      const evaluate=event.submitter?.name==='evaluate';
      await api('/api/run/reference-evaluation',{run:S.run,selected:f.getAll('reference'),rounds:f.getAll('round').map(Number),excluded:f.getAll('excluded'),evaluate,
        automatic:f.has('automatic')},true);
      $('#dialog').close();
      runReadCache.clear();S.detailFetchedAt=0;
      await refreshBoot();await renderRoute();
      toast(evaluate?'Reference evaluation started.':'Reference settings saved.');
    } else if(type==='provider-limits') {
      const endpoint_limits=Object.fromEntries(S.providerLimitEndpoints.map((item,index)=>[item.endpoint,f.get('endpoint-'+index)===''?null:Number(f.get('endpoint-'+index))]));
      await api('/api/run/provider-limits',{run:S.run,endpoint_limits},true);
      $('#dialog').close();toast('Provider concurrency limits saved. Running requests are kept; new requests use these limits.');
    } else if(type==='live-fight-workers') {
      const applied=await api('/api/run/execution',{run:S.run,parallel_fights:Number(f.get('parallel_fights'))},true);
      S.detail.execution_control=applied;
      $('#dialog').close();toast('Worker count requested; applies to the running fight pool.');await refreshBoot();await refreshCompetitionActivity();
    } else if (type === "run-metrics") {
      const selected=S.detail.roster?.active||S.detail.metadata.config.models.filter(model=>!S.detail.roster?.withdrawn.includes(model.id)).map(model=>model.id);
      const stall=String(f.get('stall_turns')||'').trim(),requested=stall?Number(stall):null;
      const ruleChange=requested!==stallTurnsFor(S.detail,nextRound(S.detail))?{stall_turns:requested}:undefined;
      await api('/api/run/participants',{run:S.run,participants:selected,compare_previous_round:f.has('compare_previous_round'),parallel_fights:Number(f.get('parallel_fights')),request_order:f.get('request_order'),parallel_requests:Number(f.get('parallel_requests')),max_retries:Number(f.get('max_retries')),rule_change:ruleChange},true);
      $('#dialog').close();await refreshBoot();await renderRoute();
      toast('Execution and metric settings saved. Resume to continue.');
    } else if (type === "run-participants") {
      const frozenTracks={};
      for(const track of improvementTracks(S.detail.metadata.config)) for(const id of f.getAll('freeze-'+track)) (frozenTracks[id] ||= []).push(track);
      await api('/api/run/participants',{run:S.run,participants:f.getAll('participant'),frozen_tracks:frozenTracks},true);
      $('#dialog').close();
      await refreshBoot();
      await renderRoute();
      toast('Participants saved. Resume this competition to continue.');
    } else if (type === "launch") {
      const launch = S.launch;
      const job = await api(
        "/api/launch",
        {
          draft_id: launch.draftId,
          run: launch.runId,
          retry_session: launch.retrySession,
          retry_reasoning_effort: launch.retrySession && form.elements.namedItem("reasoning_effort") ? (form.elements.namedItem("reasoning_effort").value || "provider-default") : undefined,
          allow_updated_runner: !!launch.runId,
          expected_config_sha256: launch.expectedHash,
          confirm_paid: f.has("confirm_paid"),
          ceiling: launch.config.spending.max_total_usd,
        },
        true,
      );
      $("#dialog").close();
      await refreshBoot();
      navigate("run", {
        run: job.run,
        ...(launch.retrySession
          ? { tab: "conversation", session: launch.retrySession }
          : {}),
      });
      toast(
        launch.retrySession
          ? "Retry started. Other submissions are preserved."
          : "Competition started.",
      );
    }
  } catch (error) {
    if(form.dataset.form==='competition') {
      const output=$('#competition-error');
      if(output){output.textContent=error.message;output.hidden=false;output.focus();}
      else showError(error);
    } else showError(error);
  } finally {
    busy();
    if (submit) submit.disabled = false;
  }
});
document.addEventListener("change", async (event) => {
  const n = event.target;
  try {
    if(n.matches('[data-chart-price-decimals]')) {
      chartPriceDigits=/^[0-8]$/.test(n.value)?Number(n.value):null;
      if(chartPriceDigits===null)localStorage.removeItem('arena-chart-price-decimals');else localStorage.setItem('arena-chart-price-decimals',String(chartPriceDigits));
      if(S.view==='run'&&S.detail){LiveDOM.update($('#run-content'),summary(S.detail,S.statistics));syncOverviewControls();}
      else if(S.view==='workspaces'&&S.workspaceSummary)LiveDOM.update($('#workspace-performance'),workspacePerformance(S.workspaceSummary.groups[S.workspaceGroup||0]));
      for(const select of $$('[data-chart-price-decimals]'))select.value=chartPriceDigits===null?'auto':String(chartPriceDigits);
      return;
    }
    if(n.matches('[data-chart-explorer-select]')) {selectChartExplorer(n.dataset.chartExplorerSelect,n.value);return;}
    if(n.name==='cost-goal-target') {
      const selected=new Set(costToBeatTargets(S.detail));if(n.checked)selected.add(n.value);else selected.delete(n.value);
      overviewSettings().costGoalTargets=[...selected];refreshCostToBeat();return;
    }
    if(n.matches('[data-cost-goal-metric]')) {overviewSettings().costGoalMetric=goalResourceLabel(n.value)[0];refreshCostToBeat();return;}
    if(n.matches('[data-cost-goal-threshold]')) {overviewSettings().costGoalThreshold=Number(n.value);refreshCostToBeat();return;}
    if(n.name==='ranking-model') {
      const hidden=new Set(overviewSettings().rankingHidden||[]);if(n.checked)hidden.delete(n.value);else hidden.add(n.value);
      overviewSettings().rankingHidden=[...hidden];refreshRanking();return;
    }
    if(n.name==='matrix-model') {
      const hidden=new Set(overviewSettings().matrixHidden||[]);if(n.checked)hidden.delete(n.value);else hidden.add(n.value);
      overviewSettings().matrixHidden=[...hidden];refreshMatrix();return;
    }
    if(n.name==='compare-run') {
      const selected=new Set(S.compareSelection||[]);if(n.checked)selected.add(n.value);else selected.delete(n.value);
      S.compareSelection=[...selected];updateComparisonSelection();return;
    }
    if(n.id==='compare-mode') {S.compareMode=n.value;updateComparisonSelection();return;}
    if(n.dataset.comparisonReference) {
      S.compareReferences||={};S.compareReferences[n.dataset.comparisonReference]=n.value;
      clearChartHover();LiveDOM.update($('#comparison-result'),comparisonResult(S.comparison));applyChartVisibility();return;
    }
    if(n.name==='cli_tools' && n.form?.elements.reasoning_effort) {
      n.form.elements.reasoning_effort.required=n.checked;
      return;
    }
    if(n.name==='executed-source-file') {
      const source=await api('/api/match/source',{run:S.run,...S.matchSource,file:n.value});
      if(n.isConnected && n.value===source.path) {$('#executed-source-content').textContent=source.content;$('#executed-source-hash').textContent='SHA-256: '+source.sha256;}
      return;
    }
    if(['fault_model','fault_round','fault_condition','fault_metric'].includes(n.name)) {
      S[{fault_model:'faultModel',fault_round:'faultRound',fault_condition:'faultCondition',fault_metric:'faultMetric'}[n.name]]=n.value;
      $('#faults-content').outerHTML=faultsPage();
      return;
    }
    if(n.matches('[data-competition-effort]')) {
      const reuse=$('[name=reuse_preparation]',n.closest('.competition-model'));
      if(reuse)reuse.checked=false;
    } else if(n.matches('#competition-form input[name=participant]') || n.id==='competition-selected-only') {
      updateCompetitionSelection();
    } else if(n.matches('[data-complexity-metric],[data-complexity-view]')) {
      S[n.matches('[data-complexity-view]')?'complexityView':'complexityMetric']=n.value;clearChartHover();LiveDOM.replace($('#ai-complexity'),aiComplexity(S.detail,overviewData(S.detail)));
    } else if(n.matches('[data-repetition-metric],[data-repetition-rounds]')) {
      if(n.matches('[data-repetition-rounds]'))S.repetitionRounds=n.value;else S.repetitionMetric=n.value;clearChartHover();LiveDOM.replace($('#repetition-variance'),repetitionVariance(S.detail,overviewData(S.detail)));
    } else if(n.matches('[data-resource-axis]')) {
      S.resourceMetric=n.value;const context=n.dataset.resourceAxis;refreshResourcePanel(context);
    } else if(n.matches('[data-resource-view]')) {
      S.resourceView=n.value;refreshResourcePanel(n.dataset.resourceView);
    } else if(n.matches('[data-learning-mode],[data-learning-view]')) {
      const key=n.matches('[data-learning-mode]')?'progressionMode':'progressionView';overviewSettings()[key]=n.value;clearChartHover();
      LiveDOM.replace($('#results-progression'),progressionPanel(S.detail,overviewData(S.detail)));
    } else if(n.matches('[data-length-setting]')) {
      overviewSettings()[n.dataset.lengthSetting]=n.value;clearChartHover();
      LiveDOM.replace($('#fight-lengths'),fightLengthCard());
    } else if(n.matches('[data-evolution-view]')) {
      overviewSettings().evolution=n.value;clearChartHover();LiveDOM.replace($('#results-progression .evolution-view'),overviewEvolution(overviewData(S.detail)));
    } else if(n.name==='participant_group_filter') {
      S.participantGroup=n.value;refreshParticipantCards();
    } else if(n.id === 'workspace-picker') {
      await chooseWorkspace(n.value);
    } else if(n.id === 'workspace-group') {
      S.workspaceGroup=Number(n.value);$('#workspace-performance').innerHTML=workspacePerformance(S.workspaceSummary.groups[S.workspaceGroup]);
    } else if (n.name === 'saved_provider') {
      const spec=S.boot.providers.find(row=>row.spec.id===n.value)?.spec;
      participantDialog(null,spec?.provider||'mock',spec||null);
    } else if (n.name === 'reference'  && n.closest('[data-form=reference-strategy]')) {
      const id=n.form.elements.id;
      if (id.value.startsWith('reference-')) id.value='reference-'+n.value;
    } else if (n.matches('[data-color-picker], [data-color-custom]')) {
      const row=n.closest('[data-chart-color]');
      if(n.matches('[data-color-picker]'))$('[data-color-custom]',row).checked=true;
      else if(!n.checked) {
        const picker=$('[data-color-picker]',row);
        picker.value=picker.dataset.inherited;
      }
    } else if (n.name === "provider" && n.closest("[data-form=provider]")) {
      const binding = n.form.elements.api_key_env;
      if (!binding.value || ["openai", "anthropic", "gemini", "openai-compatible"].map(defaultKeyBinding).includes(binding.value))
        binding.value = defaultKeyBinding(n.value);
      n.form.elements.secret.value = "";
      updateProviderEndpoint(n.form);
    } else if (n.name === "provider" && n.closest("[data-form=participant]")) {
      const old = [...new FormData(n.form)],
        provider = n.value;
      participantDialog(S.editParticipant, provider);
      for (const [key, value] of old) {
        if (["provider", "secret", "api_key_env", "endpoint", "model_seed", "reasoning_effort", "parameters"].includes(key))
          continue;
        const target = $(`[name="${key}"]`, $("#dialog"));
        if (target && !target.readOnly) target.value = value;
      }
      const params = $('[name="parameters"]', $("#dialog"));
      if (params) {
        let previous;
        try { previous = JSON.parse(new Map(old).get("parameters") || "{}"); }
        catch { previous = {}; }
        params.value = pretty(Object.fromEntries(["temperature", "top_p"]
          .filter(key => previous && Object.hasOwn(previous, key)).map(key => [key, previous[key]])));
      }
      const endpoint = $('[name="endpoint"]', $("#dialog"));
      if (endpoint) endpoint.value = "";
      const effort = $('[name="reasoning_effort"]', $("#dialog"));
      if (effort) effort.value = "";
      $('[name="model"]', $("#dialog"))?.dispatchEvent(new Event("input", { bubbles: true }));
      const env = $("[name=api_key_env]", $("#dialog"));
      if (env) env.value = defaultKeyBinding(provider);
    } else if (n.matches(".equipment-check")) {
      const picker = n.closest(".equipment-picker");
      const checked = $$(".equipment-check:checked", picker).map((el) =>
        Number(el.value),
      );
      const previous = String(n.form.elements[picker.dataset.name].value)
        .split(",")
        .filter((id) => id.trim())
        .map(Number);
      const ids = [
        ...previous.filter((id) => checked.includes(id)),
        ...checked.filter((id) => !previous.includes(id)),
      ];
      n.form.elements[picker.dataset.name].value = ids.join(", ");
      $(".equipment-selection", picker).textContent =
        ids
          .map((id) => S.equipment[picker.dataset.kind][id]?.name || id)
          .join(", ") || picker.dataset.empty;
      if (picker.dataset.kind === "components")
        syncComponentStats(picker.closest("[data-member-build]"));
      updateStatPreviews(false);
    } else if (n.name === "realistic_stats" || n.name === "team_size") {
      await rebuildStatFields();
    } else if (n.name === "entity_level") {
      $$("[data-member-level]", n.form).forEach((input) => {
        input.value = n.value;
      });
      updateStatPreviews();
    } else if (n.matches("input[data-stat]")) {
      if ($("#member-stat-builds").dataset.mode === "realistic-v1") {
        const level = Number(
          $("[data-member-level]", n.closest("[data-member-build]")).value,
        );
        const bonus =
          componentBonuses(
            selectedComponents(n.closest("[data-member-build]")),
          )[n.dataset.stat] || 0;
        const current = Number(n.value) - bonus;
        const choice = statChoices(n.dataset.stat, level).find(
          (c) => c.value >= current,
        );
        if (choice) n.value = choice.value + bonus;
      }
      updateStatPreviews(false);
    } else if (n.matches("[data-member-level]")) {
      updateStatPreviews();
    } else if (n.name === "competition_type") {
      const evolutionary = n.value === "evolutionary";
      $("#population-settings").hidden = !evolutionary;
      const tracks = $("#improvement-tracks");
      tracks.hidden = tracks.disabled = evolutionary;
    } else if (n.name === "round_stop") {
      n.form.elements.generations.disabled = n.value === "manual";
    } else if (n.name === "team_mode") {
      updateTeamMode();
    } else if (n.id === "metric-set") {
      S.metricSet = n.value;
      if (S.combatStatistics)
        $(".combat-statistics").outerHTML = combatStatistics(
          S.combatStatistics,
        );
    } else if(n.id==='raw-files') {S.showRawFiles=n.checked;S.file=null;toast(n.checked?'Loading raw artifacts…':'Loading sources and reports…');await renderRun(++S.epoch,true);
    } else if (n.id === "engine-files") {
      $("#file-list").innerHTML = fileButtons(S.files);
    } else if (n.id === "conversation-model")
      navigate("run", { run: S.run, tab: S.tab, model: n.value });
    else if (n.id === "session-choice")
      navigate("run", {
        run: S.run,
        tab: S.tab,
        model: S.modelFilter,
        session: n.value,
      });
    else if(n.matches('[data-run-filter]')) {
      runScope()[n.dataset.runFilter]=n.value;S.session=null;S.offset=0;S.version=null;S.file=null;S.matchPath=null;S.liveConversation=null;S.explicitOffset=false;
      if($('#match-detail'))$('#match-detail').liveLoaded=false;
      overviewSettings().round='all';overviewSettings().model='';
      S.matchFilters={...S.matchFilters,round:'',track:'',entrant_model:'',entrant:null,opponent:null,stage:null};
      const hash=new URLSearchParams(location.hash.slice(1));
      for(const key of ['model','round','track','replicate']){hash.delete('filter_'+key);if(runScope()[key])hash.set('filter_'+key,runScope()[key]);}
      for(const key of ['session','offset','entrant','entrant_model','round','track','stage','opponent'])hash.delete(key);history.replaceState(null,'','#'+hash);
      await renderRun(++S.epoch,true);
    }
    else if (n.id === "overview-conversation-filter") {
      overviewSettings().conversations = n.value;
      $("#overview-conversations").outerHTML = overviewConversations(overviewData(S.detail));
      $("#overview-conversations").open = true;
      $("#overview-conversation-filter").focus({ preventScroll: true });
    }
    else if (n.matches("[data-overview-filter]")) {
      const settings=overviewSettings();
      if(n.dataset.overviewFilter==='scoreOpponent')selectScoreOpponent(n.value);
      else if(n.dataset.overviewFilter==='referenceView') {
        delete settings.sourceBeforeScoreOpponent;
        if(n.checked) {
          settings.sourceBeforeReferences=settings.source;
          settings.source='references';
        } else {
          settings.source=settings.sourceBeforeReferences||'competition';
          if((S.detail.reference_evaluation?.opponents||[]).some(ref=>ref.id===runScope().model)) {
            runScope().model='';
            const hash=new URLSearchParams(location.hash.slice(1));
            hash.delete('filter_model');
            history.replaceState(null,'','#'+hash);
          }
        }
        LiveDOM.replace($('#run-filters'),runFilters(S.detail));
      } else {if(n.dataset.overviewFilter==='source')delete settings.sourceBeforeScoreOpponent;settings[n.dataset.overviewFilter]=n.type==='checkbox'?n.checked:n.value;}
      LiveDOM.update($("#run-content"),summary(S.detail, S.statistics));syncOverviewControls();
      $(`[data-overview-filter="${n.dataset.overviewFilter}"]`)?.focus({
        preventScroll: true,
      });
    } else if (n.id === "source-file") {
      S.file = n.value;
      await loadSource();
    } else if (n.id === "source-previous") {
      S.previous = Number(n.value);
      await loadSource();
    } else if (n.id === "event-session")
      navigate("run", {
        run: S.run,
        tab: "events",
        model: S.modelFilter,
        session: n.value,
      });
    else if (n.id === "follow-live") {
      S.follow = n.checked;
      S.livePreferences ||= {};
      S.livePreferences[S.run] = n.checked;
      if (n.checked && S.tab === "conversation")
        await refreshLiveConversation(S.epoch);
    } else if (n.name === "match-kind")
      navigate("run", { run: S.run, tab: "matches", kind: n.value });
    else if (
      [
        "match-model",
        "match-opponent-model",
        "match-round",
        "match-track",
        "match-outcome",
      ].includes(n.name)
    )
      await filterMatches();
    else if (n.id === "replay-speed" && replayTimer) {
      clearInterval(replayTimer);
      replayTimer = null;
      playReplay();
    }
  } catch (error) {
    showError(error);
  }
});
document.addEventListener("click", event => {
  if (event.target.closest(".skip-link")) {
    event.preventDefault();
    $("#main").focus({preventScroll:true});
    window.scrollTo({top:0,behavior:"instant"});
  }
  $$(".action-menu[open],.run-more-filters[open]").forEach(menu=>{
    if (!menu.contains(event.target) || event.target.closest("[data-action]")) menu.open=false;
  });
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") $$(".action-menu[open],.run-more-filters[open]").forEach(menu=>{menu.open=false; menu.querySelector("summary").focus();});
});
document.addEventListener("invalid", event => {
  let parent = event.target.parentElement;
  while (parent) {
    if (parent.tagName === "DETAILS") parent.open = true;
    parent = parent.parentElement;
  }
}, true);
document.addEventListener("input", (event) => {
  const n = event.target;
  if(n.id==='workspace-member-search') {
    for(const row of $$('.workspace-member'))row.hidden=!row.textContent.toLowerCase().includes(n.value.toLowerCase());
  }
  if(n.id==='compare-search') {S.compareSearch=n.value;updateComparisonSelection();}
  if (n.id === "participant-search") refreshParticipantCards();
  if(n.id === "competition-participant-search") updateCompetitionSelection();
  if(n.id === "group-member-search")for(const row of $$(".group-member"))row.hidden=!row.textContent.toLowerCase().includes(n.value.toLowerCase());
  if (n.id === "run-search")
    $("#run-table").innerHTML = runTable(
      listedRuns().filter((r) =>
        `${r.name} ${r.id}`.toLowerCase().includes(n.value.toLowerCase()),
      ),
    );
  if (n.id === "file-search")
    $("#file-list").innerHTML = fileButtons(
      S.files.filter((f) =>
        f.path.toLowerCase().includes(n.value.toLowerCase()),
      ),
    );
  if (n.matches("[data-stat-slider]")) {
    const section = n.closest("[data-member-build]"),
      key = n.dataset.statSlider;
    const level = Number($("[data-member-level]", section).value);
    const components = selectedComponents(section),
      bonus = componentBonuses(components);
    let value = Number(n.value);
    if ($("#member-stat-builds").dataset.mode === "realistic-v1")
      value =
        statChoices(key, level).reduce((best, c) =>
          Math.abs(c.value + (bonus[key] || 0) - value) <
          Math.abs(best.value + (bonus[key] || 0) - value)
            ? c
            : best,
        ).value + (bonus[key] || 0);
    $(`[data-stat="${key}"]`, section).value = value;
    updateStatPreviews(false);
  }
  if (n.matches("input[data-stat]") || n.matches("[data-member-level]"))
    updateStatPreviews(false);
  if (n.matches(".equipment-search")) {
    for (const item of $$(".equipment-option", n.closest(".equipment-picker")))
      item.hidden = !item.dataset.search.includes(n.value.toLowerCase());
  }
  if (n.id === "model-search") renderModelCatalog();
  if (n.id === 'provider-model-search') {
    for(const section of $$('[data-provider-model]'))section.hidden=!S.providerModelCatalog[Number(section.dataset.providerModel)].id.toLowerCase().includes(n.value.toLowerCase());
  }
  if (n.id === 'run-participant-search') {
    for(const row of $$('[data-run-profile]')) row.hidden=!row.dataset.runProfile.includes(n.value.toLowerCase());
  }
  if (n.id === "match-search") {clearTimeout(S.matchSearchTimer);S.matchSearchTimer=setTimeout(()=>filterMatches().catch(showError),250);}
  if (n.id === "replay-range") renderReplay(Number(n.value));
});
$("#dialog").addEventListener("close", () => {
  hideHelp();
  document.body.appendChild($("#toast"));
  S.logJob = null;
});
document.addEventListener("toggle", event => {
  const node=event.target;
  if(node.id==='competition-activity-details' && node.isConnected) {
    S.activityExpanded ||= {};S.activityExpanded[S.run]=node.open;
  }
  if(node.matches?.('details[data-fault-event]') && node.isConnected) {
    S.faultOpen ||= {};
    S.faultOpen[node.dataset.faultRun+'/'+node.dataset.faultEvent]=node.open;
  }
  if(node.matches?.("details[data-recovery-run]")) {
    S.recoveryOpen ||= {};
    // Ignore toggle events queued by a panel replaced during a live refresh.
    if(node.isConnected) S.recoveryOpen[node.dataset.recoveryRun]=node.open;
  }
}, true);
window.addEventListener("hashchange", route);
let polling = false;
setInterval(async () => {
  if (!S.boot || polling || document.hidden) return;
  polling = true;
  try {
    const data = await api("/api/runs");
    S.boot.runs = data.runs;
    S.boot.jobs = data.jobs;
    syncLiveMode();
    const liveToggle = $("#follow-live");
    if (liveToggle) liveToggle.checked = !!S.follow;
    updateChrome();
    if(S.view==='run') {
      try {await refreshCompetitionActivity(S.epoch);}
      catch(error) {const panel=$('#competition-activity');if(panel)panel.dataset.stale='true';}
    }
    if(S.view==='run' && S.tab==='summary' && S.follow && !$('#dialog').open && Date.now()-(S.overviewFaultTime||0)>10000) {
      const epoch=S.epoch,run=S.run;
      const faults=await runResource('/api/faults',{run});
      if(epoch!==S.epoch||run!==S.run)return;
      S.overviewFaults=faults;S.overviewFaultRun=run;S.overviewFaultTime=Date.now();
      const chart=$('#overview-errors');if(chart)LiveDOM.replace(chart,overviewErrors(S.detail,overviewData(S.detail)));
    }
    if(GroupComparison.VIEWS.includes(S.view))await GroupComparison.refresh();
    if (S.logJob && $("#job-log-live")) {
      const log = await api("/api/job", { id: S.logJob });
      $("#job-log-live").textContent = log.content;
    }
    if (S.view === "run" && S.tab === "conversation" && S.follow && !$("#dialog").open) {
      try {
        await refreshLiveConversation(S.epoch);
      } catch (error) {
        const banner = $("#conversation-live-status");
        if (banner) banner.textContent = "Live update interrupted. Retrying automatically…";
      }
    }
    if (
      S.view === "run" &&
      !$("#dialog").open &&
      S.follow &&

      !(S.tab === "matches" && replayTimer) &&
      (activeJobs().some((j) => j.run === S.run) ||
        S.boot.runs.some(
          (r) =>
            r.id === S.run && r.report_sha256 !== S.detail?.report_sha256,
        ) ||
        S.renderedJobState !== S.boot.jobs.find((j) => j.run === S.run)?.status)
    ) {
      const old = pretty(S.detail?.sessions),
        epoch = S.epoch,
        d = await api("/api/run", { run: S.run });
      if (epoch !== S.epoch) return;
      if (
        d.revision !== S.detail?.revision ||
        old !== pretty(d.sessions) ||
        pretty(S.detail.report) !== pretty(d.report) ||
        S.renderedJobState !== S.boot.jobs.find((j) => j.run === S.run)?.status
      ) {
        S.detail = d;
        if (S.tab === "conversation" && S.liveConversation?.session === S.session) {
          const toolbar=$('#session-toolbar');
          if(toolbar)LiveDOM.replace(toolbar,sessionChooser(d));
          return;
        }
        if (S.follow && S.tab === "events" && !S.explicitOffset) {
          const events = await api("/api/events", {
            run: S.run,
            session: S.session || undefined,
            model: runScope().model||undefined,...scopeEventArgs(),
            limit: 1,
          });
          S.offset = Math.floor(Math.max(0, events.total - 1) / 100) * 100;
        }
        await renderRun(epoch,true);
      }
    }
  } catch (error) {
    /* A manual refresh exposes errors without repeated background notifications. */
  } finally {
    polling = false;
  }
}, 3000);
refreshBoot()
  .then(route)
  .catch((error) => {
    $("#main").innerHTML = empty(
      "Connection failed",
      error.message,
      btn("Retry", "refresh"),
    );
    showError(error);
  });

function markdownInline(source) {
  // Escape HTML first. Only explicit HTTP(S) and fragment links are clickable.
  return e(source)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+|#[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noreferrer noopener">$1</a>',
    );
}
function markdownView(source) {
  const allLines = source.slice(0, 300000).replace(/\r\n/g, "\n").split("\n");
  const lines = allLines.slice(0, 3000),
    blocks = [];
  if (source.length > 300000 || allLines.length > 3000)
    blocks.push(
      notice(
        "Rendered preview truncated. The full text is available in Raw view or as a download.",
      ),
    );
  let code = null,
    list = null;
  const closeList = () => {
    if (list) {
      blocks.push(`</${list}>`);
      list = null;
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      closeList();
      if (code === null) code = [];
      else {
        blocks.push(`<pre><code>${e(code.join("\n"))}</code></pre>`);
        code = null;
      }
    } else if (code !== null) code.push(line);
    else if (
      /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] || "") &&
      line.includes("|")
    ) {
      closeList();
      const cells = (l) =>
        l
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .map(markdownInline);
      const headers = cells(line),
        rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|")) {
        rows.push(
          `<tr>${cells(lines[i])
            .map((c) => `<td>${c}</td>`)
            .join("")}</tr>`,
        );
        i++;
      }
      i--;
      blocks.push(table(headers, rows));
    } else if (/^#{1,6}\s/.test(line)) {
      closeList();
      const [, marks, title] = line.match(/^(#{1,6})\s+(.*)$/);
      blocks.push(
        `<h${marks.length}>${markdownInline(title)}</h${marks.length}>`,
      );
    } else if (/^\s*(?:[-*+] |\d+\. )/.test(line)) {
      const kind = /^\s*\d/.test(line) ? "ol" : "ul";
      if (list !== kind) {
        closeList();
        list = kind;
        blocks.push(`<${kind}>`);
      }
      blocks.push(
        `<li>${markdownInline(line.replace(/^\s*(?:[-*+] |\d+\. )/, ""))}</li>`,
      );
    } else {
      closeList();
      if (line.trim()) blocks.push(`<p>${markdownInline(line)}</p>`);
    }
  }
  closeList();
  if (code !== null)
    blocks.push(`<pre><code>${e(code.join("\n"))}</code></pre>`);
  return blocks.join("");
}
function jsonView(value, key = "JSON", depth = 0, budget = { left: 2500 }) {
  if (--budget.left < 0 || depth > 20)
    return `<small>More content is available in Raw view.</small>`;
  if (value === null || typeof value !== "object")
    return `<div class="json-leaf"><strong>${e(key)}</strong> <code>${e(JSON.stringify(value))}</code></div>`;
  const entries = Object.entries(value);
  const children = [];
  for (const [k, v] of entries.slice(0, 500)) {
    if (budget.left <= 0) break;
    children.push(jsonView(v, k, depth + 1, budget));
  }
  return `<details ${depth < 2 ? "open" : ""}><summary>${e(key)} <small>${Array.isArray(value) ? "[" + entries.length + "]" : "{" + entries.length + "}"}</small></summary><div class="json-children">${children.join("")}${children.length < entries.length ? "<small>More content is available in Raw view.</small>" : ""}</div></details>`;
}
function renderFileView(liveUpdate=false) {
  const originalNode = $("#file-content"), node = liveUpdate ? document.createElement("div") : originalNode;
  if (!originalNode || !S.filePreview) return;
  const { path, content } = S.filePreview;
  originalNode.classList.add('file-preview');
  node.className = "file-preview";
  if (S.fileMode === "rendered" && /\.md$/i.test(path))
    node.innerHTML = markdownView(content);
  else if (S.fileMode === "rendered" && /\.json$/i.test(path)) {
    try {
      node.innerHTML = jsonView(JSON.parse(content));
    } catch {
      node.innerHTML =
        notice("Invalid JSON") + `<pre class="source">${e(content)}</pre>`;
    }
  } else node.innerHTML = `<pre class="source">${e(content)}</pre>`;
  $$("[data-action=file-mode]").forEach((n) =>
    n.classList.toggle("primary", n.dataset.mode === (S.fileMode || "raw")),
  );
  if(liveUpdate)LiveDOM.update(originalNode,node.innerHTML);
}

const COMBAT_COLUMNS = [
  ["ai_turns", "Played turns"],
  ["operations", "Operations"],
  ["actions", "Actions"],
  ["shots", "Shots"],
  ["chips", "Chips"],
  ["weapon_changes", "Weapons"],
  ["moves", "Moves"],
  ["cells_moved", "Cells"],
  ["tp_lost", "AP removed"],
  ["mp_lost", "MP removed"],
  ["damage_dealt", "Damage dealt"],
  ["damage_taken", "Damage taken"],
  ["healing_given", "Healing given"],
  ["healing_received", "Healing received"],
  ["erosion_dealt", "Erosion dealt"],
  ["erosion_taken", "Erosion taken"],
  ["deaths", "Deaths"],
  ["errors", "Errors"],
  ["operation_limit_hits", "Operation limits hit"],
  ["stack_overflows", "Stack overflows"],
];
const METRIC_SETS = {
  overview: ["operations", "actions", "moves", "damage_dealt", "damage_taken"],
  compute: [
    "ai_turns",
    "operations",
    "errors",
    "operation_limit_hits",
    "stack_overflows",
  ],
  actions: [
    "actions",
    "shots",
    "chips",
    "weapon_changes",
    "moves",
    "cells_moved",
    "tp_lost",
    "mp_lost",
  ],
  damage: [
    "damage_dealt",
    "damage_taken",
    "healing_given",
    "healing_received",
    "erosion_dealt",
    "erosion_taken",
    "deaths",
  ],
};
function metricSetPicker() {
  return `<label class="field">Metrics<select id="metric-set">${[
    ["overview", "Overview"],
    ["compute", "Computation and errors"],
    ["actions", "Actions and movement"],
    ["damage", "Damage and healing"],
    ["all", "All metrics"],
  ]
    .map(
      ([value, label]) =>
        `<option value="${value}" ${value === (S.metricSet || "overview") ? "selected" : ""}>${label}</option>`,
    )
    .join("")}</select></label>`;
}
function combatTable(rows, perTurn = false) {
  const selection = S.metricSet || "overview";
  const columns =
    selection === "all"
      ? COMBAT_COLUMNS
      : COMBAT_COLUMNS.filter(([key]) => METRIC_SETS[selection].includes(key));
  const mean = columns.some(([key]) => key === "operations");
  const showLimit = rows.some((row) => row.operations_limit_per_turn != null);
  return table(
    [
      ...(perTurn ? ["Turn"] : []),
      "Leek / strategy",
      ...columns.map(([, label]) => label),
      ...(mean ? ["Ops / played turn"] : []),
      ...(showLimit ? ["Ops limit / turn"] : []),
    ],
    rows.map(
      (row) =>
        `<tr>${perTurn ? `<td>${e(row.turn)}</td>` : ""}<td>${e(row.name || strategyName(row.id))}${row.side != null ? `<small>Side ${row.side + 1} · #${row.entity}</small>` : ""}</td>${columns.map(([key]) => `<td>${fmt(row[key])}</td>`).join("")}${mean ? `<td>${fmt(row.operations != null && row.ai_turns ? row.operations / row.ai_turns : null, 1)}</td>` : ""}${showLimit ? `<td>${fmt(row.operations_limit_per_turn)}</td>` : ""}</tr>`,
    ),
  );
}
function combatStatistics(data) {
  return `<section class="combat-statistics"><h3>Match statistics</h3>${metricSetPicker()}<p class="muted">Limit: ${data.operation_limits?.length > 1 ? "varies by leek; see the per-leek rows" : fmt(data.operations_limit_per_turn) + " operations per played turn and leek"} (${e(data.limit_source)}). ${e(data.action_definition)}</p>${data.missing.map((m) => notice(e(m))).join("")}<h3>Match and team totals</h3>${combatTable([data.total, ...data.sides])}<h3>Totals by leek</h3>${combatTable(data.entities)}<details><summary>Totals by turn</summary>${combatTable(data.rounds, true)}</details><details><summary>Details by turn and leek</summary>${combatTable(data.turns, true)}</details></section>`;
}
async function filterMatches(clear = false) {
  const form = $(".match-filters");
  if (!form) return;
  if (clear) {
    S.matchFilters = {};
    for (const n of $$("input, select", form)) n.value = "";
    $("[name=match-kind]").value = "competition";
  } else
    S.matchFilters = {
      ...S.matchFilters,
      search: $("#match-search").value,
      kind: $("[name=match-kind]")?.value || "competition",
      stage:undefined,entrant:undefined,opponent:undefined,
      // Scopes chosen from the matrix have no control here; keep them when another filter changes.
      entrant_model: $("[name=match-model]", form)?.value ?? S.matchFilters?.entrant_model ?? '',
      opponent_model: $("[name=match-opponent-model]", form).value,
      round: $("[name=match-round]", form)?.value ?? S.matchFilters?.round ?? '',
      track: $("[name=match-track]", form)?.value ?? S.matchFilters?.track ?? '',
      outcome: $("[name=match-outcome]", form).value,
    };
  $('#match-origin-scope')?.remove();
  const filters = Object.fromEntries(
    Object.entries(S.matchFilters).filter(([, v]) => v),
  );
  history.replaceState(
    null,
    "",
    "#" + query({view:"run",run:S.run,tab:"matches",...scopeURL(),...filters}),
  );
  const epoch=S.epoch,token=(S.matchFilterToken||0)+1;S.matchFilterToken=token;
  normalizeMatchFilters();
  const page=await runResource('/api/matches',matchPageArgs());
  if(epoch!==S.epoch||token!==S.matchFilterToken)return;
  S.matchPage=page;S.matches=page.matches;
  const rows = matchSubset();
  $("#match-filter-count").textContent = matchCountText(page);
  if (!$("#match-list")) return;
  $("#match-list").innerHTML = matchButtons(rows);
  const path =
    rows.find((m) => m.path === S.matchPath)?.path || rows[0]?.path || null;
  if (!path) {
    clearInterval(replayTimer);
    replayTimer = null;
    R = null;
    S.matchPath = null;
    $("#match-detail").innerHTML = empty(
      "No matches found",
      "Change or clear the filters.",
    );
  } else if (path !== S.matchPath) {
    S.matchPath = path;
    await loadMatch();
  }
}
function matchCountText(page) {return `${fmt(page.total)} / ${fmt(page.category_total)} matches in this category`;}
function countLabel(count, noun, plural = noun + "s") {
  return `${count} ${count === 1 ? noun : plural}`;
}
function matrixLink(stage, entrant, opponent, outcome, value, description, category=null) {
  const href =
    "#" +
    query({
      view: "run",
      run: S.run,
      tab: "matches",...scopeURL(),
      stage,
      kind: category || (stage.endsWith("-previous") ? "progression" : stage.startsWith("evaluations/") ? "evaluation" : "competition"),
      entrant,
      opponent,
      outcome,
    });
  return `<a href="${e(href)}" aria-label="${e(`${strategyName(entrant)} vs ${strategyName(opponent)}: ${description}`)}">${e(value)}</a>`;
}

// Numeric column sorting also works for live-generated statistics tables.
document.addEventListener("click", (event) => {
  const header = event.target.closest("th");
  if (!header) return;
  const table = header.closest("table"),
    index = header.cellIndex;
  const body = table.tBodies[0];
  if (!body || !body.rows.length || table.matches('.group-matrix')) return;
  const value = (row) => {
    const cell = row.cells[index];
    const raw =
      cell?.dataset.sortValue ??
      (cell?.firstChild?.textContent || cell?.textContent || "")
        .trim()
        .split(/\s*\/\s*|\n/)[0];
    return raw && /^[+$−-]?[\d,.]+%?$/.test(raw)
      ? Number(raw.replace(/[$,%+]/g, ""))
      : null;
  };
  if (![...body.rows].some((row) => value(row) != null)) return;
  const direction = header.dataset.sortDirection === "desc" ? "asc" : "desc";
  for (const th of table.querySelectorAll("th"))
    th.removeAttribute("aria-sort");
  header.dataset.sortDirection = direction;
  header.setAttribute(
    "aria-sort",
    direction === "desc" ? "descending" : "ascending",
  );
  const rows = [...body.rows].sort((a, b) => {
    const x = value(a),
      y = value(b);
    return x == null
      ? y == null
        ? 0
        : 1
      : y == null
        ? -1
        : direction === "desc"
          ? y - x
          : x - y;
  });
  body.append(...rows);
});

const sortableObserver = new MutationObserver(() => {
  for (const table of document.querySelectorAll(
    "#main table:not(.overview-matrix):not(.compare-scores):not(.group-matrix)",
  )) {
    const rows = [...(table.tBodies[0]?.rows || [])];
    for (const header of table.querySelectorAll("thead th")) {
      if (
        header.dataset.sortReady ||
        !rows.some((row) =>
          /^[+$-]?[\d,.]+%?(?:\s|$)/.test(
            (
              row.cells[header.cellIndex]?.firstChild?.textContent ||
              row.cells[header.cellIndex]?.textContent ||
              ""
            ).trim(),
          ),
        )
      )
        continue;
      header.dataset.sortReady = "true";
      const button = document.createElement("button");
      button.className = "table-button";
      button.textContent = header.textContent + " ↕";
      button.title = "Sort by " + header.textContent;
      header.replaceChildren(button);
    }
  }
});
sortableObserver.observe(document.querySelector("#main"), {
  childList: true,
  subtree: true,
});

// Updating the exact model changes which effort levels are valid, without choosing one silently.
document.addEventListener("input", event => {
  if (event.target.matches?.("[data-anthropic-effort]")) event.target.setCustomValidity("");
  if (event.target.name !== "model" || event.target.form?.dataset.form !== "participant") return;
  const effort = event.target.form.elements.namedItem("reasoning_effort");
  if (!effort) return;
  if (effort.hasAttribute("data-anthropic-effort")) {
    const allowed = anthropicEfforts(event.target.value);
    for (const option of effort.options) option.disabled = !!option.value && !allowed.includes(option.value);
    effort.setCustomValidity(effort.value && !allowed.includes(effort.value) ? "Choose an effort supported by this Claude model." : "");
    return;
  }
  const restricted = event.target.value.toLowerCase() === "gpt-6.1-sol";
  for (const option of effort.options) option.disabled = restricted && ["none", "minimal"].includes(option.value);
});
