// The language model runs in a dedicated worker. It never receives any credentials or audio.
let generator;
// Qwen3 ChatML. Only the opening tag is prefilled. The model writes the entire JSON.
function toolPrompt({messages,tools,finish}){
 const turn=(role,text)=>'<|im_start|>'+role+'\n'+text+'<|im_end|>\n';
 let prompt=turn('system',messages[0].content+(finish?'':'\n# Tools\n<tools>\n'+tools.map(t=>JSON.stringify(t)).join('\n')+
   '\n</tools>\nFor each function call, return a json object with function name and arguments within <tool_call></tool_call> XML tags:\n<tool_call>\n{"name": <function-name>, "arguments": <args-json-object>}\n</tool_call>'));
 for(const msg of messages.slice(1)){
   if(msg.role==='tool')prompt+=turn('user','<tool_response>\n'+msg.content+'\n</tool_response>'+(msg.instruction||''));
   else prompt+=turn(msg.role,msg.content);
 }
 return prompt+'<|im_start|>assistant\n<think>\n\n</think>\n\n'+(finish?'':'<tool_call>\n');
}
self.onmessage=async({data})=>{
 try{
  if(!generator){
   const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js');
   env.allowLocalModels=false;
   env.backends.onnx.wasm.numThreads=1;
   generator=await pipeline('text-generation','onnx-community/Qwen3-0.6B-ONNX',{
      revision:'79346d370dfae34801d26993fda9ae2372900fd0',device:'wasm',dtype:'q8',
      progress_callback:p=>{if(p.status==='progress'&&p.total>10000000)postMessage({progress:Math.round(p.progress)})}
   });
  }
  postMessage({progress:100,phase:data.phase});
  const input=data.tools?toolPrompt(data):data.messages;
  const out=await generator(input,{do_sample:false,max_new_tokens:data.limit||240,return_full_text:false});
  let reply=out[0].generated_text;if(Array.isArray(reply))reply=reply.at(-1).content;
  reply=String(reply).replace(/<think>[\s\S]*?<\/think>/gi,'').trim();
  if(!reply||reply.startsWith('<think>'))throw Error();
  if(data.tools&&!data.finish)reply=reply.split('</tool_call>')[0].replace(/^<tool_call>/,'').trim();
  postMessage({reply});
 }catch(e){postMessage({error:'千问加载或推理失败，请检查网络、可用内存和浏览器兼容性。音频处理仍可使用。'})}
};
