'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import { Progress } from '@/components/ui/progress'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from '@/components/ui/dialog'
import { RiTimerLine, RiHistoryLine, RiBarChartLine, RiSettings3Line } from 'react-icons/ri'
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip } from 'recharts'
import {
  format,
  isToday,
  isYesterday,
  startOfWeek,
  eachDayOfInterval,
  endOfWeek,
  isSameDay,
  subDays,
} from 'date-fns'

// --- Types ---
interface PomodoroSession {
  id: string
  taskLabel: string
  startTime: string
  endTime: string
  duration: number
  type: 'focus'
}

interface PomodoroSettings {
  focusDuration: number
  shortBreakDuration: number
  longBreakDuration: number
  longBreakInterval: number
  soundEnabled: boolean
  notificationsEnabled: boolean
}

type TimerMode = 'focus' | 'shortBreak' | 'longBreak'
type TabId = 'timer' | 'history' | 'statistics' | 'settings'

const DEFAULT_SETTINGS: PomodoroSettings = {
  focusDuration: 25,
  shortBreakDuration: 5,
  longBreakDuration: 15,
  longBreakInterval: 4,
  soundEnabled: true,
  notificationsEnabled: true,
}

const STORAGE_SESSIONS_KEY = 'pomodoro-sessions'
const STORAGE_SETTINGS_KEY = 'pomodoro-settings'

// --- Helpers ---
function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function loadSessions(): PomodoroSession[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(STORAGE_SESSIONS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveSessions(sessions: PomodoroSession[]) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(STORAGE_SESSIONS_KEY, JSON.stringify(sessions))
  } catch {
    // ignore
  }
}

function loadSettings(): PomodoroSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const parsed = JSON.parse(raw)
    return { ...DEFAULT_SETTINGS, ...parsed }
  } catch {
    return DEFAULT_SETTINGS
  }
}

function saveSettings(settings: PomodoroSettings) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // ignore
  }
}

function formatTime(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

function playChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const audioCtx = new AudioCtx()
    const oscillator = audioCtx.createOscillator()
    const gainNode = audioCtx.createGain()
    oscillator.connect(gainNode)
    gainNode.connect(audioCtx.destination)
    oscillator.frequency.value = 800
    oscillator.type = 'sine'
    gainNode.gain.setValueAtTime(0.3, audioCtx.currentTime)
    gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 1)
    oscillator.start(audioCtx.currentTime)
    oscillator.stop(audioCtx.currentTime + 1)
  } catch {
    // ignore audio errors
  }
}

function sendNotification(title: string, body: string) {
  if (typeof window === 'undefined') return
  if (!('Notification' in window)) return
  if (Notification.permission === 'granted') {
    new Notification(title, { body })
  }
}

function requestNotificationPermission() {
  if (typeof window === 'undefined') return
  if (!('Notification' in window)) return
  if (Notification.permission === 'default') {
    Notification.requestPermission()
  }
}

function getModeLabel(mode: TimerMode): string {
  if (mode === 'focus') return 'Focus'
  if (mode === 'shortBreak') return 'Short Break'
  return 'Long Break'
}

function getModeDuration(mode: TimerMode, settings: PomodoroSettings): number {
  if (mode === 'focus') return settings.focusDuration
  if (mode === 'shortBreak') return settings.shortBreakDuration
  return settings.longBreakDuration
}

// --- SVG Progress Ring ---
function ProgressRing({ progress, mode }: { progress: number; mode: TimerMode }) {
  const radius = 90
  const strokeWidth = 6
  const circumference = 2 * Math.PI * radius
  const offset = circumference * (1 - progress)

  const progressColor = mode === 'focus' ? 'hsl(0 0% 95%)' : mode === 'shortBreak' ? 'hsl(0 0% 65%)' : 'hsl(0 0% 50%)'

  return (
    <svg width="220" height="220" viewBox="0 0 200 200" className="block">
      <circle
        cx="100"
        cy="100"
        r={radius}
        fill="none"
        stroke="hsl(0 0% 15%)"
        strokeWidth={strokeWidth}
      />
      <circle
        cx="100"
        cy="100"
        r={radius}
        fill="none"
        stroke={progressColor}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform="rotate(-90 100 100)"
        style={{ transition: 'stroke-dashoffset 0.5s linear' }}
      />
    </svg>
  )
}

