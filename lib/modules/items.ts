import type { ModuleItems } from './readiness'
import type { SnapshotInput } from './snapshot'

/**
 * Ό,τι κρέμεται σε μια Λειτουργική Ενότητα, όπως φορτώνεται από τη βάση ΜΙΑ φορά.
 *
 * Η ετοιμότητα (`readiness.ts`) και το τεκμήριο (`snapshot.ts`) θέλουν άλλα πεδία
 * του ίδιου πράγματος. Φορτώνουμε το υπερσύνολο και το στενεύουμε, αντί να
 * ερωτήσουμε δύο φορές ή να περάσουμε ένα αντικείμενο που κανείς δεν καταλαβαίνει.
 */
export type LoadedModuleItems = {
  tasks: Array<{ id: string; title: string; status: string; visibility: string }>
  tickets: Array<{
    id: string
    code: string
    subject: string
    status: string
    convertedTaskId: string | null
  }>
  questions: Array<{ id: string; question: string; answer: string | null; answeredAt: Date | null }>
  meetings: Array<{
    id: string
    subject: string
    kind: 'meeting' | 'training'
    startedAt: Date
    processed: boolean
    publishedToPortal: boolean
  }>
}

export const EMPTY_MODULE_ITEMS: LoadedModuleItems = {
  tasks: [],
  tickets: [],
  questions: [],
  meetings: [],
}

export function toModuleItems(loaded: LoadedModuleItems): ModuleItems {
  return {
    tasks: loaded.tasks.map((task) => ({ id: task.id, title: task.title, status: task.status })),
    tickets: loaded.tickets.map((ticket) => ({
      id: ticket.id,
      status: ticket.status,
      convertedTaskId: ticket.convertedTaskId,
    })),
    questions: loaded.questions.map((question) => ({ id: question.id, answeredAt: question.answeredAt })),
    meetings: loaded.meetings.map((meeting) => ({
      id: meeting.id,
      kind: meeting.kind,
      processed: meeting.processed,
      publishedToPortal: meeting.publishedToPortal,
    })),
  }
}

export function toSnapshotItems(loaded: LoadedModuleItems): SnapshotInput['items'] {
  return {
    tasks: loaded.tasks.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      visibility: task.visibility,
    })),
    tickets: loaded.tickets.map((ticket) => ({
      id: ticket.id,
      code: ticket.code,
      subject: ticket.subject,
      status: ticket.status,
    })),
    questions: loaded.questions.map((question) => ({
      id: question.id,
      question: question.question,
      answer: question.answer,
    })),
    meetings: loaded.meetings.map((meeting) => ({
      id: meeting.id,
      subject: meeting.subject,
      kind: meeting.kind,
      startedAt: meeting.startedAt,
      publishedToPortal: meeting.publishedToPortal,
    })),
  }
}
