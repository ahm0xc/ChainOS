import { describe, expect, test } from 'bun:test'

import { defaultConfigOf } from './plugins/registry.ts'
import { nextRunsOf, scheduleOf } from './schedule.ts'
import { validateGraph } from './validate.ts'

function configWith(patch: Record<string, string>) {
  return { ...defaultConfigOf('schedule_trigger'), ...patch }
}

describe('scheduleOf', () => {
  test('turns each frequency into a cron expression', () => {
    expect(scheduleOf(configWith({ frequency: 'minutes', everyMinutes: '5' })).cron).toBe(
      '*/5 * * * *',
    )
    expect(
      scheduleOf(configWith({ frequency: 'hours', everyHours: '6', minute: '30' })).cron,
    ).toBe('30 */6 * * *')
    expect(scheduleOf(configWith({ frequency: 'days', time: '7:05' })).cron).toBe('5 7 * * *')
    expect(
      scheduleOf(configWith({ frequency: 'weeks', time: '17:30', weekday: '5' })).cron,
    ).toBe('30 17 * * 5')
    expect(scheduleOf(configWith({ frequency: 'cron', cron: '  0  9 * * 1-5 ' })).cron).toBe(
      '0 9 * * 1-5',
    )
  })

  test('rejects bad input with a readable reason', () => {
    expect(() => scheduleOf(configWith({ frequency: 'days', time: '25:00' }))).toThrow(
      'HH:MM',
    )
    expect(() => scheduleOf(configWith({ frequency: 'hours', minute: '60' }))).toThrow(
      '0 to 59',
    )
    expect(() => scheduleOf(configWith({ frequency: 'cron', cron: 'every day' }))).toThrow(
      'not a valid cron expression',
    )
    expect(() => scheduleOf(configWith({ frequency: 'cron', cron: '* * * * * *' }))).toThrow(
      'not a valid cron expression',
    )
    expect(() => scheduleOf(configWith({ timezone: 'Mars/Olympus' }))).toThrow(
      'not a time zone',
    )
  })
})

describe('nextRunsOf', () => {
  test('follows the time zone across a daylight saving change', () => {
    const schedule = scheduleOf(
      configWith({ frequency: 'days', time: '09:00', timezone: 'Europe/Berlin' }),
    )
    const runs = nextRunsOf(schedule, new Date('2026-03-27T12:00:00Z'), 3)
    expect(runs.map((run) => run.toISOString())).toEqual([
      '2026-03-28T08:00:00.000Z',
      '2026-03-29T07:00:00.000Z',
      '2026-03-30T07:00:00.000Z',
    ])
  })
})

describe('validateGraph', () => {
  test('reports a schedule that cannot run', () => {
    const issues = validateGraph({
      nodes: [
        {
          id: 'a',
          type: 'schedule_trigger',
          key: 'schedule_1',
          position: { x: 0, y: 0 },
          config: configWith({ frequency: 'cron', cron: 'nope' }),
          onError: 'stop',
        },
      ],
      edges: [],
    })
    expect(issues).toEqual([
      { nodeId: 'a', message: 'schedule_1: nope is not a valid cron expression.' },
    ])
  })
})