// --- Number Stepper ---
function NumberStepper({
  value,
  onChange,
  min,
  max,
  label,
}: {
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  label: string
}) {
  return (
    <div className="flex items-center justify-between py-3">
      <Label className="text-sm font-medium tracking-wide text-foreground">{label}</Label>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8 rounded-sm"
          onClick={() => onChange(Math.max(min, value - 1))}
          disabled={value <= min}
        >
          <span className="text-lg leading-none">-</span>
        </Button>
        <span className="w-10 text-center text-sm font-medium tabular-nums text-foreground">{value}</span>
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8 rounded-sm"
          onClick={() => onChange(Math.min(max, value + 1))}
          disabled={value >= max}
        >
          <span className="text-lg leading-none">+</span>
        </Button>
      </div>
    </div>
  )
}

// --- Tab: Timer ---
function TimerTab({
  sessions,
  setSessions,
  settings,
}: {
  sessions: PomodoroSession[]
  setSessions: React.Dispatch<React.SetStateAction<PomodoroSession[]>>
  settings: PomodoroSettings
}) {
  const [taskLabel, setTaskLabel] = useState('')
  const [mode, setMode] = useState<TimerMode>('focus')
  const [sessionNumber, setSessionNumber] = useState(1)
  const [isRunning, setIsRunning] = useState(false)
  const [isPaused, setIsPaused] = useState(false)
  const [totalSeconds, setTotalSeconds] = useState(settings.focusDuration * 60)
  const [remainingSeconds, setRemainingSeconds] = useState(settings.focusDuration * 60)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const startTimeRef = useRef<string>('')
  const settingsRef = useRef(settings)
  const modeRef = useRef(mode)
  const sessionNumberRef = useRef(sessionNumber)
  const taskLabelRef = useRef(taskLabel)
  const sessionsRef = useRef(sessions)

  // Keep refs in sync
  useEffect(() => { settingsRef.current = settings }, [settings])
  useEffect(() => { modeRef.current = mode }, [mode])
  useEffect(() => { sessionNumberRef.current = sessionNumber }, [sessionNumber])
  useEffect(() => { taskLabelRef.current = taskLabel }, [taskLabel])
  useEffect(() => { sessionsRef.current = sessions }, [sessions])

  // Sync total seconds when settings change and timer is not running
  useEffect(() => {
    if (!isRunning && !isPaused) {
      const newTotal = getModeDuration(mode, settings) * 60
      setTotalSeconds(newTotal)
      setRemainingSeconds(newTotal)
    }
  }, [settings, mode, isRunning, isPaused])

  const clearTimer = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }, [])

  const handleComplete = useCallback(() => {
    clearTimer()
    setIsRunning(false)
    setIsPaused(false)

    const currentSettings = settingsRef.current
    const currentMode = modeRef.current
    const currentSessionNumber = sessionNumberRef.current
    const currentTaskLabel = taskLabelRef.current

    if (currentSettings.soundEnabled) {
      playChime()
    }

    if (currentMode === 'focus') {
      // Save session
      const newSession: PomodoroSession = {
        id: generateId(),
        taskLabel: currentTaskLabel || 'Untitled',
        startTime: startTimeRef.current || new Date().toISOString(),
        endTime: new Date().toISOString(),
        duration: currentSettings.focusDuration,
        type: 'focus',
      }
      const updated = [newSession, ...sessionsRef.current]
      setSessions(updated)
      saveSessions(updated)

      if (currentSettings.notificationsEnabled) {
        sendNotification('Focus session complete!', `Great work on "${currentTaskLabel || 'Untitled'}"`)
      }

      // Transition to break
      if (currentSessionNumber >= currentSettings.longBreakInterval) {
        setMode('longBreak')
        setSessionNumber(1)
        const breakDur = currentSettings.longBreakDuration * 60
        setTotalSeconds(breakDur)
        setRemainingSeconds(breakDur)
      } else {
        setMode('shortBreak')
        setSessionNumber(currentSessionNumber + 1)
        const breakDur = currentSettings.shortBreakDuration * 60
        setTotalSeconds(breakDur)
        setRemainingSeconds(breakDur)
      }
    } else {
      // Break complete, back to focus
      if (currentSettings.notificationsEnabled) {
        sendNotification('Break is over!', 'Time to focus again.')
      }
      setMode('focus')
      const focusDur = currentSettings.focusDuration * 60
      setTotalSeconds(focusDur)
      setRemainingSeconds(focusDur)
    }
  }, [clearTimer, setSessions])

  // Tick
  useEffect(() => {
    if (isRunning && !isPaused) {
      intervalRef.current = setInterval(() => {
        setRemainingSeconds((prev) => {
          if (prev <= 1) {
            handleComplete()
            return 0
          }
          return prev - 1
        })
      }, 1000)
    }
    return () => clearTimer()
  }, [isRunning, isPaused, handleComplete, clearTimer])

  const handleStart = () => {
    if (settings.notificationsEnabled) {
      requestNotificationPermission()
    }
    startTimeRef.current = new Date().toISOString()
    setIsRunning(true)
    setIsPaused(false)
  }

  const handlePause = () => {
    setIsPaused(true)
    clearTimer()
  }

  const handleResume = () => {
    setIsPaused(false)
  }

  const handleReset = () => {
    clearTimer()
    setIsRunning(false)
    setIsPaused(false)
    const dur = getModeDuration(mode, settings) * 60
    setTotalSeconds(dur)
    setRemainingSeconds(dur)
  }

  const progress = totalSeconds > 0 ? (totalSeconds - remainingSeconds) / totalSeconds : 0

  return (
    <div className="flex flex-col items-center gap-6 px-4 pt-6 pb-28 max-w-lg mx-auto">
      {/* Task input */}
      <Input
        placeholder="What are you working on?"
        value={taskLabel}
        onChange={(e) => setTaskLabel(e.target.value)}
        className="text-center tracking-wide rounded-sm border-border bg-card text-foreground placeholder:text-muted-foreground"
        disabled={isRunning}
      />

      {/* Session indicator */}
      <div className="flex items-center gap-3">
        <span className="text-sm text-muted-foreground tracking-wide">
          Session {mode === 'focus' ? sessionNumber : Math.max(1, sessionNumber - 1)} of {settings.longBreakInterval}
        </span>
        <Badge variant={mode === 'focus' ? 'default' : 'secondary'} className="rounded-sm tracking-wide text-xs">
          {getModeLabel(mode)}
        </Badge>
      </div>

      {/* Progress Ring */}
      <div className="relative flex items-center justify-center">
        <ProgressRing progress={progress} mode={mode} />
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-5xl font-semibold tabular-nums tracking-wide text-foreground">
            {formatTime(remainingSeconds)}
          </span>
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-3">
        {!isRunning ? (
          <Button onClick={handleStart} className="px-8 rounded-sm tracking-wide font-medium">
            Start Focus
          </Button>
        ) : isPaused ? (
          <Button onClick={handleResume} className="px-8 rounded-sm tracking-wide font-medium">
            Resume
          </Button>
        ) : (
          <Button onClick={handlePause} variant="secondary" className="px-8 rounded-sm tracking-wide font-medium">
            Pause
          </Button>
        )}
        {(isRunning || isPaused) && (
          <Button onClick={handleReset} variant="outline" className="rounded-sm tracking-wide font-medium">
            Reset
          </Button>
        )}
      </div>

      {/* Tip text */}
      {!isRunning && !isPaused && (
        <p className="text-xs text-muted-foreground tracking-wide text-center leading-relaxed max-w-xs">
          Focus for {settings.focusDuration} minutes, then take a break. After {settings.longBreakInterval} sessions, enjoy a longer rest.
        </p>
      )}
    </div>
  )
}

