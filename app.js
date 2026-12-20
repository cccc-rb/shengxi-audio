(()=>{
'use strict';
// Synthetic classroom example. No recordings or identifiers are embedded.
function synth(){
 const sr=8000,x=new Int16Array(4*sr);let seed=197;
 for(let i=0;i<x.length;i++){
   let t=i/sr,a=2*Math.PI*t;seed=(seed*16807)%2147483647;
   let y=.28*Math.sin(50*a)+.34*Math.sin(1260*a)+.042*(seed/2147483647-.5);
   for(const [s,e,f] of [[.26,.79,255],[1.44,1.94,325],[2.68,3.34,212]]){
    if(t>=s&&t<e)y+=Math.sin(Math.PI*(t-s)/(e-s))**2*(.22*Math.sin(a*f)+.08*Math.sin(a*f*2)+.05*Math.sin(a*f*3));
   }x[i]=Math.round(y*32767);
 }return {samples:x,rate:sr}
}
function fft(x,y){
 const n=x.length;
 for(let i=1,j=0;i<n;i++){
  let bit=n>>1;while(j&bit){j^=bit;bit>>=1}j^=bit;
  if(i<j){let t=x[i];x[i]=x[j];x[j]=t}
 }
 for(let size=2;size<=n;size*=2){
  const c=Math.cos(2*Math.PI/size),s=-Math.sin(2*Math.PI/size);
  for(let lo=0;lo<n;lo+=size){
   let a=1,b=0;
   for(let k=lo;k<lo+size/2;k++){
    const l=k+size/2,u=x[l]*a-y[l]*b,v=x[l]*b+y[l]*a;
    x[l]=x[k]-u;y[l]=y[k]-v;x[k]+=u;y[k]+=v;
    const temp=a*c-b*s;b=a*s+b*c;a=temp;
   }
  }
 }
}
function spectrum(samples,rate){
 const m=Math.min(262144,samples.length),n=2**Math.ceil(Math.log2(m));
 const x=new Float64Array(n),y=new Float64Array(n);
 for(let i=0;i<m;i++)x[i]=samples[i]/32768*(1-Math.cos(2*Math.PI*i/m));
 fft(x,y);const peaks=[];
 for(let i=0;i<n/2;i++)x[i]=Math.hypot(x[i],y[i])/m;
 for(let i=1;i<n/2-1;i++){
  if(x[i]<.08||x[i]<x[i-1]||x[i]<=x[i+1])continue;
  const shift=(x[i+1]-x[i-1])/(x[i-1]+2*x[i]+x[i+1])*2;
  const f=Math.round(10*(i+shift)*rate/n)/10;
  if(f>0&&f<rate/2&&(f<100||f>800))peaks.push([f,x[i]]);
 }
 const found=[];for(const [f] of peaks.sort((a,b)=>b[1]-a[1]))if(!found.some(p=>Math.abs(p-f)<30))found.push(f);
 return found.sort((a,b)=>a-b)
}
function filter(samples,rate,peaks,q=30){
 let pole=null;
 if(!peaks.length)return {clean:samples.slice(),pole};
 const n=samples.length,z=new Float64Array(n+18);
 for(let i=0;i<n;i++)z[i+9]=samples[i]/32768;
 for(const hz of peaks){
   const w=2*Math.PI*hz/rate,g=1/(1+Math.tan(w/(2*q))),a1=-2*g*Math.cos(w),a2=2*g-1;
   pole=Math.max(pole||0,Math.sqrt(a2));
   for(let i=1;i<=9;i++){z[9-i]=2*z[9]-z[9+i];z[n+8+i]=2*z[n+8]-z[n+8-i]}
   for(let pass=0;pass<2;pass++){
    let idx=pass?z.length-1:0,step=pass?-1:1,d1=(1-g)*z[idx],d2=(g-a2)*z[idx];
    for(let k=0;k<z.length;k++,idx+=step){
     const input=z[idx],o=g*input+d1;d1=a1*(input-o)+d2;d2=g*input-a2*o;z[idx]=o
    }
   }
 }
 return {pole:+pole.toFixed(6),clean:Int16Array.from(z.subarray(9,9+n),v=>Math.max(-32768,Math.min(32767,Math.floor(v*32768))))}
}
function detect(data,rate,threshold=.01){
 const hop=Math.round(.016*rate),size=hop*2,n=2**Math.ceil(Math.log2(size)),energies=[];
 const w=Float64Array.from({length:size},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/size)),x=new Float64Array(n),y=new Float64Array(n);
 let max=0;
 for(let t=0;t<data.length+hop;t+=hop){
  x.fill(0);y.fill(0);
  for(let i=0;i<size;i++)x[i]=(data[t-hop+i]||0)*w[i]/(32768*hop);
  fft(x,y);let energy=0;
  for(let i=Math.ceil(180*n/rate);i<=Math.floor(800*n/rate);i++)energy+=x[i]**2+y[i]**2;
  max=Math.max(energy,max);energies.push(energy)
 }
 const events=[];let a=-1;
 for(let i=0;i<=energies.length;i++){
  if(energies[i]>threshold*(max+1e-12)){if(a<0)a=i;continue}
  if(a>=0&&(i-1-a)*hop/rate>=.15)events.push([+(a*hop/rate).toFixed(2),+(Math.min((i-1)*hop,data.length)/rate).toFixed(2)]);
  a=-1
 }return events
}
async function readFileAudio(file){
 if(!file)return synth();
 if(file.size>45*1024*1024)throw Error('请选择小于 45 MB 的音频。');
 const bytes=await file.arrayBuffer(),view=new DataView(bytes);
 // Preserve the original PCM rate for RIFF/WAVE. Other formats use the browser decoder.
 let rate=44100;
 if(bytes.byteLength>=44&&view.getUint32(0)===0x52494646&&view.getUint32(8)===0x57415645)rate=Math.max(8000,Math.min(48000,view.getUint32(24,true)));
 const ctx=new OfflineAudioContext(1,1,rate),ab=await ctx.decodeAudioData(bytes);
 if(ab.duration<.08||ab.duration>180.01)throw Error('请选择 0.08 至 180 秒的短录音。');
 const buf=new Float32Array(ab.length);
 for(let i=0;i<ab.numberOfChannels;i++){const c=ab.getChannelData(i);for(let j=0;j<c.length;j++)buf[j]+=c[j]/ab.numberOfChannels}
 return {samples:Int16Array.from(buf,v=>Math.max(-32768,Math.min(32767,Math.round(v*32768)))),rate:ab.sampleRate};
}

'use strict';
const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],create=(tag,cls='',content='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=content;return n};
const paths={
help:'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20M9 9a3 3 0 1 1 4 2.83q-1 .5-1 2M12 17h.01',
power:'M12 2v10M6 5a9 9 0 1 0 12 0',file:'M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2M14 2v6h5M8 13v3m3-6v9m3-7v5',
upload:'M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
down:'M12 3v13m-5-5 5 5 5-5M4 16v4h16v-4',reset:'M3 10a9 9 0 1 1 2 8M3 4v6h6',
play:'M6 4L20 12 6 20Z',pause:'M5 4h4v16H5ZM15 4h4v16h-4Z',back:'M5 5v14M19 5 9 12l10 7Z',
vol:'M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8M19 5q6 7 0 14',mute:'M3 9h4l5-4v14l-5-4H3ZM16 9l6 6m0-6-6 6',check:'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20M7 12l3 3 7-7',
spark:'M10 3Q11 11 19 12Q11 13 10 21Q9 13 1 12Q9 11 10 3ZM19 2v6m-3-3h6m-2 11v4m-2-2h4',
chip:'M5 5h14v14H5ZM9 9h6v6H9ZM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
cloud:'M7 19a5 5 0 1 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1-1 8Z',
send:'M12 20V4m-7 7 7-7 7 7',arrow:'M4 12h16m-6-6 6 6-6 6',close:'M5 5l14 14M5 19 19 5',up:'M5 19 19 5M8 5h11v11'};
function icon(k){return '<svg viewBox="0 0 24 24" fill="'+(['play','pause'].includes(k)?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'}
all('b[data-icon]').forEach(b=>b.innerHTML=icon(b.dataset.icon));
let timer;function toast(t){clearTimeout(timer);$('#toast').hidden=false;$('#toast').textContent=t;timer=setTimeout(()=>$('#toast').hidden=true,4500)}
let signal=null,tracks=[],urls=[],source=null,side=0,clip=null,model='qwen',busy=false,historyByModel={qwen:[],gpt:[]},name='';
const player=$('#player'),models={qwen:'本地千问',gpt:'GPT-6.3 Astra'},pad=i=>String(i).padStart(2,'0');
function clock(t){let n=Math.round(t*100);return pad(Math.floor(n/6000))+':'+pad(Math.floor(n/100)%60)+'.'+pad(n%100)}
function wav(pcm,rate){
 const buf=new ArrayBuffer(44),v=new DataView(buf),s=(i,x)=>[...x].forEach((c,k)=>v.setUint8(i+k,c.charCodeAt(0))),u=(i,x)=>v.setUint32(i,x,true);
 s(0,'RIFF');u(4,pcm.byteLength+36);s(8,'WAVEfmt ');u(16,16);u(20,65537);u(24,rate);u(28,2*rate);u(32,1048578);s(36,'data');u(40,pcm.byteLength);return new Blob([buf,pcm],{type:'audio/wav'});
}
// The credential never leaves this closure except for the Authorization header sent to LMU.
const access=(()=>{
 let token='';
 const dialog=$('#unlock'),box=$('#credential'),status=$('#auth');
 function show(){status.textContent=token?'清除本页密钥':'输入临时密钥';$('#credential').value=''}
 function clear(){token='';box.value='';show()}
 status.onclick=()=>{
   if(token){clear();historyByModel.gpt=[];renderChat();toast('已清除本页密钥和 GPT 对话。');return}
   dialog.showModal();box.focus()
 };
 $('#apply').onclick=()=>{
   const val=box.value.trim();
   if(!/^[\x21-\x7e]{12,512}$/.test(val)){$('#problem').textContent='请粘贴完整的灵眸 API 密钥。';return}
   token=val;box.value='';dialog.close();show();toast('只在当前页面有效。现在可以向 GPT 提问。')
 };
 box.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('#apply').click()}};
 dialog.onclose=()=>{box.value='';$('#problem').textContent=''};
 addEventListener('pagehide',clear);show();
 return {
  ready(){if(!token){dialog.showModal();box.focus();return false}return true},
  async send(body){
   if(!token)throw Error('请先输入临时密钥。');
   let res;
   try{
    res=await fetch('https://api.lmuai.ai/v1/chat/completions',{
     method:'POST',cache:'no-store',referrerPolicy:'no-referrer',credentials:'omit',redirect:'error',
     headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
     body:JSON.stringify({model:'gpt-6.3-astra',max_completion_tokens:1400,...body}),
     signal:AbortSignal.timeout(90000)
    });
   }catch{throw Error('连接灵眸失败。请检查网络和跨域访问权限。')}
   if(res.status===401||res.status===403){clear();throw Error('请检查密钥或模型权限，再重新输入。')}
   if(!res.ok)throw Error('灵眸接口返回 '+res.status+'，请检查可用额度或稍后重试。');
   const message=(await res.json()).choices?.[0]?.message;
   if(!message)throw Error('没有收到模型回复。');return message
  }
 }
})();
let worker,agreed=false;
function localChat(messages,progress,options={}){
 return new Promise((resolve,reject)=>{
  if(!worker)worker=new Worker('./qwen-worker.js?v=4',{type:'module'});
  let timer=setTimeout(()=>fail('载入超时，请检查模型下载网络。'),360000);
  function fail(message){clearTimeout(timer);worker?.terminate();worker=null;reject(Error(message))}
  worker.onerror=()=>fail('千问加载失败。请使用新版 Edge 或 Chrome 并检查网络。');
  worker.onmessage=({data})=>{
    if(data.error)return fail(data.error);
    if(data.progress!==undefined){progress(data);return}
    clearTimeout(timer);resolve(data)
  };
  worker.postMessage({messages,limit:messages.length===1?100:240,...options});
 })
}
// Derive durations from the displayed time bounds, not from language-model arithmetic.
function measured(s){
 const rows=s.events.map(([a,b],i)=>({a,b,i:i+1,cs:Math.round(100*b)-Math.round(100*a)}));
 const line=r=>'第 '+r.i+' 段 '+r.a.toFixed(2)+'–'+r.b.toFixed(2)+' 秒，持续 '+(r.cs/100).toFixed(2)+' 秒';
 const total=rows.reduce((v,r)=>v+r.cs,0);
 const times=rows.length?'共检出 '+rows.length+' 段，合计 '+(total/100).toFixed(2)+' 秒。\n'+rows.slice(0,30).map(line).join('\n')+(rows.length>30?'\n仅列出前 30 段。':''):'未检出满足门限的口令。';
 const peaks=s.peaks.length?'检测到 '+s.peaks.join(' Hz、')+' Hz 窄带干扰，已按 Q = 30 陷波。':'未检出强窄带干扰，保留原声。';
 const stability=s.pole==null?'未应用滤波器。':'单向 IIR 最大极点模为 '+s.pole+(s.pole<1?' < 1，因果实现稳定。':'，请复核极点。');
 function extreme(longest){
   if(!rows.length)return times;
   const size=(longest?Math.max:Math.min)(...rows.map(r=>r.cs));
   return (longest?'最长':'最短')+'口令'+(rows.filter(r=>r.cs===size).length>1?'（并列）':'')+'\n'+rows.filter(r=>r.cs===size).slice(0,30).map(line).join('\n');
 }
 return {times,peaks,stability,extreme,report:[peaks,stability,times].join('\n')};
}
async function explain(measurement,prompt,cb){
 const answer=await localChat([{role:'user',content:prompt+' 用一句简洁的中文解释原理，不给出数字，不虚构测量数据。 /no_think'}],cb);
 return withExplanation(measurement,answer);
}
function withExplanation(measurement,answer,principle=''){
 const text=answer.reply.replace(/\*\*/g,'').split(/[。！？]/)[0].trim();
 // Never mix invented measurements or negative findings into measured data.
 const valid=text.length>=6&&/[\u4e00-\u9fff]/.test(text)&&!/[0-9<>{}]|(?:未|没有|无法|不存在).*?(?:检测|干扰|滤波|峰)|不稳定|不执行/.test(text);
 const grounded=!principle||(/陷波/.test(text)&&/衰减|减弱|削弱|抑制|滤除|降低/.test(text)&&/干扰|噪声|特定频率|目标频率/.test(text)&&!/阈值|门限|检测器|低通|高通|带通|放大|增强|去除.*语音/.test(text));
 const note=valid&&grounded?'【千问解释】\n'+text+'。':principle?'【课程原理】\n'+principle:'千问的说明未通过核对，以上仅列实测结果。';
 return {reply:'【浏览器实测】\n'+measurement+'\n\n'+note};
}
const defs=[
 ['analyze_spectrum','分析输入音频的 FFT，返回窄带干扰频率。'],
 ['notch_filter','使用上一步检测的全部干扰频率，执行 Q=30 的 IIR 陷波并验证稳定性。'],
 ['detect_events','在滤波后音频上以 0.01 为门限检测 STFT 口令时段。']
].map(([name,description])=>({type:'function',function:{name,description,parameters:{type:'object',properties:{},additionalProperties:false}}}));
// Use the same course parameters as the waveform preview. Omitted values use the schema defaults.
const qwenTools=defs.map(({type,function:f})=>{
 const properties=f.name==='notch_filter'?{q:{type:'number',enum:[30],default:30}}:
   f.name==='detect_events'?{threshold:{type:'number',enum:[.01],default:.01}}:{};
 return {type,function:{...f,parameters:{...f.parameters,properties}}};
});
function parseTool(raw,tools){
 let call;
 try{call=JSON.parse(raw)}catch{throw Error('请只返回一个包含 name 和 arguments 的 JSON 对象。')}
 const tool=tools.find(t=>t.function.name===call?.name);
 if(!tool)throw Error('请从可用工具中选择函数，不能重复调用。');
 const args=call.arguments,props=tool.function.parameters.properties;
 if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(call).some(k=>k!=='name'&&k!=='arguments')||
   Object.keys(args).some(k=>!Object.hasOwn(props,k)||!props[k].enum.includes(args[k])))
    throw Error('参数不符合函数定义。可使用空对象 {} 接受默认值。');
 return call;
}
function showTrace(trace){
 const box=create('details','toolTrace');
 box.append(create('summary','','查看千问调用记录 · '+trace.length+' 轮'));
 for(const {round,raw,result} of trace){
  box.append(create('strong','','第 '+round+' 轮 · '+(result.error?'已拒绝':'已执行')),
    create('pre','','千问生成\n'+raw+'\n\n返回千问\n'+JSON.stringify(result,null,2)));
 }
 return box;
}
async function qwenAgent(run,cb,onlySpectrum){
 const task=onlySpectrum?'只分析当前录音的频谱，找出干扰频率。':'先分析频谱，再对检测出的频率做陷波，最后从滤波结果检测口令。';
 const messages=[{role:'system',content:'你是信号与系统助教。按任务顺序每轮只调用一个工具，等待返回。录音由工具自动读取，无需传入文件名。'},
  {role:'user',content:task}];
 let tools=qwenTools,round=0,completed=0;
 const results=[];
 const goal=onlySpectrum?1:3;
 while(completed<goal&&round<goal+3){
  round++;
  // Bound the WASM prompt size. Retain the latest call and result plus the task.
  const {reply:raw}=await localChat(messages,cb,{tools,limit:38,phase:'千问正在选择工具 · 第 '+round+' 轮'});
  let call,result;
  try{call=parseTool(raw,tools)}catch(e){result={error:e.message}}
  if(call)result=run(call.name,call.arguments);
  cb({trace:{round,raw,result}});
  if(!result.error){
   results.push(result);
   completed++;tools=tools.filter(t=>t.function.name!==call.name);
  }
  messages.length=2;
  messages.push({role:'assistant',content:'<tool_call>\n'+raw.replace(/[<>]/g,'')+'\n</tool_call>'},
    {role:'tool',content:JSON.stringify(result),instruction:'\n'+['请分析频谱。','频谱已测好，请执行陷波。只需传 q。','已完成滤波，请检测口令。只需传 threshold。',''][completed]});
 }
 if(completed!==goal)throw Error('千问未完成有效调用，请展开记录查看原因并重试。');
 messages[0].content='你是信号与系统助教。所有工具已执行完毕，请根据结果用中文回答。';
 return async (measurement,question,principle='')=>{
  const summary=results.map(r=>r.speech_events_sec?{...r,speech_events_sec:r.speech_events_sec.slice(0,5)}:r);
  messages[1].content='工具结果（最多展示前五段）'+JSON.stringify(summary.slice(0,-1));
  messages.at(-1).content=JSON.stringify(summary.at(-1));
  messages.at(-1).instruction='\n'+(principle?'请用自己的话复述这条课程原理：'+principle:question)+'只用一句简短中文解释原理，不列数字，不再调用工具。';
  const answer=await localChat(messages,cb,{tools:[],finish:true,limit:66,phase:'千问正在解读工具返回值'});
  return withExplanation(measurement,answer,principle);
 };
}
async function request(path,payload,cb){
 const isLocal=path.endsWith('qwen'),agent=path.startsWith('agent');
 const intro='你是信号与系统课程的语音助教，用简明中文说明结果。只用已提供的测量数据。FFT 寻找窄带干扰，Q=30 的单向 IIR 极点模应小于1，实际采用离线双向滤波，STFT 用 180–800 Hz 能量和 0.01 门限定位口令。未发现窄带峰则不执行陷波。不要编造信噪比和口令内容。';
 const question=!agent&&isLocal?JSON.parse(payload).q:'';
 const onlySpectrum=/^(?:请|帮我|请帮我)?只(?:分析|看|查|检测)(?:一下)?(?:频谱|干扰频率)/.test(question);
 if(!agent&&!onlySpectrum&&!/^(?:请|帮我|请帮我)?(?:启动智能分析|完整分析|重新分析|分析当前录音|分析这段音频)/.test(question)){
  const {facts,history,q}=JSON.parse(payload);
  if(isLocal){
   const m=measured(signal);
   if(/最长|最短|最久/.test(q)&&!/频率|滤波器|窗长/.test(q)){
    return explain(m.extreme(!q.includes('最短')),'口令时长为什么要用结束时刻减去起始时刻？',cb);
   }
   if(/口令|片段|起止|时段|语音段/.test(q)&&/出现|时间|哪|多久|几段|多少|起止|时段|时长/.test(q)){
    return explain(m.times,'如何通过比较短时能量与门限定位口令的起止时刻？',cb);
   }
   if(/滤掉这些频率|干扰频率|哪些干扰/.test(q)&&signal.peaks.length){
    return explain(m.peaks,'为何用陷波器抑制窄带干扰能保留其他频率的声音？',cb);
   }
   if(/判断滤波器是否稳定/.test(q)){
    return explain(m.stability,'为什么因果系统的极点在单位圆内意味着冲激响应衰减？',cb);
   }
  }
  const context=isLocal?'你是信号与系统助教。仅依据下列实测结果回答问题，使用简洁中文。'+measured(signal).report.slice(0,700):intro+'当前数据：'+JSON.stringify(facts).slice(0,1100);
  const messages=[{role:'system',content:context},
   ...history.map(m=>({role:m.role,content:m.content.slice(0,260)})),{role:'user',content:q+(isLocal?' /no_think':'')}];
  return isLocal?localChat(messages,cb):{reply:(await access.send({messages})).content}
 }
 const messages=[{role:'system',content:intro+'依次调用三个工具，每次调用一个，完成后分三行报告干扰、稳定性与时间区间。'},
                 {role:'user',content:'请对当前音频进行频谱分析、降噪和口令定位。'}];
 let stage=0,peaks,filtered,events;
 function run(name,args={}){
  if(name!==defs[stage]?.function.name)return {error:'请先调用 '+(defs[stage]?.function.name||'已完成')};
  const rate=signal.rate;let result;
  if(stage===0){
    peaks=spectrum(tracks[0],rate);
    result={suspected_narrowband_interference_hz:peaks,sample_rate_hz:rate,duration_sec:signal.seconds}
  }else if(stage===1){
    filtered=filter(tracks[0],rate,peaks,args.q);
    result={removed_frequencies_hz:peaks,max_pole_magnitude:filtered.pole,q:args.q??30}
  }else{
    events=detect(filtered.clean,rate,args.threshold);result={threshold:args.threshold??.01,detected_event_count:events.length,speech_events_sec:events.slice(0,30)}
  }
  stage++;cb({tool:name,result});return result
 }
 if(isLocal){
  const finish=await qwenAgent(run,cb,onlySpectrum);
  if(onlySpectrum)return finish(peaks.length?'疑似窄带干扰为 '+peaks.join(' Hz、')+' Hz。':'未检出强窄带干扰。','频谱中的尖峰代表什么？');
  const values=measured({peaks,pole:filtered.pole,events});
  return finish(values.report,'为何没有干扰峰时应保留原声？',peaks.length?'陷波器使干扰频率附近的信号大幅衰减，同时尽量保留其他频率的声音。':'')
 }
 for(let i=0;i<5;i++){
   const body={messages};
   if(stage<3){body.tools=defs.slice(stage);body.tool_choice='auto'}
   const msg=await access.send(body);
   if(!msg.tool_calls?.length){
    if(stage===3)return {reply:msg.content};
    messages.push({role:'assistant',content:msg.content||''},{role:'user',content:'请实际调用 '+defs[stage].function.name});continue
   }
   messages.push({role:'assistant',content:msg.content||null,tool_calls:msg.tool_calls});
   for(const c of msg.tool_calls)messages.push({role:'tool',tool_call_id:c.id,content:JSON.stringify(run(c.function.name))})
 }
 throw Error('模型未完成所有工具调用，请重试。')
}


