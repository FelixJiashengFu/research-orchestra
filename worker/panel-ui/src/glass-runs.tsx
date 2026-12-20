import { label, usePanelLocale } from './locale'
import { useEffect, useRef, useState } from 'react'

import { GlassButton } from './components/liquid-glass/glass-button'
import { GlassCard } from './components/liquid-glass/glass-card'

/**
 * Glass run board: every run is one upstream GlassCard (WebGL2 refraction
 * over the panel's ambient gradient), and every task row inside it keeps
 * the native panel layout. The server-rendered page (server/panel.ts) owns
 * the data: it dispatches the full snapshot as a 'worker-panel-snapshot'
 * CustomEvent on document, and this island renders it. The native #runs
 * board stays in the page as the no-JS fallback; on the first snapshot this
 * island adds 'glass-runs-ready' to <body> and panel.css swaps the native
 * board for this one. The settings button dispatches
 * 'worker-settings-open'; panel.ts enriches it and the glass settings
 * dialog (glass-settings-dialog.tsx) answers.
 */

export type TaskSnapshot = {
  id: string
  title?: string
  state?: string
  phase?: string
  phaseLabel?: string
  now?: string
  lastText?: string
  error?: string
  attempts?: number
  elapsedMs?: number
  turns?: number
  tools?: number
  changed?: number
  model?: string
  effort?: string
  sandbox?: string
  verify?: string
  outOfScope?: number
  nextSettings?: { model: string; effort: string; sandbox?: string } | null
}

export type RunSnapshot = {
  id: string
  engineLabel?: string
  repo?: string
  landed?: boolean
  wallMs?: number
  workerMs?: number
  ratio?: number
  tasks?: TaskSnapshot[]
}

export type PanelSnapshotData = {
  runs?: RunSnapshot[]
}

function fmtMs(ms?: number): string {
  if (!ms) return '0s'
  const s = Math.round(ms / 1000)
  if (s < 60) return s + 's'
  const m = Math.floor(s / 60)
  if (m < 60) return m + 'm' + String(s % 60).padStart(2, '0') + 's'
  return Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0') + 'm'
}

function repoBase(repo?: string): string {
  const clean = String(repo || '').split(String.fromCharCode(92)).join('/').replace(/\/+$/, '')
  return clean.split('/').pop() || String(repo || '')
}

const PHASE_DOT: Record<string, string> = {
  working: '#4d6bfe',
  done: '#2fbf71',
  failed: '#f2555a',
  resting: '#6b7484',
}

function verifyLabel(verify?: string): string {
  if (verify === 'passed') return label('检查通过', 'Checks passed')
  if (verify === 'failed') return label('检查失败', 'Check failed')
  if (verify === 'skipped') return label('检查跳过', 'Check skipped')
  return ''
}

const states: Record<string, string> = {
  preparing: 'Preparing', running: 'Working', finishing: 'Finishing', queued: 'Queued',
  done: 'Done', blocked: 'Blocked', failed: 'Failed', timeout: 'Timed out',
  cancelled: 'Cancelled', interrupted: 'Interrupted',
}

