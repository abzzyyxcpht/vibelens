import { keyChips, POINTER_HINTS, SHORTCUTS, SHORTCUT_GROUPS } from '../core/shortcuts';
import type { ShortcutDef } from '../core/shortcuts';
import { useAppStore } from '../state/store';
import { OverlayShell } from './OverlayShell';

function KeyChips({ keys }: { keys: string }) {
  return (
    <span className="keys">
      {keyChips(keys).map((step, index) => (
        <span className="keys-step" key={index}>
          {index > 0 && <span className="keys-then">再按</span>}
          {step.map((token, position) => (
            <kbd key={position}>{token}</kbd>
          ))}
        </span>
      ))}
    </span>
  );
}

function condition(shortcut: ShortcutDef): string | null {
  if (shortcut.landing) return '仅落地页';
  if (shortcut.scope === 'list') return '列表获得焦点时';
  if (shortcut.views) return null;
  return null;
}

/** 快捷键总览：内容全部来自注册表，界面与实际行为不会各说各话。 */
export function ShortcutHelp() {
  const setOverlay = useAppStore((state) => state.setOverlay);
  return (
    <OverlayShell
      title="快捷键"
      caption="键位随平台变化：Windows / Linux 用 Ctrl，macOS 用 ⌘。按 Esc 关闭。"
      wide
      onClose={() => setOverlay('none')}
    >
      <div className="keys-grid">
        {SHORTCUT_GROUPS.map((group) => {
          const rows = SHORTCUTS.filter((shortcut) => shortcut.group === group);
          if (rows.length === 0) return null;
          return (
            <section className="keys-group" key={group}>
              <h3>{group}</h3>
              <ul>
                {rows.map((shortcut) => (
                  <li key={shortcut.id}>
                    <KeyChips keys={shortcut.keys} />
                    <span className="keys-label">
                      {shortcut.label}
                      {condition(shortcut) && <em>{condition(shortcut)}</em>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        <section className="keys-group">
          <h3>指针</h3>
          <ul>
            {POINTER_HINTS.map((hint) => (
              <li key={hint.keys}>
                <span className="keys">
                  <kbd>{hint.keys}</kbd>
                </span>
                <span className="keys-label">{hint.label}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </OverlayShell>
  );
}
