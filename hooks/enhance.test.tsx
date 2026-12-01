import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: 'prompt-enhancer',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 4,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 4 },
    view: {},
  },
} as const

const box = (on: any, initial: string, isSpawnAllowed = false) => {
  const seen = {
    draft: initial,
    submitted: [] as string[],
    toasts: [] as string[],
    asked: [] as string[],
    tasks: [] as string[],
    spawns: 0,
    clock: mock.clock(on),
  }
  on('prompt.read', () => ({ value: { text: seen.draft, cursor: seen.draft.length } }))
  on('prompt.fill', (_: unknown, e: { text: string }) => {
    seen.draft = e.text
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('prompt.submit', (_: unknown, e: { text: string }) => {
    seen.submitted.push(e.text)
    return { text: e.text }
  })
  on('ui.toast', (_: unknown, e: { text: string }) => {
    seen.toasts.push(e.text)
    return { value: {} }
  })
  on('session.usage', () => ({ value: { context: {} } }))
  on('ui.log', () => ({ value: undefined }))
  on('agent.spawn', (_: unknown, e: { prompt: string }) => {
    seen.spawns += 1
    seen.tasks.push(e.prompt)
    return isSpawnAllowed ? { model: 'haiku' } : { deny: 'no agents in tests' }
  })
  on('agent.report', (_: unknown, e: { text: string }) => ({ text: e.text }))
  on('tool.call', { tool: 'AskUserQuestion' }, (_: unknown, e: { questions: { question: string }[] }) => {
    const question = e.questions[0]?.question ?? ''
    seen.asked.push(question)
    return { result: { questions: e.questions, answers: { [question]: 'Sales' } } }
  })

  return seen
}

const report = (text: string) => ({
  agentId: 'a1',
  subagentType: 'prompt-enhancer:enhancer',
  provider: { plugin: 'prompt-enhancer', tier: 'user' as const },
  status: 'completed' as const,
  text,
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: the agent's prompt replaces the draft and Send appears`, async ($, on) => {
    const seen = box(on, 'fix the report', true)
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'enhance' })
    await seen.clock.advance(1)
    expect(seen.spawns).toBe(1)

    const delivered = await $.agent.report(report('{"prompt":"Fix src/report.py"}'))
    await seen.clock.advance(1)

    expect(delivered.consumed).toBeDefined()
    expect(seen.draft).toBe('Fix src/report.py')
    expect(await ui.find({ type: 'Button', key: 'send' })).toBeDefined()
    await ui.unmount()
  })

  test(`${surface}: the agent's questions are asked, then it runs again with the answers`, async ($, on) => {
    const seen = box(on, 'fix the report', true)
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'enhance' })
    await seen.clock.advance(1)

    await $.agent.report(
      report('{"questions":[{"question":"Which report?","options":["Sales","Inventory"]}]}'),
    )
    await seen.clock.advance(1)
    expect(seen.asked).toEqual(['Which report?'])
    expect(seen.spawns).toBe(2)
    expect(seen.tasks[1]).toContain('A: Sales')
    expect(seen.draft).toBe('fix the report')

    await $.agent.report(report('{"prompt":"Fix the sales report"}'))
    await seen.clock.advance(1)
    expect(seen.draft).toBe('Fix the sales report')
    await ui.unmount()
  })

  test(`${surface}: Enhance on an empty draft spawns nothing`, async ($, on) => {
    const seen = box(on, '   ')
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'enhance' })
    await seen.clock.advance(1)

    expect(seen.spawns).toBe(0)
    expect(seen.toasts).toEqual(['Type a prompt first.'])
    await ui.unmount()
  })

  test(`${surface}: a failed spawn keeps the draft and shows no Send`, async ($, on) => {
    const seen = box(on, 'fix the report')
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'enhance' })
    await seen.clock.advance(1)

    expect(seen.spawns).toBe(1)
    expect(seen.draft).toBe('fix the report')
    expect(await ui.find({ type: 'Button', key: 'send' })).toBeUndefined()
    await ui.unmount()
  })

  test(`${surface}: Send submits the enhanced draft and clears the box`, async ($, on) => {
    const seen = box(on, 'Fix src/report.py and run the report tests')
    let isSeeded = false
    on('state.get', ($, e, next) => {
      if (isSeeded) return next(e)
      isSeeded = true
      return { value: { value: 'ready', version: 1 } }
    })
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'send' })

    expect(seen.submitted).toEqual(['Fix src/report.py and run the report tests'])
    expect(seen.draft).toBe('')
    await ui.unmount()
  })
}
