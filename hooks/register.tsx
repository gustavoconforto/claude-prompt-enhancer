import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Phase } from '../types'

const PLUGIN = 'prompt-enhancer'
const AGENT = 'enhancer'
const MAX_QUESTIONS = 3

const phase = atom({ plugin: 'prompt-enhancer', key: 'phase' } as const, 'idle' as Phase)

const AGENT_PROMPT = `You turn a developer's vague request into a precise prompt for a coding agent working in this repository.

Use the project instructions (CLAUDE.md) you were given, the skills list in the task, and the repository itself. Read, Grep and Glob to find the real files, functions, tests and commands the request touches. Never edit anything.

The enhanced prompt must:
- State the goal in one sentence, then the concrete scope: files, functions, modules, data contracts involved.
- Name the project rules and conventions that apply (from CLAUDE.md) and the verification to run (tests, lint).
- Name any installed skill or agent that fits the task, by its exact name.
- Stay in the language the developer wrote in. Never invent requirements the developer did not imply; mark assumptions as assumptions.
- Be plain text the developer can read and edit, no preamble.

Your final message is exactly one JSON object and nothing else:
- {"questions":[{"question":"...?","options":["...","..."]}]} when the intent is too ambiguous to write a confident prompt: 1-${MAX_QUESTIONS} questions, each with 2-4 short options.
- {"prompt":"..."} otherwise.`

type Reply = { prompt?: string; questions?: { question: string; options?: string[] }[] }

const parseReply = (answer: string): Reply => {
  const start = answer.indexOf('{')
  const end = answer.lastIndexOf('}')
  if (start < 0 || end <= start) return { prompt: answer.trim() }
  try {
    return JSON.parse(answer.slice(start, end + 1)) as Reply
  } catch {
    return { prompt: answer.trim() }
  }
}

let agentType = `${PLUGIN}:${AGENT}`
let job: { task: string; round: 1 | 2 } | undefined

const finish = async ($: EngineInterface, line: string) => {
  job = undefined
  await update($, phase, () => 'idle')
  $.ui.log(line)
}

const spawnEnhancer = async ($: EngineInterface, task: string, round: 1 | 2) => {
  job = { task, round }
  const spawned = await $.agent.spawn({
    subagentType: agentType,
    description: 'Enhance prompt',
    prompt: task,
    model: 'haiku',
  })
  if (spawned.deny) await finish($, `Could not start the Haiku agent: ${spawned.deny}`)
}

const handleReply = async ($: EngineInterface, text: string) => {
  const current = job
  if (!current) return
  const reply = parseReply(text)

  if (reply.questions?.length && current.round === 1) {
    const answers: string[] = []
    for (const q of reply.questions.slice(0, MAX_QUESTIONS)) {
      const options = (q.options ?? []).slice(0, 4)
      const answer = await $.ui.ask(q.question, options.length >= 2 ? options : undefined)
      answers.push(`Q: ${q.question}\nA: ${answer}`)
    }
    const followUp = `${current.task}\n\nThe developer answered your questions:\n${answers.join('\n')}\n\nNow reply with {"prompt":"..."} only; ask nothing more.`
    await spawnEnhancer($, followUp, 2)
    return
  }

  if (!reply.prompt) {
    await finish($, 'The agent returned no prompt; your draft is unchanged.')
    return
  }
  const filled = await $.prompt.fill({ text: reply.prompt })
  job = undefined
  await update($, phase, () => (filled.isFilled ? 'ready' : 'idle'))
  $.ui.log(
    filled.isFilled
      ? `Enhanced prompt (${reply.prompt.length} chars) is in the box. Press Send.`
      : `The prompt box refused the enhanced prompt (${filled.refusal ?? 'a hook kept it out'}).`,
  )
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await update($, phase, () => 'idle')
    const { agent } = await $.agent.register({
      name: AGENT,
      description: 'Rewrites a vague prompt into a specific one for this repository',
      prompt: AGENT_PROMPT,
      model: 'haiku',
      tools: ['Read', 'Grep', 'Glob'],
      maxTurns: 15,
    })
    agentType = agent

    return started
  })

  on('agent.offer', { agent: 'prompt-enhancer:enhancer' }, () => ({ isOffered: false }))

  on('agent.report', { subagentType: 'prompt-enhancer:enhancer' }, async ($, e, next) => {
    const text = (await next(e)).text ?? e.text
    if (job) {
      $.ui.log(`Haiku answered (round ${job.round}).`, { to: 'debug' })
      $.clock.after(0, () =>
        void (e.status === 'completed'
          ? handleReply($, text)
          : finish($, `The Haiku agent ${e.status}; your draft is unchanged.`)
        ).catch(error => finish($, `Enhance failed: ${String(error)}`)),
      )
    }

    return { consumed: 'prompt-enhancer wrote it to the prompt box' }
  })

  on('prompt.submit', async ($, e, next) => {
    if ((await read($, phase)) === 'ready') await update($, phase, () => 'idle')

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const current = await read($, phase)

    const enhance = async () => {
      const { text: draft } = await $.prompt.read()
      if (!draft.trim()) {
        $.ui.toast('Type a prompt first.')
        return
      }
      await update($, phase, () => 'working')
      const usage = await $.session.usage({ breakdown: 'summary' })
      const skills = (usage.context.breakdown?.skills?.skillFrontmatter ?? []).map(s => s.name)
      await spawnEnhancer($, `Installed skills: ${skills.join(', ')}\n\nDeveloper's draft:\n${draft}`, 1)
    }

    const send = async () => {
      const { text } = await $.prompt.read()
      if (!text.trim()) return
      await $.prompt.fill({ text: '' })
      await update($, phase, () => 'idle')
      await $.prompt.submit({ text })
    }

    if (current === 'working') {
      return (
        <Box>
          <Text dimColor>Enhancing your prompt with Haiku… </Text>
          <Button key="cancel" label="Cancel" hotkey="c" dimColor onPress={() => finish($, 'Enhance cancelled.')} />
        </Box>
      )
    }

    return (
      <Box>
        <Button
          key="enhance"
          label="Enhance"
          hotkey="e"
          onPress={() => enhance().catch(error => finish($, `Enhance failed: ${String(error)}`))}
        />
        {current === 'ready' && (
          <Button key="send" label="Send" hotkey="s" variant="primary" onPress={send} />
        )}
      </Box>
    )
  })
}
