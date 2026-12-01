import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createSeedanceTask, getSeedanceTask, generateSeedreamImage, isBytePlusConfigured } from "@/lib/byteplus";
import { persistRemoteFile } from "@/lib/storage";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const fail=(message:string,status=400)=>NextResponse.json({error:message},{status});
const str=(v:unknown,max=12000)=>String(v??"").trim().slice(0,max);
const active=["submitting","queued","running","saving","uncertain"];
export async function GET(){
  const projects=await prisma.project.findMany({orderBy:{updatedAt:"desc"},include:{episodes:{orderBy:{episodeNumber:"asc"},include:{shots:{orderBy:{shotNumber:"asc"}}}},characters:true,scenes:true,assets:true,jobs:{orderBy:{createdAt:"desc"}}}});
  return NextResponse.json({projects,configured:isBytePlusConfigured(),estimate:Number(process.env.SEEDANCE_ESTIMATED_USD_PER_5S||0)});
}
export async function POST(req:Request){
 try {
  if(req.headers.get("sec-fetch-site")==="cross-site") return fail("拒绝跨站请求",403);
  const b=await req.json();
  if(b.action==="project"){
   const title=str(b.title,100); if(!title)return fail("请输入项目名称");
   const project=await prisma.project.create({data:{title,genre:str(b.genre,50)||"都市爽剧",logline:str(b.logline),episodes:{create:{title:"第1集",episodeNumber:1}}}});
   return NextResponse.json({project});
  }
  const p=await prisma.project.findUnique({where:{id:str(b.projectId,100)}});
  if(!p)return fail("项目不存在",404);
  if(b.action==="episode"){
    const last=await prisma.episode.findFirst({where:{projectId:p.id},orderBy:{episodeNumber:"desc"}});
    const n=(last?.episodeNumber||0)+1;
    return NextResponse.json({episode:await prisma.episode.create({data:{projectId:p.id,episodeNumber:n,title:str(b.title,100)||"第"+n+"集"}})});
  }
  if(b.action==="character"||b.action==="scene"){
    const name=str(b.name,100); if(!name)return fail("请输入名称");
    const description=str(b.description);
    const asset=b.action==="character"?await prisma.character.create({data:{projectId:p.id,name,description,role:str(b.role,50)||"配角",appearance:str(b.appearance),costume:str(b.costume)}}):await prisma.scene.create({data:{projectId:p.id,name,description,location:str(b.location),lighting:str(b.lighting)}});
    return NextResponse.json({asset});
  }
  if(b.action==="image"){
    if(!isBytePlusConfigured())return fail("未配置图片 API",503);
    if(b.confirm!==true)return fail("请确认付费生成");
    const kind=b.kind==="scene"?"scene":"character";
    const target=kind==="scene"?await prisma.scene.findFirst({where:{id:str(b.id,100),projectId:p.id}}):await prisma.character.findFirst({where:{id:str(b.id,100),projectId:p.id}});
    if(!target)return fail("资产不存在",404);
    const details="appearance" in target?target.appearance+"；服装："+target.costume:"location" in target?target.location+"；光线："+target.lighting:"";
    const prompt="真人写实影视参考图，"+target.name+"，"+target.description+"，"+details+"，真实摄影质感，自然光影，非动漫。";
    const result=await generateSeedreamImage({prompt});
    const url=await persistRemoteFile(result.imageUrl,"images");
    const asset=await prisma.asset.create({data:{projectId:p.id,kind,name:target.name,prompt,url,metadata:JSON.stringify({model:result.model})}});
    if(kind==="scene")await prisma.scene.update({where:{id:target.id},data:{referenceImageUrl:url}});
    else await prisma.character.update({where:{id:target.id},data:{referenceImageUrl:url}});
    return NextResponse.json({asset});
  }
  if(b.action==="poll"){
    const job=await prisma.generationJob.findFirst({where:{id:str(b.id,100),projectId:p.id}});
    if(!job)return fail("任务不存在",404);
    if(!job.externalTaskId||!["queued","running","saving"].includes(job.status))return NextResponse.json({job});
    const remote=await getSeedanceTask(job.externalTaskId);
    let status=String(remote.status||"running"),outputUrl=job.outputUrl,error="";
    if(status==="succeeded"){
      if(!remote.content?.video_url){status="saving";error="服务商暂未返回视频链接";}
      else {try{outputUrl=await persistRemoteFile(String(remote.content.video_url),"videos");}catch{status="saving";error="素材保存失败，请再次查询，勿重复付费生成";}}
    }
    if(!["queued","running","saving","succeeded","failed","cancelled","expired"].includes(status))status="running";
    if(status==="failed")error=str(remote.error?.message||"服务商生成失败",1000);
    const updated=await prisma.$transaction(async tx=>{
      const j=await tx.generationJob.update({where:{id:job.id},data:{status,outputUrl,error,...(["succeeded","failed","cancelled","expired"].includes(status)?{completedAt:new Date()}: {})}});
      if(job.shotId)await tx.shot.update({where:{id:job.shotId},data:{status,...(outputUrl?{generatedVideoUrl:outputUrl}:{})}});
      return j;
    });
    return NextResponse.json({job:updated});
  }
  const ep=await prisma.episode.findFirst({where:{id:str(b.episodeId,100),projectId:p.id}});
  if(!ep)return fail("剧集不存在",404);
  if(b.action==="script"){
    const script=str(b.script,60000);
    const lines=script.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    let scene="主场景";
    const shots: {shotNumber:number;sceneName:string;characters:string;description:string;dialogue:string;prompt:string;duration:number}[]=[];
    for(const line of lines){
      if(/^场景[：:]/.test(line)){scene=line.replace(/^场景[：:]\s*/,"");continue;}
      const m=line.match(/^([^：:]{1,12})[：:]\s*(.+)$/);
      const characters=m?m[1]:"";
      shots.push({shotNumber:shots.length+1,sceneName:scene,characters,description:line,dialogue:m?m[2]:"",duration:5,prompt:"真人写实短剧，竖屏9:16，"+scene+"。"+line+"。保持人物外貌、发型、服装、场景连续。自然表演，电影布光。"});
    }
    if(!shots.length||shots.length>80)return fail("请输入1至80条动作或对白");
    await prisma.$transaction(async tx=>{
      const existing=await tx.shot.count({where:{episodeId:ep.id,jobs:{some:{}}}});
      if(existing)throw new Error("已有生成记录，禁止覆盖分镜；请新建剧集或逐镜修改");
      await tx.shot.deleteMany({where:{episodeId:ep.id}});
      await tx.episode.update({where:{id:ep.id},data:{script,status:"storyboarded"}});
      await tx.shot.createMany({data:shots.map(s=>({...s,episodeId:ep.id}))});
    });
    return NextResponse.json({count:shots.length});
  }
  const shot=await prisma.shot.findFirst({where:{id:str(b.id,100),episodeId:ep.id}});
  if(!shot)return fail("镜头不存在",404);
  if(b.action==="edit"){
    const prompt=str(b.prompt);if(!prompt)return fail("提示词不能为空");
    return NextResponse.json({shot:await prisma.shot.update({where:{id:shot.id},data:{prompt}})});
  }
  if(b.action==="video"){
    if(!isBytePlusConfigured())return fail("未配置视频 API",503);
    if(b.confirm!==true)return fail("请确认付费生成");
    const price=Number(process.env.SEEDANCE_ESTIMATED_USD_PER_5S||0);
    if(!Number.isFinite(price)||price<=0)return fail("请先设置正数的预估单价");
    const duration=Math.min(30,Math.max(4,shot.duration));
    const job=await prisma.$transaction(async tx=>{
      if(await tx.generationJob.count({where:{shotId:shot.id,status:{in:active}}}))throw new Error("已有未完成任务，禁止重复提交");
      await tx.shot.update({where:{id:shot.id},data:{status:"submitting"}});
      return tx.generationJob.create({data:{projectId:p.id,shotId:shot.id,model:process.env.SEEDANCE_MODEL_ID||"dreamina-seedance-2-5-260628",prompt:shot.prompt,status:"submitting",estimatedCostCents:Math.ceil(price*duration/5*100),inputJson:JSON.stringify({duration,ratio:"9:16",resolution:"720p"})}});
    });
    try{
      const remote=await createSeedanceTask({prompt:shot.prompt,duration,resolution:"720p",ratio:"9:16",generateAudio:true});
      await prisma.$transaction([prisma.generationJob.update({where:{id:job.id},data:{externalTaskId:remote.taskId,status:"queued"}}),prisma.shot.update({where:{id:shot.id},data:{status:"queued"}})]);
    }catch{
      await prisma.generationJob.update({where:{id:job.id},data:{status:"uncertain",error:"提交结果未知，请到服务商控制台核实，禁止自动重试"}});
      return fail("提交结果未知，已锁定重复生成",502);
    }
    return NextResponse.json({id:job.id});
  }
  return fail("未知操作");
 }catch(e){return fail(e instanceof Error?e.message:"操作失败",400);}
}