function TaskRow({ runId, task }: { runId: string; task: TaskSnapshot }) {
  const meta: string[] = []
  if (task.attempts) meta.push(label('第 ', 'Attempt ') + task.attempts + label(' 次 · ', ' · ') + fmtMs(task.elapsedMs))
  if (task.turns) meta.push(task.turns + label(' 步', ' steps'))
  if (task.tools) meta.push(task.tools + label(' 次工具', ' tools'))
  if (task.changed) meta.push(task.changed + label(' 文件', ' files'))
  if (task.model) meta.push(task.model)
  if (task.effort) meta.push(label('请求档位 ', 'Effort ') + task.effort)
  if (task.sandbox && task.sandbox !== 'default') meta.push(label('沙箱', 'Sandbox ') + (task.sandbox === 'on' ? label('开', 'On') : label('关', 'Off')))
  const verify = verifyLabel(task.verify)
  const openSettings = () => {
    document.dispatchEvent(
      new CustomEvent('worker-settings-open', { detail: { runId, taskId: task.id } }),
    )
  }
  return (
    <div className="lg-task">
      <span
        className="lg-task-dot"
        style={{ background: PHASE_DOT[task.phase || ''] || PHASE_DOT.resting }}
        aria-hidden="true"
      />
      <div className="lg-task-main">
        <div className="lg-tline">
          <span className="lg-pill">{label(task.phaseLabel || task.phase || '', states[task.state || ''] || task.phase || '')}</span>
          <b>{task.id}</b>
          {task.title ? <span className="lg-ttitle">{task.title}</span> : null}
        </div>
        {task.now ? <div className="lg-tnow">{task.now}</div> : null}
        {task.lastText ? <div className="lg-tlast">{task.lastText}</div> : null}
        {task.error ? <div className="lg-terr">{task.error}</div> : null}
      </div>
      <div className="lg-task-meta">
        <span>
          {meta.join(' · ')}
          {verify ? ' ' + verify : ''}
          {task.outOfScope ? ' · ' + task.outOfScope + label(' 越界文件', ' out of scope') : ''}
        </span>
        {task.nextSettings ? (
          <span className="lg-next">{label('下次启动：', 'Next start · ')}{task.nextSettings.model} · {task.nextSettings.effort}{task.nextSettings.sandbox ? label(' · 沙箱', ' · Sandbox ') + (task.nextSettings.sandbox === 'on' ? label('开', 'On') : task.nextSettings.sandbox === 'off' ? label('关', 'Off') : label('跟随默认', 'Default')) : ''}</span>
        ) : null}
        <GlassButton
          size="sm"
          tint={0.3}
          aria-label={task.id + label(' 更换模型和档位', ' Model & effort')}
          onClick={openSettings}
        >
          {label('更换模型和档位', 'Model & effort')}
        </GlassButton>
      </div>
    </div>
  )
}

export function GlassRuns() {
  usePanelLocale()
  const [snap, setSnap] = useState<PanelSnapshotData | null>(null)
  const pausedRef = useRef(false)

  useEffect(() => {
    const onSnapshot = (event: Event) => {
      if (pausedRef.current) return
      const detail = (event as CustomEvent<PanelSnapshotData>).detail
      if (!detail || typeof detail !== 'object') return
      setSnap(detail)
    }
    const onDialogState = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail
      pausedRef.current = Boolean(detail?.open)
    }
    document.addEventListener('worker-panel-snapshot', onSnapshot)
    document.addEventListener('worker-settings-dialog-state', onDialogState)
    return () => {
      document.removeEventListener('worker-panel-snapshot', onSnapshot)
      document.removeEventListener('worker-settings-dialog-state', onDialogState)
    }
  }, [])

  useEffect(() => {
    if (snap) document.body.classList.add('glass-runs-ready')
  }, [snap])

  if (!snap) return null
  const runs = snap.runs || []
  if (runs.length === 0) {
    return (
      <GlassCard tint={0.62} blur={2.5} className="lg-run lg-empty">
        <div className="lg-empty-title">{label('还没有工人开工', 'No active workers')}</div>
        <div>{label('调度方发出 dispatch 后，这里会立刻出现工人们的工作与休息情况。', 'Dispatch a task to see worker activity.')}</div>
      </GlassCard>
    )
  }
  return (
    <>
      {runs.map((run) => (
        <GlassCard
          key={run.id}
          tint={0.62}
          blur={2.5}
          optics={{ refraction: 1.25, bendDepth: 0.8, saturation: 1.5 }}
          className="lg-run"
        >
          <div className="lg-run-head">
            <span className="lg-run-id">{run.id}</span>
            <span className="lg-tag">{run.engineLabel || ''}{label(' 工人', ' workers')}</span>
            <span className="lg-repo">{repoBase(run.repo)}</span>
            {run.landed ? <span className="lg-tag lg-tag-ok">{label('已落地', 'Applied')}</span> : null}
            <span className="lg-rhs">
              {label('墙钟 ', 'Wall time ')}{fmtMs(run.wallMs)}{label(' · 工人合计 ', ' · Workers ')}{fmtMs(run.workerMs)}
              {run.ratio ? ' · ' + run.ratio.toFixed(1) + label('x 并行', 'x parallel') : ''}
            </span>
          </div>
          {(run.tasks || []).map((task) => (
            <TaskRow key={task.id} runId={run.id} task={task} />
          ))}
        </GlassCard>
      ))}
    </>
  )
}
