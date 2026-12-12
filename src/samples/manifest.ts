export interface SampleDescriptor {
  id: string;
  title: string;
  summary: string;
  stack: string;
  focus: string[];
}

export const DEMO_SAMPLE = 'xss-coupling-lab';

/** 内置样本是真实多文件源码，分析结果全部由端侧 AST + 规则引擎实时计算。 */
export const SAMPLE_PROJECTS: SampleDescriptor[] = [
  {
    id: 'saas-ops-console',
    title: 'SaaS 运营台 · 凭证裸奔',
    summary: 'Supabase service_role 进入客户端、RLS 策略恒真、角色门禁只写在 localStorage，同一个 service_role JWT 在三个文件中复制传播；运维脚本依赖 requests 2.19.0 旧版本。',
    stack: 'React 19 · TypeScript · Supabase',
    focus: ['密钥泄露', '权限裸奔', '同源副本'],
  },
  {
    id: 'ghpages-hollow-launch',
    title: '静态发布 · 部署崩坏与空壳',
    summary: 'base 指向域名根、HTML 绝对资源路径、BrowserRouter 无 basename，Node 内置模块混入前端；依赖里混入 AI 幻觉包与带 CVE 的旧版 axios，界面用紫蓝渐变、毛玻璃与 Coming soon 撑场。',
    stack: 'React · JavaScript · Vite · GitHub Pages',
    focus: ['部署崩坏', '空壳代码', '视觉 AI 味'],
  },
  {
    id: 'xss-coupling-lab',
    title: '评论区 · 注入与循环耦合',
    summary: 'dangerouslySetInnerHTML 直接消费 URL 参数，innerHTML / document.write / postMessage 通配散布；session、permissions、api 形成三方循环依赖。',
    stack: 'React · JavaScript · 原生 DOM',
    focus: ['注入风险', '令牌存储', '循环依赖'],
  },
  {
    id: 'ai-research-backend',
    title: '科研实验 · AI 推理与 Go 网关',
    summary: 'Python FastAPI + PyTorch 推理服务与 Go Gin 网关并存；包含 torch.load / yaml.load 反序列化、SQL f-string 注入、路径穿越、SSRF、Go Shell 命令注入与 TLS 校验关闭，同时纳入 requirements.txt 与 go.mod 供应链。',
    stack: 'Python · FastAPI · PyTorch · Go',
    focus: ['AI 反序列化', 'SQL / 路径 / SSRF', 'Go 网关'],
  },
];

export function getSample(id: string): SampleDescriptor | undefined {
  return SAMPLE_PROJECTS.find((sample) => sample.id === id);
}