function lock(v){busy=v;all('#upload,#sample,#analyse,#clear,[data-model],.prompts button,#auth').forEach(n=>n.disabled=v);$('#analyse').disabled=v||!signal;$('#send').disabled=v||!signal||!$('#question').value.trim()}
async function loadAudio(file){
 if(busy)return;lock(true);player.pause();$('#measured').textContent='正在分析…';
 try{
 const example=!file;
 const {samples,rate}=await readFileAudio(file),peaks=spectrum(samples,rate);
 const {clean,pole}=filter(samples,rate,peaks),events=detect(clean,rate);
 const r={rate,seconds:samples.length/rate,peaks,pole,events};
 tracks=[samples,clean];
 signal=r;source=wav(tracks[0],r.rate);urls.forEach(url=>URL.revokeObjectURL(url));urls=[source,wav(tracks[1],r.rate)].map(blob=>URL.createObjectURL(blob));
 name=example?'合成样例 · 含噪语音.wav':file.name;$('#filename').textContent=name;$('#filename').title=name;
 $('#meta').textContent=r.seconds.toFixed(2)+' 秒　·　'+r.rate.toLocaleString('en-US')+' Hz　·　单声道';$('#sample').hidden=example;
 $('#duration').textContent=clock(r.seconds);$('#peaks').innerHTML=r.peaks.length?r.peaks.join(' / ')+'<em>Hz</em>':'未检出';
 $('#pole').textContent=r.pole===null?'—':r.pole.toFixed(5);$('#count').innerHTML=r.events.length+'<em>段</em>';
 const clips=$('#clips');clips.replaceChildren();if(!r.events.length)clips.textContent='未检出持续 0.15 秒以上的片段';
 r.events.forEach(([a,b],i)=>{const btn=create('button');btn.innerHTML='<b data-icon="play">'+icon('play')+'</b>'+a.toFixed(2)+'–'+b.toFixed(2)+' s';btn.title='试听第 '+(i+1)+' 段';btn.onclick=()=>{if(clip?.i===i&&!player.paused){player.pause();clearClip();return}clearClip();setSide(1,a,true);clip={i,end:b};btn.classList.add('active')};clips.append(btn)});
 clearClip();setSide(0,0,false);draw();historyByModel={qwen:[],gpt:[]};$('#question').value='';renderChat();
 }catch(e){toast(e.name==='EncodingError'?'无法解码此文件，请改用 WAV、MP3 或 FLAC。':e.message)}
 finally{lock(false);$('#measured').innerHTML=signal?'<b data-icon="check">'+icon('check')+'</b>本地计算':'请导入音频'}
}
function draw(){
 if(!signal)return;
 tracks.forEach((data,i)=>{
 const cv=$(i?'#clean':'#original'),w=cv.clientWidth,h=cv.clientHeight,ratio=window.devicePixelRatio||1;
 if(!w||!h)return;cv.width=w*ratio;cv.height=h*ratio;const c=cv.getContext('2d');c.scale(ratio,ratio);
 const y=h*.58,amp=h*.39;c.lineWidth=1;c.strokeStyle='#ffffff0f';
 for(let k=0;k<=32;k++){const x=Math.floor(k*w/32)+.5;c.strokeStyle=k%4?'#ffffff09':'#ffffff15';c.beginPath();c.moveTo(x,0);c.lineTo(x,h);c.stroke()}
 c.fillStyle='#ffffff12';[y-amp*.5,y,y+amp*.5].forEach(z=>c.fillRect(0,z,w,1));
 if(i)for(let [s,e] of signal.events){c.fillStyle='#49edbd11';c.fillRect(w*s/signal.seconds,0,w*(e-s)/signal.seconds,h)}
 c.strokeStyle=i?'#60e3c1':'#90aafd';c.lineWidth=1.35;c.beginPath();
 const n=Math.floor(w/2);
 for(let j=0;j<n;j++){let lo=0,hi=0;for(let k=Math.floor(j*data.length/n),end=Math.ceil((j+1)*data.length/n);k<end;k++){lo=Math.min(data[k],lo);hi=Math.max(data[k],hi)}let x=(j+.5)*w/n;c.moveTo(x,y-hi*amp/32768-.55);c.lineTo(x,y-lo*amp/32768+.55)}
 c.stroke()
 });
 const ticks=$('#ticks'),n=ticks.clientWidth>550?8:4;ticks.replaceChildren();for(let i=0;i<=n;i++){const v=signal.seconds*i/n;ticks.append(create('span','',signal.seconds<60?+v.toFixed(2)+'s':clock(v).slice(0,5)))}
}
new ResizeObserver(draw).observe($('#tracks'));
function clearClip(){clip=null;all('#clips .active').forEach(n=>n.classList.remove('active'))}
function sync(){
 const t=player.currentTime||0,f=signal?Math.min(1,t/signal.seconds):0;
 $('#head').style.left=(f*100)+'%';$('#now').textContent=clock(t);$('#seek').value=f*10000;$('#seek').style.setProperty('--v',f*100+'%');
 if(clip&&t>=clip.end){player.pause();clearClip()}
}
function state(){
 const playing=!player.paused;$('#play b').innerHTML=icon(playing?'pause':'play');
 all('[data-play]').forEach((n,i)=>n.firstElementChild.innerHTML=icon(playing&&side===i?'pause':'play'));
 all('[data-side]').forEach((n,i)=>{n.classList.toggle('active',side===i);n.setAttribute('aria-pressed',side===i)});
 sync()
}
function play(){player.play().catch(e=>{if(e.name!=='AbortError')toast('播放失败，请再次点击播放。')})}
function setSide(i,t=player.currentTime,run=!player.paused){
 if(!signal)return;clearClip();side=i;
 if(player.src!==urls[i])player.src=urls[i];player.currentTime=t>=signal.seconds-.001?0:t;
 if(run)play();else player.pause();state()
}
function toggle(){if(!signal)return;if(player.paused)play();else player.pause()}
all('[data-side]').forEach(btn=>btn.onclick=()=>setSide(+btn.dataset.side));
all('[data-play]').forEach((btn,i)=>btn.onclick=()=>side===i?toggle():setSide(i,player.currentTime,true));
$('#play').onclick=toggle;$('#restart').onclick=()=>{clearClip();player.currentTime=0;sync()};
player.onplay=()=>{state();requestAnimationFrame(function loop(){sync();if(!player.paused)requestAnimationFrame(loop)})};player.onpause=state;player.onended=()=>{clearClip();state()};player.onseeked=sync;
$('#seek').oninput=e=>{if(signal){clearClip();player.currentTime=e.target.value/10000*signal.seconds;sync()}};
function vol(v){player.volume=v/100;$('#volume').value=v;$('#volume').style.setProperty('--v',v+'%');$('#mute b').innerHTML=icon(v?'vol':'mute')}
let prev=55;vol(prev);$('#volume').oninput=e=>vol(+e.target.value);$('#mute').onclick=()=>{if(player.volume){prev=player.volume*100;vol(0)}else vol(prev)};
function position(e){const box=$('#tracks').getBoundingClientRect();return Math.max(0,Math.min(.999,(e.clientX-box.x)/box.width))*signal.seconds}
$('#tracks').onpointerdown=e=>{if(!signal||e.target.closest('button'))return;$('#tracks').setPointerCapture(e.pointerId);setSide(e.clientY<$('#b').getBoundingClientRect().y?0:1,position(e))};
$('#tracks').onpointermove=e=>{if($('#tracks').hasPointerCapture(e.pointerId)){player.currentTime=position(e);sync()}};
document.onkeydown=e=>{if(e.target.closest('textarea,input')||$('#dialog').open||e.altKey||e.ctrlKey||e.metaKey)return;
 if(e.code==='Space'&&!e.target.closest('button:focus-visible')){e.preventDefault();toggle()}else if(['KeyA','KeyB'].includes(e.code))setSide(e.code==='KeyA'?0:1)};