// --- Tab: History ---
function HistoryTab({ sessions }: { sessions: PomodoroSession[] }) {
  const safeSessions = Array.isArray(sessions) ? sessions : []

  // Group sessions by date
  const grouped: { label: string; dateKey: string; items: PomodoroSession[] }[] = []

  if (safeSessions.length > 0) {
    const dateMap = new Map<string, PomodoroSession[]>()
    const dateOrder: string[] = []
    for (const s of safeSessions) {
      const d = new Date(s.startTime)
      const key = format(d, 'yyyy-MM-dd')
      if (!dateMap.has(key)) {
        dateMap.set(key, [])
        dateOrder.push(key)
      }
      dateMap.get(key)!.push(s)
    }

    for (const key of dateOrder) {
      const items = dateMap.get(key) || []
      const d = new Date(key + 'T00:00:00')
      let label = format(d, 'EEEE, MMMM d')
      if (isToday(d)) label = 'Today'
      else if (isYesterday(d)) label = 'Yesterday'
      grouped.push({ label, dateKey: key, items })
    }
  }

  // Today summary
  const todaySessions = safeSessions.filter((s) => isToday(new Date(s.startTime)))
  const todayCount = todaySessions.length
  const todayMinutes = todaySessions.reduce((acc, s) => acc + (s.duration || 0), 0)
  const todayHours = Math.floor(todayMinutes / 60)
  const todayRemainingMins = todayMinutes % 60

  return (
    <div className="flex flex-col gap-4 px-4 pt-6 pb-28 max-w-2xl mx-auto">
      {/* Today's Summary */}
      <Card className="border border-border rounded-sm">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold tracking-wide">Today</CardTitle>
        </CardHeader>
        <CardContent>
          {todayCount > 0 ? (
            <p className="text-sm text-muted-foreground tracking-wide">
              {todayCount} Pomodoro{todayCount !== 1 ? 's' : ''} &mdash;{' '}
              {todayHours > 0 ? `${todayHours}h ` : ''}{todayRemainingMins}m focused
            </p>
          ) : (
            <p className="text-sm text-muted-foreground tracking-wide">No sessions yet today.</p>
          )}
        </CardContent>
      </Card>

      {/* Sessions grouped by date */}
      {grouped.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 gap-3">
          <RiTimerLine className="w-10 h-10 text-muted-foreground" />
          <p className="text-sm text-muted-foreground tracking-wide">No sessions yet. Start your first Pomodoro!</p>
        </div>
      ) : (
        grouped.map((group) => (
          <div key={group.dateKey}>
            <h3 className="text-xs font-medium text-muted-foreground tracking-wide uppercase mb-2 mt-2">
              {group.label}
            </h3>
            <div className="flex flex-col gap-2">
              {group.items.map((session) => (
                <Card key={session.id} className="border border-border rounded-sm">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-sm font-medium tracking-wide text-foreground">
                        {session.taskLabel || 'Untitled'}
                      </span>
                      <span className="text-xs text-muted-foreground tracking-wide">
                        {format(new Date(session.startTime), 'h:mm a')}
                      </span>
                    </div>
                    <Badge variant="secondary" className="rounded-sm text-xs tracking-wide">
                      {session.duration}m
                    </Badge>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  )
}

// --- Tab: Statistics ---
function StatisticsTab({ sessions }: { sessions: PomodoroSession[] }) {
  const safeSessions = Array.isArray(sessions) ? sessions : []

  // This week's data
  const now = new Date()
  const weekStart = startOfWeek(now, { weekStartsOn: 1 })
  const weekEnd = endOfWeek(now, { weekStartsOn: 1 })
  const daysOfWeek = eachDayOfInterval({ start: weekStart, end: weekEnd })

  const thisWeekSessions = safeSessions.filter((s) => {
    const d = new Date(s.startTime)
    return d >= weekStart && d <= weekEnd
  })

  const weekCount = thisWeekSessions.length

  // Daily data for chart
  const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const weekData = daysOfWeek.map((day, i) => ({
    day: dayLabels[i],
    count: safeSessions.filter((s) => isSameDay(new Date(s.startTime), day)).length,
  }))

  // Daily average (last 7 days)
  const last7Days = Array.from({ length: 7 }, (_, i) => subDays(now, i))
  const last7Count = safeSessions.filter((s) => {
    const d = new Date(s.startTime)
    return last7Days.some((day) => isSameDay(d, day))
  }).length
  const dailyAvg = (last7Count / 7).toFixed(1)

  // Best streak: consecutive days with at least 1 pomodoro
  const computeStreak = (): number => {
    if (safeSessions.length === 0) return 0
    const sessionDates = new Set(
      safeSessions.map((s) => format(new Date(s.startTime), 'yyyy-MM-dd'))
    )
    const sortedDates = Array.from(sessionDates).sort().reverse()
    if (sortedDates.length === 0) return 0
    let maxStreak = 1
    let currentStreak = 1
    for (let i = 1; i < sortedDates.length; i++) {
      const prev = new Date(sortedDates[i - 1] + 'T00:00:00')
      const curr = new Date(sortedDates[i] + 'T00:00:00')
      const diffDays = Math.round((prev.getTime() - curr.getTime()) / (1000 * 60 * 60 * 24))
      if (diffDays === 1) {
        currentStreak++
        maxStreak = Math.max(maxStreak, currentStreak)
      } else {
        currentStreak = 1
      }
    }
    return maxStreak
  }
  const bestStreak = computeStreak()

  // Top tasks by total focus time
  const taskTimeMap = new Map<string, number>()
  for (const s of safeSessions) {
    const label = s.taskLabel || 'Untitled'
    taskTimeMap.set(label, (taskTimeMap.get(label) || 0) + (s.duration || 0))
  }
  const topTasks = Array.from(taskTimeMap.entries())
    .map(([name, minutes]) => ({ name, minutes }))
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 5)
  const maxTaskMinutes = topTasks.length > 0 ? topTasks[0].minutes : 1

  return (
    <div className="flex flex-col gap-4 px-4 pt-6 pb-28 max-w-2xl mx-auto">
      {/* Metric cards */}
      <div className="grid grid-cols-3 gap-3">
        <Card className="border border-border rounded-sm">
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-semibold tabular-nums text-foreground">{weekCount}</p>
            <p className="text-xs text-muted-foreground tracking-wide mt-1">This Week</p>
          </CardContent>
        </Card>
        <Card className="border border-border rounded-sm">
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-semibold tabular-nums text-foreground">{dailyAvg}</p>
            <p className="text-xs text-muted-foreground tracking-wide mt-1">Daily Avg</p>
          </CardContent>
        </Card>
        <Card className="border border-border rounded-sm">
          <CardContent className="p-4 text-center">
            <p className="text-2xl font-semibold tabular-nums text-foreground">{bestStreak}</p>
            <p className="text-xs text-muted-foreground tracking-wide mt-1">Best Streak</p>
          </CardContent>
        </Card>
      </div>

      {/* Weekly Bar Chart */}
      <Card className="border border-border rounded-sm">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold tracking-wide">This Week</CardTitle>
        </CardHeader>
        <CardContent>
          {safeSessions.length === 0 ? (
            <p className="text-sm text-muted-foreground tracking-wide py-8 text-center">
              Complete some sessions to see your chart.
            </p>
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={weekData}>
                <XAxis dataKey="day" stroke="hsl(0 0% 60%)" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="hsl(0 0% 60%)" fontSize={12} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ backgroundColor: 'hsl(0 0% 9%)', border: '1px solid hsl(0 0% 15%)', borderRadius: '0.125rem', color: 'hsl(0 0% 95%)' }} />
                <Bar dataKey="count" fill="hsl(0 0% 80%)" radius={[1, 1, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Top Tasks */}
      <Card className="border border-border rounded-sm">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold tracking-wide">Top Tasks</CardTitle>
        </CardHeader>
        <CardContent>
          {topTasks.length === 0 ? (
            <p className="text-sm text-muted-foreground tracking-wide py-4 text-center">
              No tasks recorded yet.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {topTasks.map((task, i) => (
                <div key={i} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium tracking-wide text-foreground truncate max-w-[200px]">
                      {task.name}
                    </span>
                    <span className="text-xs text-muted-foreground tracking-wide tabular-nums">
                      {Math.floor(task.minutes / 60) > 0 ? `${Math.floor(task.minutes / 60)}h ` : ''}{task.minutes % 60}m
                    </span>
                  </div>
                  <Progress value={maxTaskMinutes > 0 ? (task.minutes / maxTaskMinutes) * 100 : 0} className="h-1.5 rounded-sm" />
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// --- Tab: Settings ---
function SettingsTab({
  settings,
  setSettings,
  onClearData,
}: {
  settings: PomodoroSettings
  setSettings: React.Dispatch<React.SetStateAction<PomodoroSettings>>
  onClearData: () => void
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)

  const updateSetting = <K extends keyof PomodoroSettings>(key: K, value: PomodoroSettings[K]) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: value }
      saveSettings(next)
      return next
    })
  }

  return (
    <div className="flex flex-col gap-4 px-4 pt-6 pb-28 max-w-lg mx-auto">
      {/* Timer Durations */}
      <Card className="border border-border rounded-sm">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold tracking-wide">Timer Durations</CardTitle>
          <CardDescription className="text-xs tracking-wide">Configure session lengths in minutes.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col">
          <NumberStepper
            label="Focus Duration"
            value={settings.focusDuration}
            onChange={(v) => updateSetting('focusDuration', v)}
            min={1}
            max={60}
          />
          <Separator />
          <NumberStepper
            label="Short Break"
            value={settings.shortBreakDuration}
            onChange={(v) => updateSetting('shortBreakDuration', v)}
            min={1}
            max={30}
          />
          <Separator />
          <NumberStepper
            label="Long Break"
            value={settings.longBreakDuration}
            onChange={(v) => updateSetting('longBreakDuration', v)}
            min={1}
            max={60}
          />
          <Separator />
          <NumberStepper
            label="Long Break After"
            value={settings.longBreakInterval}
            onChange={(v) => updateSetting('longBreakInterval', v)}
            min={2}
            max={10}
          />
        </CardContent>
      </Card>

      {/* Toggles */}
      <Card className="border border-border rounded-sm">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold tracking-wide">Preferences</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <Label className="text-sm tracking-wide">Completion Sound</Label>
            <Switch
              checked={settings.soundEnabled}
              onCheckedChange={(v) => updateSetting('soundEnabled', v)}
            />
          </div>
          <Separator />
          <div className="flex items-center justify-between">
            <Label className="text-sm tracking-wide">Browser Notifications</Label>
            <Switch
              checked={settings.notificationsEnabled}
              onCheckedChange={(v) => {
                updateSetting('notificationsEnabled', v)
                if (v) requestNotificationPermission()
              }}
            />
          </div>
        </CardContent>
      </Card>

      {/* Danger Zone */}
      <Card className="border border-border rounded-sm">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold tracking-wide">Data</CardTitle>
        </CardHeader>
        <CardContent>
          <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <DialogTrigger asChild>
              <Button variant="destructive" className="w-full rounded-sm tracking-wide font-medium">
                Reset All Data
              </Button>
            </DialogTrigger>
            <DialogContent className="rounded-sm">
              <DialogHeader>
                <DialogTitle className="tracking-wide">Reset All Data</DialogTitle>
                <DialogDescription className="tracking-wide">
                  This will permanently delete all your session history. This action cannot be undone.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="gap-2">
                <Button variant="outline" className="rounded-sm tracking-wide" onClick={() => setConfirmOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  className="rounded-sm tracking-wide"
                  onClick={() => {
                    onClearData()
                    setConfirmOpen(false)
                  }}
                >
                  Delete Everything
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </CardContent>
      </Card>
    </div>
  )
}

// --- Error Boundary ---
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: '' }
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
          <div className="text-center p-8 max-w-md">
            <h2 className="text-xl font-semibold mb-2">Something went wrong</h2>
            <p className="text-muted-foreground mb-4 text-sm">{this.state.error}</p>
            <button
              onClick={() => this.setState({ hasError: false, error: '' })}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm"
            >
              Try again
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// --- Main Page ---
export default function Page() {
  const [activeTab, setActiveTab] = useState<TabId>('timer')
  const [sessions, setSessions] = useState<PomodoroSession[]>([])
  const [settings, setSettings] = useState<PomodoroSettings>(DEFAULT_SETTINGS)
  const [hydrated, setHydrated] = useState(false)

  // Hydrate from localStorage
  useEffect(() => {
    setSessions(loadSessions())
    setSettings(loadSettings())
    setHydrated(true)
  }, [])

  const handleClearData = () => {
    setSessions([])
    saveSessions([])
  }

  const tabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: 'timer', label: 'Timer', icon: <RiTimerLine className="w-5 h-5" /> },
    { id: 'history', label: 'History', icon: <RiHistoryLine className="w-5 h-5" /> },
    { id: 'statistics', label: 'Stats', icon: <RiBarChartLine className="w-5 h-5" /> },
    { id: 'settings', label: 'Settings', icon: <RiSettings3Line className="w-5 h-5" /> },
  ]

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-pulse text-muted-foreground text-sm tracking-wide">Loading...</div>
      </div>
    )
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-background text-foreground">
        {/* Header */}
        <header className="flex items-center px-4 py-3 border-b border-border">
          <h1 className="text-sm font-medium tracking-wide text-muted-foreground">Pomodoro Focus</h1>
        </header>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto">
          {activeTab === 'timer' && (
            <TimerTab sessions={sessions} setSessions={setSessions} settings={settings} />
          )}
          {activeTab === 'history' && <HistoryTab sessions={sessions} />}
          {activeTab === 'statistics' && <StatisticsTab sessions={sessions} />}
          {activeTab === 'settings' && (
            <SettingsTab settings={settings} setSettings={setSettings} onClearData={handleClearData} />
          )}
        </main>

        {/* Bottom Tab Navigation */}
        <nav className="fixed bottom-0 left-0 right-0 bg-card border-t border-border z-50">
          <div className="flex items-center justify-around max-w-lg mx-auto">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center gap-1 py-3 px-4 transition-colors ${activeTab === tab.id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground/70'}`}
              >
                {tab.icon}
                <span className="text-[10px] font-medium tracking-wide">{tab.label}</span>
              </button>
            ))}
          </div>
        </nav>
      </div>
    </ErrorBoundary>
  )
}
