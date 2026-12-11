import { useRef } from 'react';
import type { ChangeEvent, InputHTMLAttributes } from 'react';
import { SAMPLE_PROJECTS } from '../samples/manifest';
import { useAppStore } from '../state/store';
import { bookmarkRepoTarget, recentWorkspaces } from '../state/workspaceHistory';
import { OpticalMarkPlate } from './OpticalMarkPlate';
import { Icon } from './icons';
import { GUIDE_STORAGE_KEY } from './GuideOverlay';

const directoryProps = {
  webkitdirectory: '',
  directory: '',
} as unknown as InputHTMLAttributes<HTMLInputElement>;

export function EmptyWorkspace() {
  const ingestFolder = useAppStore((state) => state.ingestFolder);
  const ingestZip = useAppStore((state) => state.ingestZip);
  const loadSample = useAppStore((state) => state.loadSample);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const bindDesktopProject = useAppStore((state) => state.bindDesktopProject);
  const desktopAvailable = typeof window !== 'undefined' && Boolean(window.vibelens?.isDesktop);
  const folderRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);

  const startDemo = async () => {
    await loadSample('xss-coupling-lab');
    let seen = false;
    try {
      seen = localStorage.getItem(GUIDE_STORAGE_KEY) === 'done';
    } catch {
      seen = false;
    }
    if (!seen) setOverlay('guide');
  };

  const recent = recentWorkspaces();
  const onFolder = async (event: ChangeEvent<HTMLInputElement>) => {
    const list = event.target.files;
    if (list && list.length > 0) await ingestFolder(list);
    event.target.value = '';
  };

  const onZip = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) await ingestZip(file);
  };

  return (
    <div className="landing-wrap">
      <div className="project-entry">
        <section className="entry-hero">
          <div className="entry-copy">
            <h1>
              工程透视<span>工作空间</span>
            </h1>
            <p>沿依赖找到风险，在源码中确认影响，用一份可复检的契约限定修复范围。</p>
            <div className="entry-actions">
              <button
                className="btn primary"
                type="button"
                onClick={() => (desktopAvailable ? void bindDesktopProject() : folderRef.current?.click())}
              >
                <Icon name="layers" />
                {desktopAvailable ? '绑定本地项目' : '导入文件夹'}
              </button>
              <button className="btn" type="button" onClick={() => zipRef.current?.click()}>
                打开 ZIP
              </button>
              <button className="btn quiet" type="button" onClick={() => void startDemo()}>
                载入示例项目 <Icon name="arrowRight" />
              </button>
            </div>
            <span className="entry-local">
              <Icon name="shield" /> 基础分析在本机运行，无需 API Key
            </span>
          </div>
          <div className="entry-figure">
            <OpticalMarkPlate />
          </div>
        </section>
        {recent.length > 0 && (
          <section className="recent-projects" aria-label="最近项目">
            <h2>最近项目</h2>
            {recent.map((item) => (
              <button
                className="btn"
                type="button"
                key={item.projectId}
                title={item.path ?? item.label}
                onClick={() => {
                  if (item.kind === 'sample' && item.sampleId) void loadSample(item.sampleId);
                  else if (item.kind === 'github' && item.repo)
                    void useAppStore.getState().ingestGithubRepo(bookmarkRepoTarget(item) ?? item.repo);
                  else if (item.kind === 'zip') zipRef.current?.click();
                  else if (desktopAvailable) void bindDesktopProject();
                  else folderRef.current?.click();
                }}
              >
                <Icon name="timeline" />
                {item.label}
                <small>{item.kind === 'folder' || item.kind === 'zip' ? '重新选择' : '重新分析'}</small>
              </button>
            ))}
          </section>
        )}
        <section className="sample-library" aria-labelledby="sample-library-title">
          <h2 id="sample-library-title">样本项目</h2>
          {SAMPLE_PROJECTS.map((sample) => (
            <button
              key={sample.id}
              className="sample-project"
              type="button"
              onClick={() => void loadSample(sample.id)}
              title={sample.summary}
            >
              <span className="sample-sign">
                <Icon
                  name={
                    sample.id === 'saas-ops-console'
                      ? 'shield'
                      : sample.id === 'ghpages-hollow-launch'
                        ? 'launch'
                        : sample.id === 'ai-research-backend'
                          ? 'flask'
                          : 'architecture'
                  }
                  size={22}
                />
              </span>
              <span className="sample-name">
                <strong>{sample.title.split(' · ')[0]}</strong>
                <small>{sample.stack}</small>
              </span>
              <span className="sample-subject">{sample.focus.join('、')}</span>
              <Icon name="arrowRight" />
            </button>
          ))}
        </section>
      </div>
      <input ref={folderRef} type="file" multiple hidden {...directoryProps} onChange={onFolder} />
      <input ref={zipRef} type="file" accept=".zip,application/zip" hidden onChange={onZip} />
    </div>
  );
}
