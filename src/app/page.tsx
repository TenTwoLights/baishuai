"use client";

import { useEffect, useState } from "react";

type Shot = {
  id: string; shotNumber: number; description: string; prompt: string;
  status: string; generatedVideoUrl: string; duration: number;
};
type Episode = { id: string; title: string; script: string; shots: Shot[] };
type Asset = { id: string; name: string; description: string; referenceImageUrl: string };
type Job = {
  id: string; status: string; prompt: string; error: string; estimatedCostCents: number;
  reservedCostCents: number; billingState: string; outputUrl: string; kind: string;
};
type Project = {
  id: string; title: string; genre: string; episodes: Episode[];
  characters: Asset[]; scenes: Asset[]; jobs: Job[];
};
type Budget = {
  limitCents: number; reservedCents: number; spentEstimateCents: number;
  remainingCents: number; activeJobs: number;
};

const money = (cents: number) => "$" + (cents / 100).toFixed(2);

export default function Studio() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [pid, setPid] = useState("");
  const [eid, setEid] = useState("");
  const [tab, setTab] = useState("剧本");
  const [title, setTitle] = useState("");
  const [script, setScript] = useState("");
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [paidEnabled, setPaidEnabled] = useState(false);
  const [imageRate, setImageRate] = useState<number | null>(null);
  const [videoRate, setVideoRate] = useState<number | null>(null);
  const [budget, setBudget] = useState<Budget>({
    limitCents: 3000, reservedCents: 0, spentEstimateCents: 0, remainingCents: 3000, activeJobs: 0
  });

  const project = projects.find(item => item.id === pid);
  const episode = project?.episodes.find(item => item.id === eid) || project?.episodes[0];
  const imageEnabled = configured && paidEnabled && imageRate !== null && budget.remainingCents > 0;
  const videoEnabled = configured && paidEnabled && videoRate !== null && budget.remainingCents > 0;

  async function load() {
    const response = await fetch("/api/studio", { cache: "no-store" });
    if (!response.ok) throw new Error("读取失败，请检查数据库初始化");
    const data = await response.json();
    setProjects(data.projects);
    setBudget(data.budget);
    setConfigured(data.configured);
    setPaidEnabled(data.paidEnabled);
    setImageRate(data.imageRateCents);
    setVideoRate(data.videoRateCentsPer5s);
  }

  useEffect(() => { load().catch(error => setError(error.message)); }, []);
  useEffect(() => { setScript(episode?.script || ""); }, [episode?.id, episode?.script]);

  async function act(action: string, payload: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, projectId: pid, episodeId: episode?.id, ...payload })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "操作失败");
      await load();
      if (data.project) {
        setPid(data.project.id);
        setEid("");
        setTitle("");
      }
      if (data.episode) setEid(data.episode.id);
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "操作失败");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const tabs = ["剧本", "人物", "场景", "分镜", "任务", "成本", "成片素材"];

  return (
    <div className="shell">
      <aside>
        <h2>◈ 短剧工场</h2>
        <small>AI DRAMA STUDIO · V0.3</small>
        <h4>项目</h4>
        {projects.map(item => (
          <button className={item.id === pid ? "selected" : ""} key={item.id}
            onClick={() => { setPid(item.id); setEid(""); }}>{item.title}</button>
        ))}
        <input placeholder="新项目名称" value={title} onChange={event => setTitle(event.target.value)} />
        <button disabled={busy || !title.trim()} onClick={() => act("project", { title })}>＋ 创建项目</button>
        <hr />
        <p>{configured ? "API Key 已配置" : "本地模式 · 未配置 API Key"}</p>
        <p>{paidEnabled ? "付费开关已开启" : "付费生成总开关：关闭"}</p>
        <p>视频目标规格：1080P · 9:16</p>
      </aside>

      <main>
        <header>
          <div>
            <small>本地制作工作台 / {project?.title || "新建项目"}</small>
            <h1>{project?.title || "开始你的第一部短剧"}</h1>
          </div>
          <button disabled={busy} onClick={() => load().catch(error => setError(error.message))}>刷新</button>
        </header>

        {error && <p className="error">{error}</p>}

        <section className="budget-panel">
          <div className="budget-heading">
            <div><small>本轮测试硬预算上限</small><h2>{money(budget.limitCents)}</h2></div>
            <span className="lock-label">付费生成 {paidEnabled ? "已开启" : "已锁定"}</span>
          </div>
          <div className="budget-grid">
            <div><small>估算已结算</small><strong>{money(budget.spentEstimateCents)}</strong></div>
            <div><small>任务预留</small><strong>{money(budget.reservedCents)}</strong></div>
            <div><small>可用预算</small><strong>{money(budget.remainingCents)}</strong></div>
          </div>
          <div className="budget-track"><span style={{ width: Math.min(100, ((budget.spentEstimateCents + budget.reservedCents) / Math.max(1, budget.limitCents)) * 100) + "%" }} /></div>
          <p>系统按你配置的服务商单价预留预算，并将本轮累计预留与估算结算限制在 $30。实际账单仍以服务商控制台为准；单价未配置或付费开关关闭时，生成请求会被服务端拒绝。</p>
        </section>

        {project ? (
          <>
            <div className="metrics">
              <article>剧集<strong>{project.episodes.length}</strong></article>
              <article>人物<strong>{project.characters.length}</strong></article>
              <article>镜头<strong>{project.episodes.reduce((count, item) => count + item.shots.length, 0)}</strong></article>
              <article>生成任务<strong>{project.jobs.length}</strong></article>
            </div>

            <div className="toolbar">
              <select value={episode?.id || ""} onChange={event => setEid(event.target.value)}>
                {project.episodes.map(item => <option value={item.id} key={item.id}>{item.title}</option>)}
              </select>
              <button disabled={busy} onClick={() => act("episode")}>＋ 新剧集</button>
            </div>

            <nav>
              {tabs.map(item => <button key={item} className={tab === item ? "selected" : ""}
                onClick={() => { setTab(item); setName(""); setDesc(""); }}>{item}</button>)}
            </nav>

            {tab === "剧本" && (
              <section>
                <h2>剧本编辑与规则拆镜</h2>
                <p>用“场景：地点”标记场景，每行一条动作或对白。当前为本地规则拆镜，不是 GPT 自动导演。</p>
                <textarea rows={14} value={script} onChange={event => setScript(event.target.value)}
                  placeholder={"场景：客厅\n男主：……\n女主转身望向窗外。"} />
                <button disabled={busy || !script.trim()} onClick={async () => {
                  if (episode?.shots.length && !window.confirm("重新拆分会替换尚未生成的镜头，是否继续？")) return;
                  if (await act("script", { script })) setTab("分镜");
                }}>保存并拆分镜头</button>
              </section>
            )}

            {(tab === "人物" || tab === "场景") && (
              <section>
                <h2>{tab}资产库</h2>
                <input placeholder="名称" value={name} onChange={event => setName(event.target.value)} />
                <textarea rows={4} placeholder="详细设定：外貌、服装、性格或空间、光线"
                  value={desc} onChange={event => setDesc(event.target.value)} />
                <button disabled={busy || !name.trim()} onClick={async () => {
                  if (await act(tab === "人物" ? "character" : "scene", { name, description: desc })) {
                    setName(""); setDesc("");
                  }
                }}>保存资产</button>
                <div className="cards">
                  {(tab === "人物" ? project.characters : project.scenes).map(asset => (
                    <article key={asset.id}>
                      {asset.referenceImageUrl && <img src={asset.referenceImageUrl} alt={asset.name} />}
                      <h3>{asset.name}</h3><p>{asset.description}</p>
                      <button disabled={!imageEnabled || busy} onClick={() => {
                        if (window.confirm("本次参考图估算费用 " + money(imageRate || 0) + "。当前总预算上限 $30。确认提交付费任务？")) {
                          act("image", { id: asset.id, kind: tab === "人物" ? "character" : "scene", confirm: true });
                        }
                      }}>生成参考图</button>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {tab === "分镜" && (
              <section>
                <h2>分镜工作台 · 1080P</h2>
                <p>视频生成只有在服务端付费开关、API Key、1080P 单价和预算校验全部通过后才可提交。</p>
                {episode?.shots.map(shot => (
                  <ShotEditor key={shot.id} shot={shot} disabled={busy} canGenerate={videoEnabled}
                    rateCents={videoRate || 0}
                    save={prompt => act("edit", { id: shot.id, prompt })}
                    generate={() => act("video", { id: shot.id, confirm: true })} />
                ))}
              </section>
            )}

            {tab === "任务" && (
              <section>
                <h2>生成任务与费用核对</h2>
                <p>任务结果不确定时不会自动重试，也不会自动释放预算。请先核对服务商控制台，再进行人工结算。</p>
                {project.jobs.map(job => (
                  <article key={job.id}>
                    <div className="job-heading"><b>{job.kind === "image" ? "图片任务" : "视频任务"} · {job.status}</b><strong>{money(job.estimatedCostCents)}</strong></div>
                    <small>费用状态：{job.billingState} · 预留：{money(job.reservedCostCents)}</small>
                    <p>{job.prompt}</p>
                    {job.error && <p className="error">{job.error}</p>}
                    {job.outputUrl && (job.kind === "video"
                      ? <video controls src={job.outputUrl} />
                      : <a href={job.outputUrl} target="_blank" rel="noreferrer">打开生成图片</a>)}
                    {["queued", "running", "saving"].includes(job.status) && (
                      <button disabled={busy} onClick={() => act("poll", { id: job.id })}>查询任务状态</button>
                    )}
                    {["submitting", "uncertain", "failed", "cancelled", "expired"].includes(job.status) && job.reservedCostCents > 0 && (
                      <div className="toolbar">
                        <button disabled={busy} onClick={() => {
                          if (window.confirm("只有在服务商控制台确认任务未产生费用或未创建任务时，才可释放预留预算。确定继续？")) {
                            act("reconcile", { id: job.id, decision: "release" });
                          }
                        }}>确认未扣费，释放预留</button>
                        <button disabled={busy} onClick={() => {
                          if (window.confirm("确认该任务已经产生费用且已结束？系统将按预估费用计入 $30 预算。")) {
                            act("reconcile", { id: job.id, decision: "settle" });
                          }
                        }}>确认已计费，结算预留</button>
                      </div>
                    )}
                  </article>
                ))}
              </section>
            )}

            {tab === "成本" && (
              <section>
                <h2>预算与成本控制</h2>
                <h1>{money(budget.remainingCents)}</h1>
                <p>当前可用预算。硬上限 $30；任务预留和估算结算都会占用额度。</p>
                <p>1080P 视频单价配置：{videoRate ? money(videoRate) + " / 5秒" : "未配置，视频生成保持禁用"}</p>
                <p>图片单价配置：{imageRate ? money(imageRate) + " / 张" : "未配置，图片生成保持禁用"}</p>
                <p>活动任务锁：{budget.activeJobs} / 1</p>
                <p>注意：平台预算锁使用你配置的预估单价，不是 BytePlus 的实时账单接口。首次付费前必须用服务商控制台核对准确单价。</p>
              </section>
            )}

            {tab === "成片素材" && (
              <section>
                <h2>本集镜头素材</h2>
                <p>按分镜顺序预览和下载。当前尚无自动剪辑与合成。</p>
                {episode?.shots.filter(shot => shot.generatedVideoUrl).map(shot => (
                  <article key={shot.id}>
                    <h3>镜头 {shot.shotNumber}</h3>
                    <video controls src={shot.generatedVideoUrl} />
                    <a href={shot.generatedVideoUrl} download>下载镜头</a>
                  </article>
                ))}
              </section>
            )}
          </>
        ) : <section>请在左侧创建或选择项目。无需配置密钥即可开始编辑。</section>}
      </main>
    </div>
  );
}

function ShotEditor(props: {
  shot: Shot; disabled: boolean; canGenerate: boolean; rateCents: number;
  save: (prompt: string) => Promise<boolean>; generate: () => Promise<boolean>;
}) {
  const [prompt, setPrompt] = useState(props.shot.prompt);
  useEffect(() => setPrompt(props.shot.prompt), [props.shot.prompt]);
  const estimate = props.rateCents * Math.ceil(props.shot.duration / 5);
  const locked = ["queued", "running", "submitting", "saving", "uncertain"].includes(props.shot.status);

  return (
    <article>
      <h3>镜头 {props.shot.shotNumber} · {props.shot.duration} 秒 · {props.shot.status}</h3>
      <p>{props.shot.description}</p>
      <textarea rows={3} value={prompt} onChange={event => setPrompt(event.target.value)} />
      <div className="toolbar">
        <button disabled={props.disabled} onClick={() => props.save(prompt)}>保存提示词</button>
        <button disabled={props.disabled || !props.canGenerate || prompt !== props.shot.prompt || locked}
          onClick={() => {
            if (window.confirm("1080P 预计费用 " + money(estimate) + "，实际以服务商账单为准。确认提交付费生成？")) {
              props.generate();
            }
          }}>生成 1080P 视频</button>
      </div>
    </article>
  );
}