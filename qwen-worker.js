// The language model runs in a dedicated worker. It never receives any credentials or audio.
let generator;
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
  postMessage({progress:100});
  const out=await generator(data.messages,{do_sample:false,max_new_tokens:data.limit||240,return_full_text:false});
  let reply=out[0].generated_text;if(Array.isArray(reply))reply=reply.at(-1).content;
  reply=String(reply).replace(/<think>[\s\S]*?<\/think>/gi,'').trim();
  if(!reply||reply.startsWith('<think>'))throw Error();
  postMessage({reply});
 }catch(e){postMessage({error:'千问加载或推理失败，请检查网络、可用内存和浏览器兼容性。音频处理仍可使用。'})}
};