$('#upload').onclick=()=>$('#choose').click();$('#choose').onchange=e=>{if(e.target.files[0])loadAudio(e.target.files[0]);e.target.value=''};
$('#sample').onclick=()=>loadAudio();
$('#export').onclick=()=>{if(signal){const a=create('a');a.href=urls[1];a.download=name.replace(/\.[^.]+$/,'')+'_降噪.wav';a.click()}};
window.ondragover=e=>{e.preventDefault();if(!busy)$('#drop').hidden=false};window.ondragleave=e=>{if(!e.relatedTarget)$('#drop').hidden=true};window.ondrop=e=>{e.preventDefault();$('#drop').hidden=true;if(e.dataTransfer.files[0])loadAudio(e.dataTransfer.files[0])};
const messages=$('#messages');
function bubble(item){
 const block=create('div','message '+item.role);
 if(item.role==='assistant'){
 const author=create('div','speaker');author.innerHTML='<span class="avatar"><b data-icon="spark">'+icon('spark')+'</b></span>'+models[model];block.append(author);
 for(const label of item.tools||[])block.append(create('span','tool',label))
 }
 const txt=create('div',item.role==='assistant'?'bubble':'',item.content);block.append(txt);if(item.trace)block.append(showTrace(item.trace));messages.append(block);messages.scrollTop=messages.scrollHeight;return txt
}
function renderChat(){
 messages.replaceChildren();const hist=historyByModel[model];
 all('[data-model]').forEach(el=>{el.classList.toggle('active',el.dataset.model===model);el.setAttribute('aria-pressed',el.dataset.model===model)});
 $('#auth').hidden=model!=='gpt';$('#modelNote').textContent=model==='qwen'?'Qwen3 · 本地工具调用，首次下载约 620 MB':'灵眸 API · 发送对话与计算结果，按用量计费';
 if(!hist.length){
 const welcome=create('div','message');const text=signal?.peaks.length?'已检测到 '+signal.peaks.join(' Hz、')+' Hz 的窄带干扰。':'当前未检测到强窄带干扰。';
 welcome.append(create('div','bubble','预览结果 · '+text+(model==='qwen'?'点击「启动智能分析」查看千问逐轮调用工具的过程，也可以输入「只分析频谱」。':'可以先试听两条音轨，或让我解释这次处理。')));
 const prompts=create('div','prompts');['为什么要滤掉这些频率？','怎样判断滤波器是否稳定？','口令出现在哪些时段？'].forEach((p,i)=>{const q=create('button','',!signal?.peaks.length&&!i?'为什么降噪前后听起来一样？':p);const k=create('b');k.dataset.icon='up';k.innerHTML=icon('up');q.prepend(k);q.onclick=()=>ask(false,q.textContent);prompts.append(q)});
 welcome.append(prompts);messages.append(welcome)
 }else hist.forEach(bubble);messages.scrollTop=messages.scrollHeight
}
all('[data-model]').forEach(btn=>btn.onclick=()=>{if(!busy){model=btn.dataset.model;renderChat()}});
$('#clear').onclick=()=>{historyByModel[model]=[];renderChat()};
async function ask(agent=false,q=''){
 if(!signal||busy)return;
 if(!agent&&/\bsk-[a-zA-Z0-9_-]{10,}/.test(q||$('#question').value)){toast('请勿在聊天中发送密钥。请点击 GPT 页面中的「输入临时密钥」。');return}
 q=agent?'分析干扰频率、滤波稳定性和口令时段。':(q||$('#question').value).trim();if(!q)return;
 if(model==='gpt'&&!access.ready())return;
 if(model==='qwen'&&!agreed){
   if(!confirm('千问首次使用需在浏览器下载约 620 MB 模型，建议使用电脑和稳定网络。继续吗？'))return;
   agreed=true
 }
 const history=historyByModel[model],facts={'干扰频率Hz':signal.peaks,'采样率Hz':signal.rate,'时长秒':signal.seconds,'最大极点模':signal.pole,'检出段数':signal.events.length,'口令时段秒':signal.events.slice(0,30)};
 const payload=agent?source:JSON.stringify({facts,history:history.filter(h=>!h.error).slice(-4).map(({role,content})=>({role,content})),q});
 if(!agent)$('#question').value='';if(!history.length)messages.replaceChildren();
 const user={role:'user',content:q};history.push(user);bubble(user);lock(true);
 const answer={role:'assistant',tools:[],content:''},txt=bubble(answer);txt.classList.add('thinking');const start=Date.now();
 let action=model==='qwen'?'千问正在本机推理':'等待 GPT 回复';
 const tick=()=>txt.textContent=action+' · '+Math.floor((Date.now()-start)/1000)+' 秒';tick();const id=setInterval(tick,1000);
 try{
 const r=await request((agent?'agent/':'chat/')+model,payload,o=>{
 if(o.progress!==undefined){action=o.progress<100?"正在加载千问 "+o.progress+"%":o.phase||"千问正在生成回答";tick()}
 if(o.trace){
  (answer.trace??=[]).push(o.trace);
  const prev=txt.nextElementSibling,box=showTrace(answer.trace);
  if(prev){box.open=prev.open;prev.replaceWith(box)}else txt.after(box);
  if(!box.open)messages.scrollTop=messages.scrollHeight
 }
 if(o.tool){const t=o.result;let line;
 if(o.tool==='analyze_spectrum')line='FFT 频谱分析　'+(t.suspected_narrowband_interference_hz.join(' / ')||'未检出')+(t.suspected_narrowband_interference_hz.length?' Hz':'');
 else if(o.tool==='notch_filter')line='IIR 陷波　'+(t.max_pole_magnitude?'Q = 30　最大极点模 '+t.max_pole_magnitude:'无须滤波');
 else line='STFT 检测　'+t.detected_event_count+' 段口令';
 answer.tools.push(line);txt.before(create('span','tool',line));action='正在分析结果';tick();messages.scrollTop=messages.scrollHeight
 }});
 if(!r.reply)throw Error('未生成完整报告，请重试。');answer.content=r.reply.replace(/\*\*/g,'')
 }catch(e){answer.content='未完成。'+e.message;answer.error=true}
 finally{clearInterval(id);txt.classList.remove('thinking');txt.textContent=answer.content;history.push(answer);messages.scrollTop=messages.scrollHeight;lock(false)}
}
$('#analyse').onclick=()=>ask(true);$('#question').oninput=()=>lock(busy);$('#send').onclick=()=>ask();$('#question').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();ask()}};
$('#help').onclick=()=>$('#dialog').showModal();
loadAudio();

})();
